/**
 * Entity resolution — detect when two records refer to the same person or company.
 * Uses exact match, fuzzy match, and optionally AI via Ollama.
 */

import { getSession } from "./neo4j";
import { normalizeCpf, normalizeName } from "./normalization/normalizePerson";
import { normalizeCnpj, normalizeCompanyName } from "./normalization/normalizeCompany";

/* ---------- Exact Match ---------- */

/**
 * Find entity by CPF (exact match).
 */
export async function findByCpf(cpf: string): Promise<string | null> {
    const normalized = normalizeCpf(cpf);
    if (!normalized) return null;

    const session = getSession();
    try {
        const result = await session.run(
            "MATCH (e:Entity {cpf: $cpf}) RETURN e.name AS name LIMIT 1",
            { cpf: normalized }
        );
        return result.records.length > 0 ? result.records[0].get("name") : null;
    } finally {
        await session.close();
    }
}

/**
 * Find entity by CNPJ (exact match).
 */
export async function findByCnpj(cnpj: string): Promise<string | null> {
    const normalized = normalizeCnpj(cnpj);
    if (!normalized) return null;

    const session = getSession();
    try {
        const result = await session.run(
            "MATCH (e:Entity {cnpj: $cnpj}) RETURN e.name AS name LIMIT 1",
            { cnpj: normalized }
        );
        return result.records.length > 0 ? result.records[0].get("name") : null;
    } finally {
        await session.close();
    }
}

/**
 * Find entity by exact name match.
 */
export async function findByExactName(name: string): Promise<string | null> {
    if (!name) return null;

    const session = getSession();
    try {
        const result = await session.run(
            "MATCH (e:Entity) WHERE toLower(e.name) = toLower($name) RETURN e.name AS name LIMIT 1",
            { name }
        );
        return result.records.length > 0 ? result.records[0].get("name") : null;
    } finally {
        await session.close();
    }
}

/* ---------- Fuzzy Match ---------- */

/**
 * Simple fuzzy match using Levenshtein-like approach.
 * Returns similarity score 0-1.
 */
export function similarityScore(a: string, b: string): number {
    const s1 = a.toLowerCase().trim();
    const s2 = b.toLowerCase().trim();

    if (s1 === s2) return 1;
    if (s1.length === 0 || s2.length === 0) return 0;

    // Check containment
    if (s1.includes(s2) || s2.includes(s1)) {
        return Math.min(s1.length, s2.length) / Math.max(s1.length, s2.length);
    }

    // Jaccard similarity on words
    const words1 = new Set(s1.split(/\s+/));
    const words2 = new Set(s2.split(/\s+/));
    const intersection = new Set([...words1].filter((w) => words2.has(w)));
    const union = new Set([...words1, ...words2]);

    return intersection.size / union.size;
}

/**
 * Find similar entities by name in Neo4j using CONTAINS.
 */
export async function findSimilarEntities(
    name: string,
    type?: string,
    limit: number = 5
): Promise<Array<{ name: string; type: string; score: number }>> {
    const normalized = normalizeName(name) || normalizeCompanyName(name);
    if (!normalized) return [];

    // Use first significant word for broad search
    const words = normalized.split(/\s+/).filter((w) => w.length > 3);
    if (words.length === 0) return [];

    const session = getSession();
    try {
        const typeClause = type ? "AND e.type = $type" : "";
        const result = await session.run(
            `MATCH (e:Entity)
             WHERE toLower(e.name) CONTAINS toLower($word) ${typeClause}
             RETURN e.name AS name, e.type AS type
             LIMIT 50`,
            { word: words[0], type }
        );

        return result.records
            .map((r) => ({
                name: r.get("name") as string,
                type: r.get("type") as string,
                score: similarityScore(normalized, r.get("name") as string),
            }))
            .filter((r) => r.score > 0.5)
            .sort((a, b) => b.score - a.score)
            .slice(0, limit);
    } finally {
        await session.close();
    }
}

/* ---------- Resolve Entity ---------- */

/**
 * Resolves an entity, returning the canonical name if found, or null.
 * Priority: CPF/CNPJ exact match → exact name → fuzzy match.
 */
export async function resolveEntity(
    name: string,
    cpf?: string,
    cnpj?: string
): Promise<string | null> {
    // 1. CPF exact match
    if (cpf) {
        const found = await findByCpf(cpf);
        if (found) return found;
    }

    // 2. CNPJ exact match
    if (cnpj) {
        const found = await findByCnpj(cnpj);
        if (found) return found;
    }

    // 3. Exact name match
    const exactMatch = await findByExactName(name);
    if (exactMatch) return exactMatch;

    // 4. Fuzzy match (threshold 0.8)
    const similar = await findSimilarEntities(name);
    if (similar.length > 0 && similar[0].score >= 0.8) {
        return similar[0].name;
    }

    return null;
}
