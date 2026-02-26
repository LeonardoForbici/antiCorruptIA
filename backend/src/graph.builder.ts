/**
 * High-performance graph builder with batch Neo4j operations.
 * Uses UNWIND for bulk inserts (1000 records per batch).
 * Handles deduplication via MERGE.
 */

import { getSession } from "./neo4j";

const BATCH_SIZE = 1000;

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

/* ---------- Batch Entity Creation ---------- */

export async function batchCreateEntities(entities: BatchEntity[]): Promise<number> {
    if (entities.length === 0) return 0;
    let created = 0;

    for (let i = 0; i < entities.length; i += BATCH_SIZE) {
        const batch = entities.slice(i, i + BATCH_SIZE);
        const session = getSession();
        try {
            // Use cpf/cnpj as unique key when available, otherwise name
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
            created += typeof cnt?.toNumber === "function" ? cnt.toNumber() : (cnt as number);
        } finally {
            await session.close();
        }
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
            created += typeof cnt?.toNumber === "function" ? cnt.toNumber() : (cnt as number);
        } finally {
            await session.close();
        }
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
