/**
 * OllamaService — Production-ready AI service layer.
 *
 * Provides high-level methods for:
 * - Entity analysis & corruption risk scoring
 * - Entity matching (deduplication)
 * - Cypher query generation
 * - Entity normalization
 * - Relationship analysis
 *
 * Uses llama3.1 for analysis and deepseek-coder for code generation.
 * All methods include structured error handling and typed returns.
 */

import { ollamaGenerate, extractJson, isOllamaOnline } from "./ollama.client";

/* ================================================================
   TYPES
   ================================================================ */

export interface EntityAnalysisInput {
    name: string;
    type: string;
    cpf?: string;
    cnpj?: string;
    properties?: Record<string, unknown>;
}

export interface RelationshipInput {
    type: string;
    target: string;
    targetType?: string;
    details?: string;
}

export interface EntityAnalysisResult {
    risk_score: number;
    risk_level: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
    explanation: string;
    suspicious_flags: string[];
    recommendations?: string[];
}

export interface EntityMatchResult {
    match_probability: number;
    reason: string;
    is_match: boolean;
}

export interface CypherQueryResult {
    query: string;
    explanation: string;
    parameters?: Record<string, unknown>;
}

export interface NormalizedEntity {
    name: string;
    type: string;
    normalized_name: string;
    aliases?: string[];
    corrections?: string[];
}

export interface RelationshipAnalysisResult {
    risk_score: number;
    pattern_type: string;
    explanation: string;
    is_suspicious: boolean;
    confidence: number;
}

/* ================================================================
   MODELS
   ================================================================ */

const MODEL_ANALYSIS = "llama3.1";
const MODEL_CODER = "deepseek-coder";

const ANALYSIS_OPTIONS = {
    temperature: 0.2,
    top_p: 0.9,
    num_predict: 2048,
};

const CODER_OPTIONS = {
    temperature: 0.1,
    top_p: 0.95,
    num_predict: 1024,
    stop: ["```\n\n"],
};

/**
 * Few-shot system prompt with real Brazilian corruption patterns.
 * Injected into entity analysis calls so the LLM recognizes known fraud schemes.
 */
const SYSTEM_PROMPT_CORRUPTION = `Você é uma IA de inteligência anticorrupção especializada em integridade pública brasileira.
Seu objetivo é analisar entidades e seus relacionamentos em um grafo Neo4j para detectar indícios de corrupção, fraude ou conflito de interesse.

Aqui estão exemplos reais de padrões de corrupção brasileiros que você deve reconhecer:

EXEMPLO 1 — FRACIONAMENTO DE DESPESA:
Um órgão público divide um contrato de R$100.000 em 4 parcelas de R$24.900 cada para evitar o limite de dispensa de licitação (R$25.000). Indicador: múltiplos contratos com a mesma empresa, valores logo abaixo do teto legal, datas próximas.
Risk Score: 85, Severity: CRITICAL.

EXEMPLO 2 — FAVORECIMENTO DE DOADOR DE CAMPANHA:
Um político eleito direciona contratos do seu órgão para uma empresa cujo dono doou para sua campanha. Indicador: relação DOOU_PARA entre empresa/pessoa e candidato, seguida de relação CONTRATOU do órgão do mesmo candidato.
Risk Score: 90, Severity: CRITICAL.

EXEMPLO 3 — TESTA-DE-FERRO (LARANJA):
Uma pessoa sem renda aparente ou com perfil socioeconômico incompatível é sócia-administradora de 8+ empresas que recebem contratos governamentais. As empresas atuam em setores completamente diferentes (construção, TI, saúde).
Risk Score: 95, Severity: CRITICAL.

Sempre responda em Português. Sempre retorne JSON válido.`;

/* ================================================================
   SERVICE CLASS
   ================================================================ */

export class OllamaService {
    private online: boolean | null = null;

    /**
     * Check if Ollama is available. Result is cached for 30s.
     */
    async isAvailable(): Promise<boolean> {
        if (this.online !== null) return this.online;
        this.online = await isOllamaOnline();
        // Reset cache after 30s
        setTimeout(() => { this.online = null; }, 30_000);
        return this.online;
    }

    /* ────────────────────────────────────────────────────────────
       1. ENTITY ANALYSIS — Corruption Risk Scoring
       ──────────────────────────────────────────────────────────── */

    async analyzeEntity(
        entity: EntityAnalysisInput,
        relationships: RelationshipInput[]
    ): Promise<EntityAnalysisResult> {
        const relDesc = relationships
            .map(
                (r) =>
                    `- [${r.type}] → ${r.target}${r.targetType ? ` (${r.targetType})` : ""}${r.details ? ` — ${r.details}` : ""}`
            )
            .join("\n");

        const entityDesc = [
            `Nome: ${entity.name}`,
            `Tipo: ${entity.type}`,
            entity.cpf ? `CPF: ${entity.cpf}` : null,
            entity.cnpj ? `CNPJ: ${entity.cnpj}` : null,
        ]
            .filter(Boolean)
            .join("\n");

        const prompt = `You are an anti-corruption intelligence AI specialized in Brazilian public integrity analysis.

Analyze this entity and its relationships. Detect suspicious ownership patterns, conflicts of interest, self-dealing, insider connections, or corruption indicators.

ENTITY:
${entityDesc}

RELATIONSHIPS (${relationships.length}):
${relDesc || "(none found)"}

Respond ONLY in JSON with this exact schema:
{
  "risk_score": <integer 0-100>,
  "risk_level": "<LOW | MEDIUM | HIGH | CRITICAL>",
  "explanation": "<detailed explanation in Portuguese>",
  "suspicious_flags": ["<list of specific suspicious findings>"],
  "recommendations": ["<list of recommended investigation actions>"]
}`;

        const raw = await ollamaGenerate(
            {
                model: MODEL_ANALYSIS,
                prompt,
                system: SYSTEM_PROMPT_CORRUPTION,
                options: ANALYSIS_OPTIONS,
            },
            90_000
        );

        const parsed = extractJson<EntityAnalysisResult>(raw);

        if (parsed && typeof parsed.risk_score === "number") {
            return {
                risk_score: Math.min(100, Math.max(0, parsed.risk_score)),
                risk_level: parsed.risk_level || this.scoreToLevel(parsed.risk_score),
                explanation: parsed.explanation || raw,
                suspicious_flags: Array.isArray(parsed.suspicious_flags)
                    ? parsed.suspicious_flags
                    : [],
                recommendations: Array.isArray(parsed.recommendations)
                    ? parsed.recommendations
                    : [],
            };
        }

        // Fallback: heuristic score
        const heuristicScore = Math.min(100, relationships.length * 10);
        return {
            risk_score: heuristicScore,
            risk_level: this.scoreToLevel(heuristicScore),
            explanation: `Análise automática: ${relationships.length} conexões detectadas. Resposta da IA não pôde ser processada.`,
            suspicious_flags: [],
            recommendations: ["Verificar conexões manualmente"],
        };
    }

    /* ────────────────────────────────────────────────────────────
       2. ENTITY MATCHING — Deduplication
       ──────────────────────────────────────────────────────────── */

    async matchEntities(
        entityA: EntityAnalysisInput,
        entityB: EntityAnalysisInput
    ): Promise<EntityMatchResult> {
        const prompt = `You are an entity resolution AI for Brazilian public records.

Determine if these two records refer to the SAME person or company, considering:
- Name variations (accents, abbreviations, maiden/married names)
- Document numbers (CPF, CNPJ)
- Common data entry errors

ENTITY A:
Name: ${entityA.name}
Type: ${entityA.type}
${entityA.cpf ? `CPF: ${entityA.cpf}` : ""}
${entityA.cnpj ? `CNPJ: ${entityA.cnpj}` : ""}

ENTITY B:
Name: ${entityB.name}
Type: ${entityB.type}
${entityB.cpf ? `CPF: ${entityB.cpf}` : ""}
${entityB.cnpj ? `CNPJ: ${entityB.cnpj}` : ""}

Respond ONLY in JSON:
{
  "match_probability": <integer 0-100>,
  "reason": "<explanation in Portuguese>",
  "is_match": <true if probability >= 80, else false>
}`;

        const raw = await ollamaGenerate(
            { model: MODEL_ANALYSIS, prompt, options: { ...ANALYSIS_OPTIONS, num_predict: 512 } },
            60_000
        );

        const parsed = extractJson<EntityMatchResult>(raw);

        if (parsed && typeof parsed.match_probability === "number") {
            return {
                match_probability: Math.min(100, Math.max(0, parsed.match_probability)),
                reason: parsed.reason || "Sem justificativa fornecida.",
                is_match: parsed.match_probability >= 80,
            };
        }

        // Fallback: simple string comparison
        const similarity = this.simpleSimilarity(entityA.name, entityB.name);
        return {
            match_probability: Math.round(similarity * 100),
            reason: `Similaridade de nome: ${Math.round(similarity * 100)}% (IA indisponível)`,
            is_match: similarity >= 0.8,
        };
    }

    /* ────────────────────────────────────────────────────────────
       3. CYPHER QUERY GENERATION
       ──────────────────────────────────────────────────────────── */

    async generateCypherQuery(
        request: string
    ): Promise<CypherQueryResult> {
        const prompt = `You are a Neo4j Cypher query expert. The database contains:

Node labels: Entity (with properties: name, type, cpf, cnpj, risk_score, risk_level)
Entity types: PESSOA, EMPRESA, ORGAO_PUBLICO, CARGO, CIDADE, ESTADO, PARTIDO
Relationship types: OWNS, WORKS_FOR, PAYS, CONTRATOU, MEMBER_OF, LOCATED_IN, IN_STATE, SOCIA, SOCIO, PARENTE, CHEFIA, DIRIGE

Generate a safe, read-only Cypher query for this request:
"${request}"

IMPORTANT:
- Only SELECT/MATCH queries. NEVER use CREATE, DELETE, SET, MERGE, DETACH, DROP.
- Use parameterized queries when possible.
- Limit results to 100 maximum.

Respond ONLY in JSON:
{
  "query": "<cypher query>",
  "explanation": "<what this query does>",
  "parameters": { "<param_name>": "<param_value>" }
}`;

        const raw = await ollamaGenerate(
            { model: MODEL_CODER, prompt, options: CODER_OPTIONS },
            60_000
        );

        const parsed = extractJson<CypherQueryResult>(raw);

        if (parsed && typeof parsed.query === "string") {
            // Safety check: reject destructive queries
            const upper = parsed.query.toUpperCase();
            const forbidden = ["CREATE", "DELETE", "SET ", "MERGE", "DETACH", "DROP", "REMOVE"];
            const hasForbidden = forbidden.some((f) => upper.includes(f));

            if (hasForbidden) {
                return {
                    query: "",
                    explanation:
                        "⚠️ Query rejected: contains destructive operations. Only read-only queries are allowed.",
                    parameters: {},
                };
            }

            return {
                query: parsed.query,
                explanation: parsed.explanation || "",
                parameters: parsed.parameters || {},
            };
        }

        return {
            query: "",
            explanation: "Não foi possível gerar a query. Tente reformular o pedido.",
            parameters: {},
        };
    }

    /* ────────────────────────────────────────────────────────────
       4. ENTITY NORMALIZATION
       ──────────────────────────────────────────────────────────── */

    async normalizeEntity(
        entity: EntityAnalysisInput
    ): Promise<NormalizedEntity> {
        const prompt = `You are a Brazilian data normalization expert.

Normalize this entity record:
Name: ${entity.name}
Type: ${entity.type}
${entity.cpf ? `CPF: ${entity.cpf}` : ""}
${entity.cnpj ? `CNPJ: ${entity.cnpj}` : ""}

Rules:
- Person names: Title Case, remove extra whitespace, fix accents (JOAO → João)
- Company names: UPPERCASE, remove common suffixes (LTDA, S/A, ME, EPP, EIRELI)
- Remove special characters and noise
- Identify possible aliases

Respond ONLY in JSON:
{
  "name": "<original name>",
  "type": "<entity type>",
  "normalized_name": "<cleaned/normalized name>",
  "aliases": ["<possible alternative names>"],
  "corrections": ["<list of corrections made>"]
}`;

        const raw = await ollamaGenerate(
            {
                model: MODEL_ANALYSIS,
                prompt,
                options: { ...ANALYSIS_OPTIONS, num_predict: 512 },
            },
            30_000
        );

        const parsed = extractJson<NormalizedEntity>(raw);

        if (parsed && typeof parsed.normalized_name === "string") {
            return {
                name: entity.name,
                type: entity.type,
                normalized_name: parsed.normalized_name,
                aliases: Array.isArray(parsed.aliases) ? parsed.aliases : [],
                corrections: Array.isArray(parsed.corrections) ? parsed.corrections : [],
            };
        }

        // Fallback: basic normalization
        return {
            name: entity.name,
            type: entity.type,
            normalized_name:
                entity.type === "EMPRESA"
                    ? entity.name.toUpperCase().replace(/\s+(LTDA|S\/A|ME|EPP|EIRELI)\.?$/i, "").trim()
                    : this.toTitleCase(entity.name),
            aliases: [],
            corrections: ["Normalização básica (IA indisponível)"],
        };
    }

    /* ────────────────────────────────────────────────────────────
       5. RELATIONSHIP ANALYSIS
       ──────────────────────────────────────────────────────────── */

    async analyzeRelationship(
        from: EntityAnalysisInput,
        to: EntityAnalysisInput,
        relationType: string
    ): Promise<RelationshipAnalysisResult> {
        const prompt = `You are an anti-corruption intelligence AI.

Analyze this specific relationship for suspicious patterns:

FROM: ${from.name} (${from.type})
RELATIONSHIP: ${relationType}
TO: ${to.name} (${to.type})

Suspicious patterns to look for:
- Person in government contracting their own company
- Family members in related positions
- Circular ownership chains
- Hidden beneficial ownership
- Conflicts of interest

Respond ONLY in JSON:
{
  "risk_score": <integer 0-100>,
  "pattern_type": "<NORMAL | CONFLICT_OF_INTEREST | SELF_DEALING | NEPOTISM | CIRCULAR_OWNERSHIP | HIDDEN_OWNERSHIP>",
  "explanation": "<detailed explanation in Portuguese>",
  "is_suspicious": <boolean>,
  "confidence": <0.0-1.0 how confident you are>
}`;

        const raw = await ollamaGenerate(
            { model: MODEL_ANALYSIS, prompt, options: ANALYSIS_OPTIONS },
            60_000
        );

        const parsed = extractJson<RelationshipAnalysisResult>(raw);

        if (parsed && typeof parsed.risk_score === "number") {
            return {
                risk_score: Math.min(100, Math.max(0, parsed.risk_score)),
                pattern_type: parsed.pattern_type || "NORMAL",
                explanation: parsed.explanation || raw,
                is_suspicious: parsed.is_suspicious ?? parsed.risk_score >= 50,
                confidence: typeof parsed.confidence === "number"
                    ? Math.min(1, Math.max(0, parsed.confidence))
                    : 0.5,
            };
        }

        return {
            risk_score: 0,
            pattern_type: "NORMAL",
            explanation: "Não foi possível analisar esta relação (IA indisponível).",
            is_suspicious: false,
            confidence: 0,
        };
    }

    /* ────────────────────────────────────────────────────────────
       PRIVATE HELPERS
       ──────────────────────────────────────────────────────────── */

    private scoreToLevel(score: number): EntityAnalysisResult["risk_level"] {
        if (score >= 75) return "CRITICAL";
        if (score >= 50) return "HIGH";
        if (score >= 25) return "MEDIUM";
        return "LOW";
    }

    private toTitleCase(str: string): string {
        return str
            .toLowerCase()
            .replace(/\b\w/g, (c) => c.toUpperCase())
            .replace(/\s+/g, " ")
            .trim();
    }

    private simpleSimilarity(a: string, b: string): number {
        const sa = a.toLowerCase().trim();
        const sb = b.toLowerCase().trim();
        if (sa === sb) return 1;

        const setA = new Set(sa.split(/\s+/));
        const setB = new Set(sb.split(/\s+/));
        let intersection = 0;
        for (const w of setA) {
            if (setB.has(w)) intersection++;
        }
        return intersection / Math.max(setA.size, setB.size);
    }
}
