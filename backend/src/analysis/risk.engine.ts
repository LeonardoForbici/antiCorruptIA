/**
 * AI Risk Analysis Engine.
 * Uses Ollama to analyze entities and persist risk scores in Neo4j.
 */

import { getSession } from "../neo4j";
import { queryOllama, checkOllama } from "../ollama";
import { createJob, updateJob, completeJob, failJob, JobProgress } from "../job.queue";

export interface RiskResult {
    entityName: string;
    risk_score: number;
    risk_level: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
    risk_explanation: string;
}

/**
 * Analyze a single entity and persist the risk score.
 * Uses a 2-hop critical-path subgraph for richer AI context.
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

    // 2. Fetch 2-hop critical paths for topological context
    const criticalPaths = await fetchCriticalPaths(entityName);

    // 2b. Fetch annual payment history for revenue growth analysis
    const paymentHistory = await fetchPaymentHistory(entityName);

    // 3. Build prompt with path-based description
    const pathDesc = criticalPaths.length > 0
        ? criticalPaths.join("\n")
        : "(nenhum caminho crítico encontrado)";

    const paymentDesc = paymentHistory.length > 0
        ? paymentHistory.join("\n")
        : "(nenhum histórico de pagamentos encontrado)";

    const relDesc = relationships
        .map((r) => `- ${r.type} → ${r.target}${r.details !== "{}" ? ` [${r.details}]` : ""}`)
        .join("\n");

    const prompt = `Você é uma IA de inteligência anticorrupção especializada em integridade pública brasileira.

Analise esta entidade e seus caminhos críticos no grafo. Detecte padrões suspeitos de propriedade, conflitos de interesse, autocontratação ou indicadores de corrupção.

ENTIDADE: ${entityName}

CAMINHOS CRÍTICOS NO GRAFO (2 saltos):
${pathDesc}

HISTÓRICO DE PAGAMENTOS PÚBLICOS (por ano):
${paymentDesc}

RELAÇÕES DIRETAS (${relationships.length}):
${relDesc || "(nenhuma encontrada)"}

EXEMPLOS DE PADRÕES SUSPEITOS REAIS:
1. FRACIONAMENTO DE DESPESA: Contrato de R$100mil dividido em 4 parcelas de R$24.9mil para evitar licitação.
2. FAVORECIMENTO DE DOADOR: Doador de campanha recebe contratos do órgão do político eleito.
3. TESTA-DE-FERRO (LARANJA): Pessoa sem renda aparente é sócia de 8+ empresas que recebem dinheiro público.
4. CRESCIMENTO ANORMAL: Empresa com faturamento público que cresce >200% em um único ano sem justificativa.
5. CONCENTRAÇÃO: >80% da receita pública de um único órgão = dependência suspeita.

Responda APENAS em JSON:
{
  "risk_score": <número 0-100>,
  "risk_level": "<LOW | MEDIUM | HIGH | CRITICAL>",
  "explanation": "<explicação detalhada em Português>"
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

    // 4. Persist to Neo4j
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
 * Non-blocking version: creates a job and runs analysis in the background.
 * Returns the JobProgress immediately so the API can respond fast.
 */
export function analyzeEntityRiskAsync(entityName: string): JobProgress {
    const job = createJob(`Risk: ${entityName}`);
    setImmediate(async () => {
        try {
            updateJob(job.id, { status: "processing", message: `Analisando ${entityName}...` });
            const result = await analyzeEntityRisk(entityName);
            completeJob(job.id, `Score: ${result.risk_score} (${result.risk_level})`);
        } catch (err) {
            failJob(job.id, (err as Error).message);
        }
    });
    return job;
}

/**
 * Fetches 2-hop critical paths from an entity to build topological context.
 * Returns human-readable path descriptions like:
 *   "Pessoa A → SÓCIA DE → Empresa B → CONTRATADA POR → Órgão C"
 */
async function fetchCriticalPaths(entityName: string): Promise<string[]> {
    const session = getSession();
    try {
        const result = await session.run(
            `MATCH path = (e:Entity {name: $name})-[r1]-(hop1:Entity)-[r2]-(hop2:Entity)
             WHERE hop2 <> e
             WITH e, r1, hop1, r2, hop2,
                  CASE WHEN startNode(r1) = e THEN '→' ELSE '←' END AS dir1,
                  CASE WHEN startNode(r2) = hop1 THEN '→' ELSE '←' END AS dir2
             RETURN e.name + ' ' + dir1 + ' [' + type(r1) + '] ' + dir1 + ' ' +
                    hop1.name + ' (' + COALESCE(hop1.type, '?') + ') ' +
                    dir2 + ' [' + type(r2) + '] ' + dir2 + ' ' +
                    hop2.name + ' (' + COALESCE(hop2.type, '?') + ')' AS pathDesc
             LIMIT 30`,
            { name: entityName }
        );
        return result.records.map((r) => r.get("pathDesc") as string);
    } catch {
        return [];
    } finally {
        await session.close();
    }
}

/**
 * Fetches annual payment aggregation for an entity.
 * Returns lines like:
 *   "2022: R$ 450.000 de 3 órgãos"
 *   "2023: R$ 1.200.000 de 2 órgãos (↑ 167%)"
 */
async function fetchPaymentHistory(entityName: string): Promise<string[]> {
    const session = getSession();
    try {
        const result = await session.run(
            `MATCH (org:Entity)-[r:PAGOU|PAYS]->(e:Entity {name: $name})
             WHERE r.valor IS NOT NULL
             WITH substring(COALESCE(r.data, ''), 0, 4) AS year,
                  org.name AS orgName,
                  toFloat(r.valor) AS valor
             WHERE year =~ '\\\\d{4}'
             WITH year, sum(valor) AS totalYear, count(DISTINCT orgName) AS orgCount
             ORDER BY year
             RETURN year, totalYear, orgCount`,
            { name: entityName }
        );

        if (result.records.length === 0) {
            // Also try incoming (entity pays others — for orgaos)
            const result2 = await session.run(
                `MATCH (e:Entity {name: $name})-[r:PAGOU|PAYS]->(fav:Entity)
                 WHERE r.valor IS NOT NULL
                 WITH substring(COALESCE(r.data, ''), 0, 4) AS year,
                      toFloat(r.valor) AS valor
                 WHERE year =~ '\\\\d{4}'
                 WITH year, sum(valor) AS totalYear, count(*) AS payCount
                 ORDER BY year
                 RETURN year, totalYear, payCount`,
                { name: entityName }
            );
            return result2.records.map((r) => {
                const total = typeof r.get("totalYear")?.toNumber === "function" ? r.get("totalYear").toNumber() : r.get("totalYear") as number;
                const count = typeof r.get("payCount")?.toNumber === "function" ? r.get("payCount").toNumber() : r.get("payCount") as number;
                return `${r.get("year")}: R$ ${total.toLocaleString("pt-BR")} (${count} pagamentos emitidos)`;
            });
        }

        const lines: string[] = [];
        let prevTotal = 0;
        for (const r of result.records) {
            const total = typeof r.get("totalYear")?.toNumber === "function" ? r.get("totalYear").toNumber() : r.get("totalYear") as number;
            const orgCount = typeof r.get("orgCount")?.toNumber === "function" ? r.get("orgCount").toNumber() : r.get("orgCount") as number;
            let growth = "";
            if (prevTotal > 0) {
                const pct = Math.round(((total - prevTotal) / prevTotal) * 100);
                growth = pct > 0 ? ` (\u2191 ${pct}%)` : ` (\u2193 ${Math.abs(pct)}%)`;
            }
            lines.push(`${r.get("year")}: R$ ${total.toLocaleString("pt-BR")} de ${orgCount} \u00f3rg\u00e3o(s)${growth}`);
            prevTotal = total;
        }
        return lines;
    } catch {
        return [];
    } finally {
        await session.close();
    }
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
             LIMIT toInteger($limit)`,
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
