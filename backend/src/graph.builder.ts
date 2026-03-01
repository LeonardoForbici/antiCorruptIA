/**
 * High-performance graph builder with batch Neo4j operations.
 * Uses UNWIND for bulk inserts (1000 records per batch).
 * Handles deduplication via MERGE.
 * Includes retry-on-deadlock logic for concurrent imports.
 */

import { getSession } from "./neo4j";
import { normalizeCpf } from "./normalization/normalizePerson";
import { normalizeCnpj } from "./normalization/normalizeCompany";

const BATCH_SIZE = 1000;
const DEADLOCK_MAX_RETRIES = 5;
const DEADLOCK_BASE_DELAY_MS = 200;

/* ---------- Types ---------- */

export interface BatchEntity {
    name: string;
    type: string;
    cpf?: string;
    cnpj?: string;
    properties: Record<string, unknown>;
}

export interface BatchRelationship {
    fromName: string;
    toName: string;
    type: string;
    properties: Record<string, unknown>;
}

/* ---------- Deadlock Retry Helper ---------- */

function isDeadlockError(err: unknown): boolean {
    const msg = (err as Error)?.message || "";
    return msg.includes("deadlock") || msg.includes("ForsetiClient") || msg.includes("wait cycle");
}

async function withDeadlockRetry<T>(fn: () => Promise<T>, label = "neo4j"): Promise<T> {
    for (let attempt = 0; attempt < DEADLOCK_MAX_RETRIES; attempt++) {
        try {
            return await fn();
        } catch (err) {
            if (isDeadlockError(err) && attempt < DEADLOCK_MAX_RETRIES - 1) {
                const delay = DEADLOCK_BASE_DELAY_MS * Math.pow(2, attempt) + Math.random() * 100;
                console.warn(`[GraphBuilder] Deadlock on ${label}, retry ${attempt + 1}/${DEADLOCK_MAX_RETRIES} in ${Math.round(delay)}ms`);
                await new Promise((r) => setTimeout(r, delay));
            } else {
                throw err;
            }
        }
    }
    throw new Error(`[GraphBuilder] ${label}: max retries exceeded`);
}

/* ---------- Batch Entity Creation ---------- */

export async function batchCreateEntities(entities: BatchEntity[]): Promise<number> {
    if (entities.length === 0) return 0;
    let created = 0;

    // Sanitize CPF/CNPJ to pure digits before persist to prevent duplicates
    const sanitized = entities.map((e) => ({
        ...e,
        cpf: e.cpf ? normalizeCpf(e.cpf) : undefined,
        cnpj: e.cnpj ? normalizeCnpj(e.cnpj) : undefined,
    }));

    for (let i = 0; i < sanitized.length; i += BATCH_SIZE) {
        const batch = sanitized.slice(i, i + BATCH_SIZE);
        created += await withDeadlockRetry(async () => {
            const session = getSession();
            try {
                const result = await session.run(
                    `UNWIND $batch AS row
                     MERGE (e:Entity {name: row.name})
                     SET e.type = row.type,
                         e.cpf = CASE WHEN row.cpf IS NOT NULL AND row.cpf <> '' THEN row.cpf ELSE e.cpf END,
                         e.cnpj = CASE WHEN row.cnpj IS NOT NULL AND row.cnpj <> '' THEN row.cnpj ELSE e.cnpj END,
                         e += row.properties,
                         e.updated_at = datetime()
                     RETURN count(e) AS cnt`,
                    { batch }
                );
                const cnt = result.records[0]?.get("cnt");
                return typeof cnt?.toNumber === "function" ? cnt.toNumber() : (cnt as number);
            } finally {
                await session.close();
            }
        }, "batchCreateEntities");
    }
    return created;
}

/* ---------- Batch Relationship Creation ---------- */

export async function batchCreateRelationships(
    relationships: Array<{ fromName: string; toName: string; properties: Record<string, unknown> }>,
    relType: string
): Promise<number> {
    if (relationships.length === 0) return 0;
    let created = 0;

    // Sanitize relationship type for Cypher
    const safeType = relType.replace(/[^A-Z0-9_]/gi, "_");

    for (let i = 0; i < relationships.length; i += BATCH_SIZE) {
        const batch = relationships.slice(i, i + BATCH_SIZE);
        created += await withDeadlockRetry(async () => {
            const session = getSession();
            try {
                const result = await session.run(
                    `UNWIND $batch AS row
                     MATCH (a:Entity {name: row.fromName})
                     MATCH (b:Entity {name: row.toName})
                     MERGE (a)-[r:\`${safeType}\`]->(b)
                     SET r += row.properties
                     RETURN count(r) AS cnt`,
                    { batch }
                );
                const cnt = result.records[0]?.get("cnt");
                return typeof cnt?.toNumber === "function" ? cnt.toNumber() : (cnt as number);
            } finally {
                await session.close();
            }
        }, `batchCreateRelationships(${safeType})`);
    }
    return created;
}

/* ---------- Create Indexes for Performance ---------- */

export async function ensureIndexes(): Promise<void> {
    const session = getSession();
    try {
        const indexes = [
            "CREATE INDEX entity_name IF NOT EXISTS FOR (e:Entity) ON (e.name)",
            "CREATE INDEX entity_cpf IF NOT EXISTS FOR (e:Entity) ON (e.cpf)",
            "CREATE INDEX entity_cnpj IF NOT EXISTS FOR (e:Entity) ON (e.cnpj)",
            "CREATE INDEX entity_type IF NOT EXISTS FOR (e:Entity) ON (e.type)",
        ];
        for (const idx of indexes) {
            try {
                await session.run(idx);
            } catch {
                // Index may already exist in different form
            }
        }
        console.log("[GraphBuilder] Indexes ensured ✓");
    } finally {
        await session.close();
    }
}

/* ---------- Batch Insert with Relationship Type in Data ---------- */

export async function batchCreateMixedRelationships(
    relationships: Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }>
): Promise<number> {
    if (relationships.length === 0) return 0;

    // Group by relationship type for efficient MERGE
    const grouped = new Map<string, typeof relationships>();
    for (const rel of relationships) {
        const key = rel.type.replace(/[^A-Z0-9_]/gi, "_");
        if (!grouped.has(key)) grouped.set(key, []);
        grouped.get(key)!.push(rel);
    }

    let total = 0;
    for (const [type, rels] of grouped) {
        const mapped = rels.map((r) => ({
            fromName: r.fromName,
            toName: r.toName,
            properties: r.properties,
        }));
        total += await batchCreateRelationships(mapped, type);
    }
    return total;
}

/* ---------- Upsert Entity with CPF/CNPJ key ---------- */

export async function upsertEntityByCpf(
    cpf: string,
    name: string,
    type: string,
    properties: Record<string, unknown>
): Promise<void> {
    const session = getSession();
    try {
        await session.run(
            `MERGE (e:Entity {cpf: $cpf})
             SET e.name = $name, e.type = $type, e += $props, e.updated_at = datetime()`,
            { cpf, name, type, props: properties }
        );
    } finally {
        await session.close();
    }
}

export async function upsertEntityByCnpj(
    cnpj: string,
    name: string,
    type: string,
    properties: Record<string, unknown>
): Promise<void> {
    const session = getSession();
    try {
        await session.run(
            `MERGE (e:Entity {cnpj: $cnpj})
             SET e.name = $name, e.type = $type, e += $props, e.updated_at = datetime()`,
            { cnpj, name, type, props: properties }
        );
    } finally {
        await session.close();
    }
}
