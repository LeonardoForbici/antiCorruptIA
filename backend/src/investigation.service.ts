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
        // Return entities that have location data OR are cities/states (we'll geocode them)
        const result = await session.run(
            `MATCH (e:Entity)
             WHERE e.type IN ["MUNICIPIO", "CIDADE", "ESTADO"]
                OR (e.lat IS NOT NULL AND e.lng IS NOT NULL)
             OPTIONAL MATCH (person:Entity {type: "PESSOA"})-[:RESIDE_EM]->(e)
             OPTIONAL MATCH (person)-[:RECEBEU_AUXILIO]->()
             WITH e, elementId(e) AS id,
                  count(DISTINCT person) AS beneficiaryCount
             RETURN e.name AS name, e.type AS type,
                    e.lat AS lat, e.lng AS lng,
                    e.risk_score AS risk_score, id,
                    e.uf AS uf,
                    beneficiaryCount
             ORDER BY beneficiaryCount DESC
             LIMIT 500`
        );

        const { lookupCoords } = await import("./data/brazil-coords");

        return result.records
            .map((r) => {
                let lat = r.get("lat");
                let lng = r.get("lng");

                // Convert Neo4j integers/floats
                if (lat !== null && typeof lat?.toNumber === "function") lat = lat.toNumber();
                if (lng !== null && typeof lng?.toNumber === "function") lng = lng.toNumber();

                // If no coords, try lookup
                if (lat === null || lng === null) {
                    const name = r.get("name") as string;
                    const coords = lookupCoords(name);
                    if (coords) {
                        lat = coords.lat;
                        lng = coords.lng;
                    }
                }

                // Still no coords? skip
                if (lat === null || lng === null) return null;

                const beneficiaryCount = typeof r.get("beneficiaryCount")?.toNumber === "function"
                    ? r.get("beneficiaryCount").toNumber() : r.get("beneficiaryCount") as number;

                return {
                    id: r.get("id"),
                    name: r.get("name"),
                    type: r.get("type"),
                    lat,
                    lng,
                    risk_score: r.get("risk_score")
                        ? typeof r.get("risk_score")?.toNumber === "function" ? r.get("risk_score").toNumber() : r.get("risk_score")
                        : null,
                    beneficiaryCount,
                };
            })
            .filter(Boolean);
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

/* ---------- City Beneficiaries (Welfare Fraud) ---------- */

/**
 * Search by city name → return all people in that city who received welfare benefits.
 * Returns graph data (nodes + edges) for visualization.
 *
 * Graph pattern:
 *   (MUNICIPIO) ←[:RESIDE_EM]- (PESSOA) -[:RECEBEU_AUXILIO]→ (BENEFICIO)
 */
export async function getCityBeneficiaries(
    cityName: string,
    limit: number = 200
) {
    const session = getSession();
    try {
        const result = await session.run(
            `// Find the city
             MATCH (city:Entity)
             WHERE (city.type IN ["MUNICIPIO", "CIDADE"])
               AND toLower(city.name) CONTAINS toLower($cityName)
             WITH city LIMIT 1

             // Find people who live in that city AND received welfare benefits
             MATCH (person:Entity {type: "PESSOA"})-[:RESIDE_EM]->(city)
             MATCH (person)-[aux:RECEBEU_AUXILIO]->(beneficio:Entity {type: "BENEFICIO"})

             // Aggregate payments per person per benefit
             WITH city, person, beneficio,
                  count(aux) AS numPayments,
                  sum(CASE WHEN aux.valor IS NOT NULL THEN aux.valor ELSE 0 END) AS totalValor,
                  collect(DISTINCT aux.mes_referencia)[0..3] AS sampleMonths

             RETURN city, elementId(city) AS cityId,
                    person, elementId(person) AS personId,
                    beneficio, elementId(beneficio) AS beneficioId,
                    numPayments, totalValor, sampleMonths
             ORDER BY totalValor DESC
             LIMIT $limit`,
            { cityName, limit }
        );

        if (result.records.length === 0) return { nodes: [], edges: [], summary: { city: cityName, totalBeneficiaries: 0, totalValue: 0 } };

        const nodesMap = new Map<string, Record<string, unknown>>();
        const edges: Array<Record<string, unknown>> = [];
        let totalValue = 0;
        let cityDisplayName = cityName;

        for (const rec of result.records) {
            const city = rec.get("city").properties;
            const cityId = rec.get("cityId");
            const person = rec.get("person").properties;
            const personId = rec.get("personId");
            const beneficio = rec.get("beneficio").properties;
            const beneficioId = rec.get("beneficioId");
            const numPayments = typeof rec.get("numPayments")?.toNumber === "function"
                ? rec.get("numPayments").toNumber() : rec.get("numPayments") as number;
            const valor = typeof rec.get("totalValor")?.toNumber === "function"
                ? rec.get("totalValor").toNumber() : rec.get("totalValor") as number;

            cityDisplayName = city.name;
            totalValue += valor;

            // City node
            if (!nodesMap.has(cityId)) {
                nodesMap.set(cityId, {
                    id: cityId, label: city.name, type: city.type, properties: city,
                });
            }

            // Person node
            if (!nodesMap.has(personId)) {
                nodesMap.set(personId, {
                    id: personId, label: person.name, type: person.type,
                    properties: { ...person, totalAuxilio: valor, numPayments },
                });
            }

            // Benefit program node
            if (!nodesMap.has(beneficioId)) {
                nodesMap.set(beneficioId, {
                    id: beneficioId, label: beneficio.name, type: beneficio.type, properties: beneficio,
                });
            }

            // Edges: person → city (RESIDE_EM)
            edges.push({
                id: `reside_${personId}_${cityId}`,
                source: personId, target: cityId,
                type: "RESIDE_EM", properties: {},
            });

            // Edges: person → benefit (RECEBEU_AUXILIO)
            edges.push({
                id: `auxilio_${personId}_${beneficioId}`,
                source: personId, target: beneficioId,
                type: "RECEBEU_AUXILIO",
                properties: { totalValor: valor, numPayments, sampleMonths: rec.get("sampleMonths") },
            });
        }

        return {
            nodes: Array.from(nodesMap.values()),
            edges,
            summary: {
                city: cityDisplayName,
                totalBeneficiaries: nodesMap.size - 2, // minus city + benefit nodes
                totalValue,
            },
        };
    } finally {
        await session.close();
    }
}
