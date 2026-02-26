/**
 * AI Risk Analysis Engine.
 * Uses Ollama to analyze entities and persist risk scores in Neo4j.
 */

import { getSession } from "../neo4j";
import { queryOllama, checkOllama } from "../ollama";

export interface RiskResult {
    entityName: string;
    risk_score: number;
    risk_level: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
    risk_explanation: string;
}

/**
 * Analyze a single entity and persist the risk score.
 */
export async function analyzeEntityRisk(entityName: string): Promise<RiskResult> {
    // 1. Fetch entity relationships
    const session = getSession();
    let relationships: Array<{ type: string; target: string; details: string }> = [];
    try {
        const result = await session.run(
            `MATCH (e:Entity {name: $name})-[r]-(other:Entity)
             RETURN type(r) AS relType, other.name AS target, other.type AS targetType,
                    properties(r) AS details
             LIMIT 50`,
            { name: entityName }
        );
        relationships = result.records.map((rec) => ({
            type: rec.get("relType"),
            target: `${rec.get("target")} (${rec.get("targetType")})`,
            details: JSON.stringify(rec.get("details")),
        }));
    } finally {
        await session.close();
    }

    const relDesc = relationships
        .map((r) => `- ${r.type} → ${r.target}${r.details !== "{}" ? ` [${r.details}]` : ""}`)
        .join("\n");

    const prompt = `You are a corruption intelligence AI specialized in Brazilian public integrity analysis.

Analyze this entity and its relationships. Detect suspicious ownership patterns, conflicts of interest, or corruption indicators.

Entity: ${entityName}

Relationships:
${relDesc || "(no relationships found)"}

Respond ONLY in JSON:
{
  "risk_score": <number 0-100>,
  "risk_level": "<LOW | MEDIUM | HIGH | CRITICAL>",
  "explanation": "<detailed explanation in Portuguese>"
}`;

    let risk_score = 0;
    let risk_level: RiskResult["risk_level"] = "LOW";
    let risk_explanation = "Análise não disponível";

    const ollamaOk = await checkOllama();
    if (ollamaOk) {
        try {
            const raw = await queryOllama(prompt);
            const match = raw.match(/\{[\s\S]*\}/);
            if (match) {
                const parsed = JSON.parse(match[0]);
                risk_score = Math.min(100, Math.max(0, parsed.risk_score || 0));
                risk_level = parsed.risk_level || "LOW";
                risk_explanation = parsed.explanation || raw;
            }
        } catch {
            // Fallback: heuristic based on connection count
            risk_score = Math.min(100, relationships.length * 8);
            risk_level = risk_score >= 75 ? "CRITICAL" : risk_score >= 50 ? "HIGH" : risk_score >= 25 ? "MEDIUM" : "LOW";
            risk_explanation = `Score heurístico baseado em ${relationships.length} conexões (Ollama indisponível)`;
        }
    } else {
        // Heuristic when Ollama is offline
        risk_score = Math.min(100, relationships.length * 8);
        risk_level = risk_score >= 75 ? "CRITICAL" : risk_score >= 50 ? "HIGH" : risk_score >= 25 ? "MEDIUM" : "LOW";
        risk_explanation = `Score heurístico baseado em ${relationships.length} conexões (Ollama indisponível)`;
    }

    // 2. Persist to Neo4j
    const session2 = getSession();
    try {
        await session2.run(
            `MATCH (e:Entity {name: $name})
             SET e.risk_score = $risk_score,
                 e.risk_level = $risk_level,
                 e.risk_explanation = $risk_explanation,
                 e.risk_analyzed_at = datetime()`,
            { name: entityName, risk_score, risk_level, risk_explanation }
        );
    } finally {
        await session2.close();
    }

    return { entityName, risk_score, risk_level, risk_explanation };
}

/**
 * Get entities that haven't been risk-analyzed yet.
 */
export async function getUnanalyzedEntities(limit: number = 50): Promise<string[]> {
    const session = getSession();
    try {
        const result = await session.run(
            `MATCH (e:Entity)
             WHERE e.risk_score IS NULL
             RETURN e.name AS name
             LIMIT $limit`,
            { limit }
        );
        return result.records.map((r) => r.get("name") as string);
    } finally {
        await session.close();
    }
}

/**
 * Get entity detail for the investigation panel.
 */
export async function getEntityDetail(name: string): Promise<Record<string, unknown> | null> {
    const session = getSession();
    try {
        const result = await session.run(
            `MATCH (e:Entity {name: $name})
             OPTIONAL MATCH (e)-[r]-(other:Entity)
             WITH e, collect({type: type(r), target: other.name, targetType: other.type, props: properties(r)}) AS rels
             RETURN e, elementId(e) AS eid, rels, size(rels) AS relCount`,
            { name }
        );
        if (result.records.length === 0) return null;
        const rec = result.records[0];
        const entity = rec.get("e").properties;
        return {
            id: rec.get("eid"),
            ...entity,
            relationships: rec.get("rels"),
            relationshipCount: typeof rec.get("relCount")?.toNumber === "function"
                ? rec.get("relCount").toNumber()
                : rec.get("relCount"),
        };
    } finally {
        await session.close();
    }
}
