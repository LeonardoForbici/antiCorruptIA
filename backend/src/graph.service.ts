import { getSession } from "./neo4j";

/* ---------- Types ---------- */
export interface EntityInput {
    name: string;
    type: "PESSOA" | "EMPRESA" | "ORGAO_PUBLICO" | "CARGO" | string;
    properties?: Record<string, unknown>;
}

export interface RelationshipInput {
    from: string;
    to: string;
    type: string;
    properties?: Record<string, unknown>;
}

export interface GraphNode {
    id: string;
    label: string;
    type: string;
    properties: Record<string, unknown>;
}

export interface GraphEdge {
    id: string;
    source: string;
    target: string;
    type: string;
    properties: Record<string, unknown>;
}

export interface GraphData {
    nodes: GraphNode[];
    edges: GraphEdge[];
}

/* ---------- Entity Operations ---------- */

export async function createEntity(entity: EntityInput): Promise<GraphNode> {
    const session = getSession();
    try {
        const result = await session.run(
            `MERGE (e:Entity {name: $name})
       SET e.type = $type, e += $props
       RETURN e, elementId(e) AS eid`,
            {
                name: entity.name,
                type: entity.type,
                props: entity.properties || {},
            }
        );
        const record = result.records[0];
        const node = record.get("e").properties;
        return {
            id: record.get("eid"),
            label: node.name,
            type: node.type,
            properties: node,
        };
    } finally {
        await session.close();
    }
}

export async function createRelationship(rel: RelationshipInput): Promise<GraphEdge> {
    const session = getSession();
    try {
        const cypher = `
      MATCH (a:Entity {name: $from})
      MATCH (b:Entity {name: $to})
      MERGE (a)-[r:\`${rel.type.replace(/[^A-Z0-9_]/gi, "_")}\`]->(b)
      SET r += $props
      RETURN r, elementId(r) AS rid, elementId(a) AS aid, elementId(b) AS bid
    `;
        const result = await session.run(cypher, {
            from: rel.from,
            to: rel.to,
            props: rel.properties || {},
        });
        const record = result.records[0];
        return {
            id: record.get("rid"),
            source: record.get("aid"),
            target: record.get("bid"),
            type: rel.type,
            properties: record.get("r").properties,
        };
    } finally {
        await session.close();
    }
}

/* ---------- Graph Queries ---------- */

/**
 * Return a summary of the graph: counts by entity type.
 * Very cheap query — no relationships loaded.
 */
export async function getGraphSummary(): Promise<{
    types: Array<{ type: string; count: number }>;
    totalNodes: number;
    totalEdges: number;
}> {
    const session = getSession();
    try {
        const result = await session.run(
            `MATCH (e:Entity)
             WITH e.type AS type, count(e) AS count
             ORDER BY count DESC
             RETURN type, count`
        );
        const types = result.records.map((r) => ({
            type: r.get("type") as string,
            count: typeof r.get("count")?.toNumber === "function"
                ? r.get("count").toNumber() : r.get("count") as number,
        }));
        const totalNodes = types.reduce((s, t) => s + t.count, 0);

        // Count edges separately (cheap)
        const edgeResult = await session.run(
            `MATCH ()-[r]->() RETURN count(r) AS total`
        );
        const totalEdges = edgeResult.records.length > 0
            ? (typeof edgeResult.records[0].get("total")?.toNumber === "function"
                ? edgeResult.records[0].get("total").toNumber()
                : edgeResult.records[0].get("total") as number)
            : 0;

        return { types, totalNodes, totalEdges };
    } finally {
        await session.close();
    }
}

/**
 * Load a filtered, paginated subgraph.
 * 
 * @param type   - Filter by entity type (e.g. "PESSOA", "EMPRESA", "ESTADO")
 * @param limit  - Max nodes to return (default 200, max 500)
 * @param offset - Skip N nodes for pagination
 * @param state  - Filter by related state name (via IN_STATE or uf property)
 */
export async function getFilteredGraph(options?: {
    type?: string;
    limit?: number;
    offset?: number;
    state?: string;
}): Promise<GraphData> {
    const type = options?.type;
    const limit = Math.min(options?.limit || 200, 500);
    const offset = options?.offset || 0;
    const state = options?.state;

    const session = getSession();
    try {
        // Build WHERE clause dynamically
        const conditions: string[] = [];
        const params: Record<string, unknown> = { limit, offset };

        if (type) {
            conditions.push("n.type = $type");
            params.type = type;
        }

        if (state) {
            // Filter by state: entities that are in a state, or the state itself,
            // or entities connected to a city in that state
            conditions.push(
                "(n.uf = $state OR n.sigla = $state OR n.name = $state " +
                "OR EXISTS { MATCH (n)-[:IN_STATE|LOCATED_IN*1..2]->(s:Entity {type: 'ESTADO', sigla: $state}) })"
            );
            params.state = state;
        }

        const whereClause = conditions.length > 0
            ? "WHERE " + conditions.join(" AND ")
            : "";

        const result = await session.run(
            `MATCH (n:Entity)
             ${whereClause}
             WITH n
             ORDER BY COALESCE(n.risk_score, 0) DESC, n.name
             SKIP toInteger($offset)
             LIMIT toInteger($limit)
             WITH collect(n) AS nodes
             UNWIND nodes AS n
             OPTIONAL MATCH (n)-[r]->(m:Entity)
             WHERE m IN nodes
             RETURN n, r, m, elementId(n) AS nid, elementId(r) AS rid, elementId(m) AS mid`,
            params
        );

        const nodesMap = new Map<string, GraphNode>();
        const edges: GraphEdge[] = [];

        for (const record of result.records) {
            const n = record.get("n");
            const nId = record.get("nid");
            if (n && !nodesMap.has(nId)) {
                nodesMap.set(nId, {
                    id: nId,
                    label: n.properties.name,
                    type: n.properties.type,
                    properties: n.properties,
                });
            }

            const m = record.get("m");
            const mId = record.get("mid");
            if (m && !nodesMap.has(mId)) {
                nodesMap.set(mId, {
                    id: mId,
                    label: m.properties.name,
                    type: m.properties.type,
                    properties: m.properties,
                });
            }

            const r = record.get("r");
            const rId = record.get("rid");
            if (r && rId) {
                edges.push({
                    id: rId,
                    source: nId,
                    target: mId,
                    type: r.type,
                    properties: r.properties,
                });
            }
        }

        return { nodes: Array.from(nodesMap.values()), edges };
    } finally {
        await session.close();
    }
}

/**
 * Legacy: get full graph (now capped at 500 nodes to prevent overload).
 */
export async function getFullGraph(): Promise<GraphData> {
    return getFilteredGraph({ limit: 500 });
}

export async function getEntityRelationships(name: string) {
    const session = getSession();
    try {
        const result = await session.run(
            `MATCH (e:Entity {name: $name})-[r]-(other:Entity)
       RETURN type(r) AS relType, other.name AS target, properties(r) AS details`,
            { name }
        );
        return result.records.map((record) => ({
            type: record.get("relType"),
            target: record.get("target"),
            details: JSON.stringify(record.get("details")),
        }));
    } finally {
        await session.close();
    }
}

export interface SearchFilters {
    query: string;
    type?: string;
    minRisk?: number;
    maxRisk?: number;
    sortBy?: "name" | "risk" | "connections";
    sortDir?: "asc" | "desc";
    limit?: number;
    offset?: number;
}

/**
 * Create a fulltext index on Entity names for fast text search.
 * This runs at startup and is idempotent.
 */
export async function ensureFulltextIndex(): Promise<void> {
    const session = getSession();
    try {
        await session.run(
            `CREATE FULLTEXT INDEX entityNameIndex IF NOT EXISTS
             FOR (e:Entity)
             ON EACH [e.name, e.cpf, e.cnpj]`
        );
        console.log("[Neo4j] Fulltext index ensured ✓");
    } catch (err) {
        // Index might already exist or DB version doesn't support it
        console.warn("[Neo4j] Fulltext index creation skipped:", (err as Error).message);
    } finally {
        await session.close();
    }
}

/**
 * Optimized search that pushes ALL filters to Neo4j.
 * 
 * Strategy:
 * 1. Try fulltext index first (fast) — falls back to CONTAINS if index not available
 * 2. Filter by type, risk range INSIDE the Cypher query
 * 3. Count connections with a sub-query (avoids expensive OPTIONAL MATCH on all)
 * 4. Sort + paginate server-side
 * 5. Returns risk_score, risk_level, connections in one query
 */
export async function searchEntities(filters: SearchFilters): Promise<{
    results: GraphNode[];
    total: number;
    hasMore: boolean;
}> {
    const {
        query,
        type,
        minRisk,
        maxRisk,
        sortBy = "connections",
        sortDir = "desc",
        limit = 25,
        offset = 0,
    } = filters;

    if (!query || query.length < 2) {
        return { results: [], total: 0, hasMore: false };
    }

    const session = getSession();
    try {
        // Build WHERE clauses dynamically — all filtering happens in Neo4j
        const conditions: string[] = [];
        const params: Record<string, unknown> = {
            limit: Math.min(limit, 100), // Cap at 100 to protect the server
            offset,
        };

        // Type filter
        if (type) {
            conditions.push("e.type = $type");
            params.type = type;
        }

        // Risk score range filter
        if (minRisk !== undefined) {
            conditions.push("COALESCE(e.risk_score, 0) >= $minRisk");
            params.minRisk = minRisk;
        }
        if (maxRisk !== undefined) {
            conditions.push("COALESCE(e.risk_score, 0) <= $maxRisk");
            params.maxRisk = maxRisk;
        }

        const whereClause = conditions.length > 0
            ? "AND " + conditions.join(" AND ")
            : "";

        // Sort clause
        const sortMap: Record<string, string> = {
            name: "e.name",
            risk: "COALESCE(e.risk_score, 0)",
            connections: "connections",
        };
        const sortField = sortMap[sortBy] || "connections";
        const sortDirection = sortDir === "asc" ? "ASC" : "DESC";

        // Try fulltext index first, fall back to CONTAINS
        let cypher: string;
        let useFulltext = false;

        try {
            // Check if fulltext index exists by trying a dummy query
            await session.run(
                `CALL db.index.fulltext.queryNodes("entityNameIndex", "test") YIELD node RETURN count(node) AS c LIMIT 1`
            );
            useFulltext = true;
        } catch {
            useFulltext = false;
        }

        if (useFulltext) {
            // Fulltext index search — much faster, supports fuzzy matching
            const searchTerm = query.replace(/[+\-!(){}[\]^"~*?:\\/]/g, "\\$&") + "*";
            params.searchTerm = searchTerm;
            params.q = query.toLowerCase();

            cypher = `
                CALL db.index.fulltext.queryNodes("entityNameIndex", $searchTerm)
                YIELD node AS e, score
                WHERE true ${whereClause}
                WITH e, score
                ORDER BY score DESC
                WITH collect(e) AS allResults, count(*) AS total
                UNWIND allResults AS e
                WITH e, total,
                     size([(e)-[]-() | 1]) AS connections
                ORDER BY ${sortField} ${sortDirection}
                SKIP toInteger($offset)
                LIMIT toInteger($limit)
                RETURN e, elementId(e) AS eid, connections, total
            `;
        } else {
            // Fallback: CONTAINS scan (slower but always works)
            params.q = query.toLowerCase();

            cypher = `
                MATCH (e:Entity)
                WHERE (toLower(e.name) CONTAINS $q
                       OR toLower(COALESCE(e.cpf, '')) CONTAINS $q
                       OR toLower(COALESCE(e.cnpj, '')) CONTAINS $q)
                ${whereClause}
                WITH collect(e) AS allResults, count(*) AS total
                UNWIND allResults AS e
                WITH e, total,
                     size([(e)-[]-() | 1]) AS connections
                ORDER BY ${sortField} ${sortDirection}
                SKIP toInteger($offset)
                LIMIT toInteger($limit)
                RETURN e, elementId(e) AS eid, connections, total
            `;
        }

        const result = await session.run(cypher, params);

        const total = result.records.length > 0
            ? (typeof result.records[0].get("total")?.toNumber === "function"
                ? result.records[0].get("total").toNumber()
                : result.records[0].get("total") as number)
            : 0;

        const results: GraphNode[] = result.records.map((record) => {
            const n = record.get("e").properties;
            const conn = typeof record.get("connections")?.toNumber === "function"
                ? record.get("connections").toNumber()
                : record.get("connections");

            return {
                id: record.get("eid"),
                label: n.name,
                type: n.type,
                properties: {
                    ...n,
                    risk_score: n.risk_score ?? null,
                    risk_level: n.risk_level ?? null,
                    connections: conn,
                },
            };
        });

        return {
            results,
            total,
            hasMore: offset + results.length < total,
        };
    } finally {
        await session.close();
    }
}

/* ---------- Fuzzy Name Matching ---------- */

export interface SimilarEntity {
    name: string;
    type: string;
    similarity: number;
}

/**
 * Find entities with names similar to the given name.
 * Strategy:
 *   1. Try APOC Levenshtein similarity (fast, precise)
 *   2. Fallback: token-based Jaccard similarity using word overlap
 *
 * @param name - The name to search for
 * @param threshold - Minimum similarity (0.0 - 1.0), default 0.7
 * @param limit - Max results, default 10
 */
export async function findSimilarEntities(
    name: string,
    threshold: number = 0.7,
    limit: number = 10
): Promise<SimilarEntity[]> {
    const session = getSession();
    try {
        // Try APOC first (Levenshtein)
        try {
            const result = await session.run(
                `MATCH (e:Entity)
                 WHERE e.name <> $name
                 WITH e, apoc.text.levenshteinSimilarity(toLower(e.name), toLower($name)) AS sim
                 WHERE sim >= $threshold
                 RETURN e.name AS name, e.type AS type, sim AS similarity
                 ORDER BY sim DESC
                 LIMIT toInteger($limit)`,
                { name, threshold, limit }
            );
            return result.records.map((r) => ({
                name: r.get("name") as string,
                type: r.get("type") as string,
                similarity: r.get("similarity") as number,
            }));
        } catch {
            // APOC not available — use token Jaccard fallback
        }

        // Fallback: fetch candidate names and compute Jaccard in JS
        const nameTokens = new Set(name.toLowerCase().split(/\s+/).filter((t) => t.length > 2));
        if (nameTokens.size === 0) return [];

        const result = await session.run(
            `MATCH (e:Entity)
             WHERE toLower(e.name) CONTAINS $firstToken
                OR toLower(e.name) CONTAINS $lastToken
             RETURN e.name AS name, e.type AS type
             LIMIT 200`,
            {
                firstToken: [...nameTokens][0],
                lastToken: [...nameTokens][nameTokens.size - 1],
            }
        );

        const candidates: SimilarEntity[] = [];
        for (const r of result.records) {
            const candidateName = r.get("name") as string;
            if (candidateName === name) continue;
            const candidateTokens = new Set(candidateName.toLowerCase().split(/\s+/).filter((t) => t.length > 2));
            let intersection = 0;
            for (const t of nameTokens) {
                if (candidateTokens.has(t)) intersection++;
            }
            const union = new Set([...nameTokens, ...candidateTokens]).size;
            const sim = union > 0 ? intersection / union : 0;
            if (sim >= threshold) {
                candidates.push({
                    name: candidateName,
                    type: r.get("type") as string,
                    similarity: Math.round(sim * 100) / 100,
                });
            }
        }

        return candidates
            .sort((a, b) => b.similarity - a.similarity)
            .slice(0, limit);
    } finally {
        await session.close();
    }
}

/* ---------- Stats ---------- */

export async function getStats() {
    const session = getSession();
    try {
        const result = await session.run(
            `MATCH (e:Entity)
       OPTIONAL MATCH ()-[r]->()
       RETURN count(DISTINCT e) AS entities, count(DISTINCT r) AS relationships`
        );
        const record = result.records[0];
        return {
            entities: (record.get("entities") as any).toNumber?.() ?? record.get("entities"),
            relationships: (record.get("relationships") as any).toNumber?.() ?? record.get("relationships"),
        };
    } finally {
        await session.close();
    }
}
