/**
 * Investigation-specific graph queries.
 * Optimized for large graph traversal and dynamic expansion.
 */

import { getSession } from "./neo4j";

/* ---------- Graph Expand ---------- */

/**
 * Expand a node: return its immediate neighbors and connecting relationships.
 * Used for click-to-expand in the investigation graph.
 */
export async function expandNode(nodeId: string) {
    const session = getSession();
    try {
        const result = await session.run(
            `MATCH (center:Entity)
             WHERE elementId(center) = $nodeId OR center.name = $nodeId
             OPTIONAL MATCH (center)-[r]-(neighbor:Entity)
             RETURN center, elementId(center) AS cid,
                    collect(DISTINCT {
                        node: neighbor,
                        nodeId: elementId(neighbor),
                        relId: elementId(r),
                        relType: type(r),
                        relProps: properties(r),
                        direction: CASE WHEN startNode(r) = center THEN 'outgoing' ELSE 'incoming' END
                    }) AS connections`,
            { nodeId }
        );

        if (result.records.length === 0) return null;

        const rec = result.records[0];
        const center = rec.get("center").properties;
        const centerId = rec.get("cid");
        const connections = rec.get("connections") as Array<Record<string, unknown>>;

        const nodes = [
            { id: centerId, label: center.name, type: center.type, properties: center },
        ];
        const edges: Array<Record<string, unknown>> = [];

        for (const conn of connections) {
            if (!conn.node) continue;
            const n = conn.node as Record<string, unknown>;
            const nProps = (n as any).properties || n;
            nodes.push({
                id: conn.nodeId as string,
                label: nProps.name as string,
                type: nProps.type as string,
                properties: nProps,
            });

            const source = conn.direction === "outgoing" ? centerId : conn.nodeId;
            const target = conn.direction === "outgoing" ? conn.nodeId : centerId;
            edges.push({
                id: conn.relId,
                source,
                target,
                type: conn.relType,
                properties: conn.relProps,
            });
        }

        return { nodes, edges };
    } finally {
        await session.close();
    }
}

/* ---------- Entity Timeline ---------- */

export async function getEntityTimeline(entityId: string) {
    const session = getSession();
    try {
        const result = await session.run(
            `MATCH (e:Entity)
             WHERE elementId(e) = $entityId OR e.name = $entityId
             OPTIONAL MATCH (e)-[r]-(other:Entity)
             RETURN type(r) AS relType,
                    other.name AS otherName,
                    other.type AS otherType,
                    properties(r) AS relProps,
                    CASE
                        WHEN r.data_entrada IS NOT NULL THEN r.data_entrada
                        WHEN r.ano IS NOT NULL THEN r.ano
                        WHEN e.ano_eleicao IS NOT NULL THEN e.ano_eleicao
                        ELSE null
                    END AS eventDate,
                    CASE WHEN startNode(r) = e THEN 'outgoing' ELSE 'incoming' END AS direction
             ORDER BY eventDate`,
            { entityId }
        );

        return result.records
            .filter((r) => r.get("relType"))
            .map((r) => ({
                type: r.get("relType"),
                entity: r.get("otherName"),
                entityType: r.get("otherType"),
                date: r.get("eventDate") || "N/A",
                direction: r.get("direction"),
                details: r.get("relProps"),
            }));
    } finally {
        await session.close();
    }
}

/* ---------- Map Entities (with coordinates) ---------- */

export async function getMapEntities() {
    const session = getSession();
    try {
        // Return entities that have location data
        const result = await session.run(
            `MATCH (e:Entity)
             WHERE e.lat IS NOT NULL AND e.lng IS NOT NULL
             RETURN e.name AS name, e.type AS type, e.lat AS lat, e.lng AS lng,
                    e.risk_score AS risk_score, elementId(e) AS id
             UNION
             MATCH (e:Entity {type: "CIDADE"})
             RETURN e.name AS name, e.type AS type,
                    CASE WHEN e.lat IS NOT NULL THEN e.lat ELSE null END AS lat,
                    CASE WHEN e.lng IS NOT NULL THEN e.lng ELSE null END AS lng,
                    e.risk_score AS risk_score, elementId(e) AS id
             LIMIT 500`
        );

        return result.records
            .filter((r) => r.get("lat") !== null && r.get("lng") !== null)
            .map((r) => ({
                id: r.get("id"),
                name: r.get("name"),
                type: r.get("type"),
                lat: typeof r.get("lat")?.toNumber === "function" ? r.get("lat").toNumber() : r.get("lat"),
                lng: typeof r.get("lng")?.toNumber === "function" ? r.get("lng").toNumber() : r.get("lng"),
                risk_score: r.get("risk_score")
                    ? typeof r.get("risk_score")?.toNumber === "function" ? r.get("risk_score").toNumber() : r.get("risk_score")
                    : null,
            }));
    } finally {
        await session.close();
    }
}

/* ---------- Advanced Search ---------- */

export async function advancedSearch(query: string, type?: string, limit: number = 30) {
    const session = getSession();
    try {
        const typeClause = type ? "AND e.type = $type" : "";
        const result = await session.run(
            `MATCH (e:Entity)
             WHERE (toLower(e.name) CONTAINS toLower($q)
                    OR toLower(e.cpf) CONTAINS toLower($q)
                    OR toLower(e.cnpj) CONTAINS toLower($q))
             ${typeClause}
             OPTIONAL MATCH (e)-[r]-()
             WITH e, count(r) AS connections, elementId(e) AS eid
             RETURN e, eid, connections
             ORDER BY connections DESC
             LIMIT $limit`,
            { q: query, type, limit }
        );

        return result.records.map((r) => {
            const e = r.get("e").properties;
            return {
                id: r.get("eid"),
                name: e.name,
                type: e.type,
                risk_score: e.risk_score ?? null,
                risk_level: e.risk_level ?? null,
                connections: typeof r.get("connections")?.toNumber === "function"
                    ? r.get("connections").toNumber()
                    : r.get("connections"),
                properties: e,
            };
        });
    } finally {
        await session.close();
    }
}
