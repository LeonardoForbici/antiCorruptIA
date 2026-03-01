/**
 * Suspicious Pattern Detection Engine.
 *
 * Detects:
 * 1. Person owns company that receives government money
 * 2. Circular ownership chains
 * 3. Shared addresses between entities
 * 4. Family relationships (same surname heuristic)
 * 5. Conflict of interest (public servant connected to contracted company)
 *
 * All detection uses Neo4j Cypher queries for performance at scale.
 */

import { getSession } from "../neo4j";
import { queryOllama } from "../ollama";

/* ---------- Types ---------- */

export interface SuspiciousPattern {
    type: string;
    severity: "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";
    description: string;
    entities: string[];
    details: Record<string, unknown>;
}

export interface SuspiciousReport {
    totalPatterns: number;
    patterns: SuspiciousPattern[];
    scannedAt: string;
}

/* ---------- Main Detection ---------- */

export async function detectAllSuspiciousPatterns(): Promise<SuspiciousReport> {
    const patterns: SuspiciousPattern[] = [];

    console.log("[Suspicious] Running detection engine...");

    const [govMoney, circular, sharedAddr, family, conflict, sanctioned, favoritism] = await Promise.allSettled([
        detectGovMoneyToOwner(),
        detectCircularOwnership(),
        detectSharedAddresses(),
        detectFamilyRelationships(),
        detectConflictOfInterest(),
        detectSanctionedContractor(),
        detectAmendmentFavoritism(),
    ]);

    if (govMoney.status === "fulfilled") patterns.push(...govMoney.value);
    if (circular.status === "fulfilled") patterns.push(...circular.value);
    if (sharedAddr.status === "fulfilled") patterns.push(...sharedAddr.value);
    if (family.status === "fulfilled") patterns.push(...family.value);
    if (conflict.status === "fulfilled") patterns.push(...conflict.value);
    if (sanctioned.status === "fulfilled") patterns.push(...sanctioned.value);
    if (favoritism.status === "fulfilled") patterns.push(...favoritism.value);

    console.log(`[Suspicious] Found ${patterns.length} suspicious patterns`);

    return {
        totalPatterns: patterns.length,
        patterns: patterns.sort((a, b) => severityOrder(b.severity) - severityOrder(a.severity)),
        scannedAt: new Date().toISOString(),
    };
}

function severityOrder(s: string): number {
    switch (s) {
        case "CRITICAL": return 4;
        case "HIGH": return 3;
        case "MEDIUM": return 2;
        case "LOW": return 1;
        default: return 0;
    }
}

/* ---------- 1. Gov Money → Owner ---------- */

/**
 * Detects: Person who owns a company that receives government contracts/payments.
 * Pattern: (:Person)-[:OWNS]->(:Company)<-[:CONTRATOU|PAYS]-(:GovernmentEntity)
 */
async function detectGovMoneyToOwner(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (person:Entity {type: "PESSOA"})-[:OWNS|SOCIA|SOCIO]->(company:Entity {type: "EMPRESA"})
            MATCH (gov:Entity)-[:CONTRATOU|PAYS]->(company)
            WHERE gov.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
            RETURN person.name AS personName,
                   company.name AS companyName,
                   gov.name AS govName,
                   properties(company) AS companyProps
            LIMIT 50
        `);

        return result.records.map((r) => ({
            type: "GOV_MONEY_TO_OWNER",
            severity: "HIGH" as const,
            description: `${r.get("personName")} owns ${r.get("companyName")} which receives money from ${r.get("govName")}`,
            entities: [r.get("personName"), r.get("companyName"), r.get("govName")],
            details: {
                person: r.get("personName"),
                company: r.get("companyName"),
                government: r.get("govName"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 2. Circular Ownership ---------- */

/**
 * Detects circular ownership chains (A owns B, B owns C, C owns A).
 */
async function detectCircularOwnership(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH path = (a:Entity)-[:OWNS|SOCIA|SOCIO*2..5]->(a)
            RETURN [n IN nodes(path) | n.name] AS chain
            LIMIT 20
        `);

        return result.records.map((r) => {
            const chain = r.get("chain") as string[];
            return {
                type: "CIRCULAR_OWNERSHIP",
                severity: "CRITICAL" as const,
                description: `Circular ownership detected: ${chain.join(" → ")}`,
                entities: chain,
                details: { chain },
            };
        });
    } finally {
        await session.close();
    }
}

/* ---------- 3. Shared Addresses ---------- */

/**
 * Detects entities at the same address (by CEP or logradouro).
 */
async function detectSharedAddresses(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (a:Entity)-[r1:LOCATED_IN]->(loc:Entity)
            MATCH (b:Entity)-[r2:LOCATED_IN]->(loc)
            WHERE a <> b AND a.type <> b.type
              AND (r1.cep IS NOT NULL AND r1.cep = r2.cep AND r1.cep <> "")
            RETURN a.name AS entity1, a.type AS type1,
                   b.name AS entity2, b.type AS type2,
                   loc.name AS location, r1.cep AS cep
            LIMIT 30
        `);

        return result.records.map((r) => ({
            type: "SHARED_ADDRESS",
            severity: "MEDIUM" as const,
            description: `${r.get("entity1")} (${r.get("type1")}) and ${r.get("entity2")} (${r.get("type2")}) share same address at ${r.get("location")}`,
            entities: [r.get("entity1"), r.get("entity2")],
            details: {
                entity1: r.get("entity1"),
                entity2: r.get("entity2"),
                location: r.get("location"),
                cep: r.get("cep"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 4. Family Relationships ---------- */

/**
 * Detects potential family relationships using surname matching.
 * Looks for people with the same surname who are connected to:
 * - Same government entity (one works, one owns contracted company)
 * - Same company
 */
async function detectFamilyRelationships(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        // Find people with matching surnames who are connected through gov/company
        const result = await session.run(`
            MATCH (p1:Entity {type: "PESSOA"})-[:WORKS_FOR|CHEFIA|DIRIGE]->(org:Entity)
            MATCH (org)-[:CONTRATOU]->(company:Entity {type: "EMPRESA"})
            MATCH (p2:Entity {type: "PESSOA"})-[:OWNS|SOCIA|SOCIO]->(company)
            WHERE p1 <> p2
              AND split(p1.name, " ")[-1] = split(p2.name, " ")[-1]
              AND size(split(p1.name, " ")[-1]) > 2
            RETURN p1.name AS person1, p2.name AS person2,
                   org.name AS org, company.name AS company,
                   split(p1.name, " ")[-1] AS surname
            LIMIT 20
        `);

        return result.records.map((r) => ({
            type: "FAMILY_CONNECTION",
            severity: "HIGH" as const,
            description: `Possible family: ${r.get("person1")} works at ${r.get("org")} which contracted ${r.get("company")} owned by ${r.get("person2")} (surname: ${r.get("surname")})`,
            entities: [r.get("person1"), r.get("person2"), r.get("org"), r.get("company")],
            details: {
                person1: r.get("person1"),
                person2: r.get("person2"),
                org: r.get("org"),
                company: r.get("company"),
                surname: r.get("surname"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 5. Conflict of Interest ---------- */

/**
 * Detects public servants who:
 * - Were employees of a company that later won government contracts
 * - Are members of a political party and hold a position related to contracts
 */
async function detectConflictOfInterest(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (person:Entity {type: "PESSOA"})-[:EX_FUNCIONARIA|EX_FUNCIONARIO]->(company:Entity {type: "EMPRESA"})
            MATCH (gov:Entity)-[:CONTRATOU]->(company)
            WHERE gov.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
            OPTIONAL MATCH (person)-[:WORKS_FOR|CHEFIA|DIRIGE]->(gov2:Entity)
            RETURN person.name AS personName,
                   company.name AS companyName,
                   gov.name AS govContractor,
                   gov2.name AS currentOrg
            LIMIT 20
        `);

        return result.records.map((r) => ({
            type: "CONFLICT_OF_INTEREST",
            severity: "CRITICAL" as const,
            description: `${r.get("personName")} is a former employee of ${r.get("companyName")} which is contracted by ${r.get("govContractor")}${r.get("currentOrg") ? ` (currently works at ${r.get("currentOrg")})` : ""}`,
            entities: [r.get("personName"), r.get("companyName"), r.get("govContractor")].filter(Boolean),
            details: {
                person: r.get("personName"),
                company: r.get("companyName"),
                govContractor: r.get("govContractor"),
                currentOrg: r.get("currentOrg"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 6. Sanctioned Contractor ---------- */

/**
 * Detects: Contract awarded to a sanctioned company (CEIS/CNEP).
 * Pattern: (:OrgaoPublico|:Cidade)-[:CONTRATOU]->(:Empresa)-[:SOFREU]->(:Sancao)
 */
async function detectSanctionedContractor(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (gov:Entity)-[rc:CONTRATOU]->(company:Entity {type: "EMPRESA"})-[:SOFREU]->(sancao:Entity {type: "SANCAO"})
            WHERE gov.type IN ["ORGAO_PUBLICO", "GovernmentEntity", "CIDADE", "ESTADO"]
            RETURN gov.name AS govName, company.name AS companyName, sancao.name AS sancaoName,
                   rc.valor AS valor, sancao.tipo AS tipoSancao, properties(sancao) AS sancaoProps
            LIMIT 30
        `);

        return result.records.map((r) => ({
            type: "SANCTIONED_CONTRACTOR",
            severity: "CRITICAL" as const,
            description: `${r.get("govName")} contracted ${r.get("companyName")} which has an active/past sanction: ${r.get("tipoSancao")}`,
            entities: [r.get("govName"), r.get("companyName"), r.get("sancaoName")],
            details: {
                government: r.get("govName"),
                company: r.get("companyName"),
                sanction: r.get("sancaoName"),
                contract_value: r.get("valor"),
                sanction_details: r.get("sancaoProps"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 7. Amendment Favoritism ---------- */

/**
 * Detects: Politician sends amendment to city, city contracts company, company donated to politician.
 */
async function detectAmendmentFavoritism(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (politician:Entity)-[:ENVIOU]->(emenda:Entity {type: "EMENDA"})-[:DESTINADA_A]->(city:Entity {type: "CIDADE"})
            MATCH (city)-[rc:CONTRATOU]->(company:Entity {type: "EMPRESA"})
            MATCH (company)-[:DOOU_PARA|FINANCIOU|DOACAO]->(recebedor:Entity)
            WHERE recebedor.name = politician.name 
               OR (recebedor)-[:MEMBER_OF|IS_PERSON]->(politician)
            RETURN politician.name AS polName, city.name AS cityName, company.name AS companyName,
                   emenda.name AS emendaName, rc.valor AS contractValue
            LIMIT 20
        `);

        return result.records.map((r) => ({
            type: "AMENDMENT_FAVORITISM",
            severity: "CRITICAL" as const,
            description: `${r.get("polName")} sent ${r.get("emendaName")} to ${r.get("cityName")}, which contracted ${r.get("companyName")} (a campaign donor to the politician)`,
            entities: [r.get("polName"), r.get("cityName"), r.get("companyName"), r.get("emendaName")],
            details: {
                politician: r.get("polName"),
                city: r.get("cityName"),
                company: r.get("companyName"),
                amendment: r.get("emendaName"),
                contract_value: r.get("contractValue"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- AI-Enhanced Analysis ---------- */

/**
 * Uses Ollama to analyze a suspicious pattern and provide deeper insight.
 */
export async function analyzePatternWithAI(pattern: SuspiciousPattern): Promise<{
    risk_score: number;
    explanation: string;
}> {
    const prompt = `You are an anti - corruption AI specialized in Brazilian public integrity.

Analyze this suspicious pattern and detect potential corruption or conflict of interest:

Pattern Type: ${pattern.type}
        Severity: ${pattern.severity}
        Description: ${pattern.description}
Entities involved: ${pattern.entities.join(", ")}
        Details: ${JSON.stringify(pattern.details)}

        Respond in JSON with:
        {
            "risk_score": <number 0 - 100 >,
                "explanation": "<detailed explanation in Portuguese>"
        }

Respond ONLY with the JSON, no additional text.`;

    try {
        const raw = await queryOllama(prompt);
        const match = raw.match(/\{[\s\S]*\}/);
        if (match) {
            const parsed = JSON.parse(match[0]);
            return {
                risk_score: parsed.risk_score || 0,
                explanation: parsed.explanation || raw,
            };
        }
        return { risk_score: 50, explanation: raw };
    } catch {
        return { risk_score: -1, explanation: "AI analysis unavailable" };
    }
}

/* ---------- Get Suspicious Entities (High Risk) ---------- */

export async function getSuspiciousEntities(limit: number = 20): Promise<Array<{
    name: string;
    type: string;
    risk_score: number;
    connections: number;
}>> {
    const session = getSession();
    try {
        const result = await session.run(`
        MATCH(e: Entity)
            WHERE e.risk_score IS NOT NULL AND e.risk_score > 0
            OPTIONAL MATCH(e) - [r] - ()
            RETURN e.name AS name, e.type AS type, e.risk_score AS risk_score,
            count(r) AS connections
            ORDER BY e.risk_score DESC
            LIMIT $limit
            `, { limit: limit });

        return result.records.map((r) => ({
            name: r.get("name"),
            type: r.get("type"),
            risk_score: typeof r.get("risk_score")?.toNumber === "function"
                ? r.get("risk_score").toNumber()
                : r.get("risk_score") as number,
            connections: typeof r.get("connections")?.toNumber === "function"
                ? r.get("connections").toNumber()
                : r.get("connections") as number,
        }));
    } finally {
        await session.close();
    }
}
