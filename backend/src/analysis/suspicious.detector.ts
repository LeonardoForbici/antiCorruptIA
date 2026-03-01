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

    const detectors = [
        detectGovMoneyToOwner(),
        detectCircularOwnership(),
        detectSharedAddresses(),
        detectFamilyRelationships(),
        detectConflictOfInterest(),
        detectSanctionedContractor(),
        detectAmendmentFavoritism(),
        detectPotentialStrawmen(),
        detectBiddingCartels(),
        detectServidorFornecedor(),
        detectExpenseSplitting(),
        detectRevenueConcentration(),
        detectCompanyOwnerOnWelfare(),
        detectPublicServantOnWelfare(),
        detectNewbornCompanies(),
        detectShareholderSanctions(),
        detectRevolvingDoor(),
        detectCrossNepotism(),
        detectDonorContractors(),
        detectAmendmentTriangulation(),
        detectSuspiciousAddressClusters(),
    ];

    const results = await Promise.allSettled(detectors);
    for (const r of results) {
        if (r.status === "fulfilled") patterns.push(...r.value);
    }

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

/* ---------- 8. Potential Strawmen (Laranjas) ---------- */

/**
 * Detects potential strawmen ("laranjas"): people who own 5+ companies
 * across 3+ distinct industry sectors (CNAE prefix), suggesting they
 * are fronting for someone else.
 */
async function detectPotentialStrawmen(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        // Try APOC-based distinct sector counting first
        let result;
        try {
            result = await session.run(`
                MATCH (p:Entity {type: "PESSOA"})-[:OWNS|SOCIA|SOCIO]->(c:Entity {type: "EMPRESA"})
                WITH p, collect(c) AS companies, count(c) AS companyCount
                WHERE companyCount >= 5
                WITH p, companies, companyCount,
                     apoc.coll.toSet([c IN companies WHERE c.cnae IS NOT NULL | substring(c.cnae, 0, 2)]) AS sectors
                WHERE size(sectors) >= 3
                RETURN p.name AS personName, companyCount,
                       size(sectors) AS distinctSectors,
                       [c IN companies | c.name][0..5] AS sampleCompanies,
                       sectors
                ORDER BY companyCount DESC
                LIMIT 30
            `);
        } catch {
            // Fallback without APOC
            result = await session.run(`
                MATCH (p:Entity {type: "PESSOA"})-[:OWNS|SOCIA|SOCIO]->(c:Entity {type: "EMPRESA"})
                WITH p, collect(c) AS companies, count(c) AS companyCount
                WHERE companyCount >= 5
                RETURN p.name AS personName, companyCount,
                       0 AS distinctSectors,
                       [c IN companies | c.name][0..5] AS sampleCompanies,
                       [] AS sectors
                ORDER BY companyCount DESC
                LIMIT 30
            `);
        }

        return result.records.map((r) => {
            const count = typeof r.get("companyCount")?.toNumber === "function"
                ? r.get("companyCount").toNumber() : r.get("companyCount") as number;
            const sectors = typeof r.get("distinctSectors")?.toNumber === "function"
                ? r.get("distinctSectors").toNumber() : r.get("distinctSectors") as number;
            return {
                type: "POTENTIAL_STRAWMAN",
                severity: (count >= 10 ? "CRITICAL" : "HIGH") as "CRITICAL" | "HIGH",
                description: `${r.get("personName")} é sócio(a) de ${count} empresas` +
                    (sectors > 0 ? ` em ${sectors} setores distintos (possível laranja)` : ` (quantidade atípica)`),
                entities: [r.get("personName"), ...(r.get("sampleCompanies") as string[])],
                details: {
                    person: r.get("personName"),
                    companyCount: count,
                    distinctSectors: sectors,
                    sampleCompanies: r.get("sampleCompanies"),
                    sectors: r.get("sectors"),
                },
            };
        });
    } finally {
        await session.close();
    }
}

/* ---------- 9. Bidding Cartels ---------- */

/**
 * Detects potential bidding cartels: pairs of companies that repeatedly
 * win contracts from the same government agency, suggesting coordinated
 * bidding ("rodízio de licitações").
 */
async function detectBiddingCartels(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (c1:Entity {type: "EMPRESA"})-[:VENCEU]->(l1:Entity)<-[:REALIZOU]-(org:Entity)
            MATCH (c2:Entity {type: "EMPRESA"})-[:VENCEU]->(l2:Entity)<-[:REALIZOU]-(org)
            WHERE c1 <> c2 AND elementId(c1) < elementId(c2)
              AND l1 <> l2
              AND org.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
            WITH c1, c2, org,
                 count(DISTINCT l1) AS winsC1,
                 count(DISTINCT l2) AS winsC2
            WHERE winsC1 + winsC2 >= 4
            RETURN c1.name AS company1, c2.name AS company2,
                   org.name AS orgName, winsC1, winsC2,
                   winsC1 + winsC2 AS totalWins
            ORDER BY totalWins DESC
            LIMIT 20
        `);

        return result.records.map((r) => {
            const w1 = typeof r.get("winsC1")?.toNumber === "function" ? r.get("winsC1").toNumber() : r.get("winsC1") as number;
            const w2 = typeof r.get("winsC2")?.toNumber === "function" ? r.get("winsC2").toNumber() : r.get("winsC2") as number;
            const total = w1 + w2;
            return {
                type: "BIDDING_CARTEL",
                severity: (total >= 8 ? "CRITICAL" : "HIGH") as "CRITICAL" | "HIGH",
                description: `Possível cartel: ${r.get("company1")} (${w1} vitórias) e ${r.get("company2")} (${w2} vitórias) vencem alternadamente no ${r.get("orgName")}`,
                entities: [r.get("company1"), r.get("company2"), r.get("orgName")],
                details: {
                    company1: r.get("company1"),
                    company2: r.get("company2"),
                    org: r.get("orgName"),
                    winsCompany1: w1,
                    winsCompany2: w2,
                    totalContracts: total,
                },
            };
        });
    } finally {
        await session.close();
    }
}

/* ---------- 10. Servidor-Fornecedor ---------- */

/**
 * Detects: Public servant who WORKS_FOR a government agency
 * AND simultaneously OWNS a company that receives PAYS/PAGOU from
 * any federal agency. Classic conflict of interest.
 */
async function detectServidorFornecedor(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (p:Entity {type: "PESSOA"})-[:WORKS_FOR]->(orgWork:Entity)
            WHERE orgWork.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
            MATCH (p)-[:OWNS|SOCIA|SOCIO]->(company:Entity {type: "EMPRESA"})
            MATCH (orgPay:Entity)-[:PAGOU|PAYS]->(company)
            WHERE orgPay.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
            RETURN p.name AS personName, orgWork.name AS worksAt,
                   company.name AS companyName, orgPay.name AS paidBy,
                   CASE WHEN orgWork.name = orgPay.name THEN true ELSE false END AS sameOrg
            LIMIT 30
        `);

        return result.records.map((r) => ({
            type: "SERVIDOR_FORNECEDOR",
            severity: (r.get("sameOrg") ? "CRITICAL" : "HIGH") as "CRITICAL" | "HIGH",
            description: `${r.get("personName")} trabalha no ${r.get("worksAt")} e é sócio(a) de ${r.get("companyName")}, que recebeu pagamentos do ${r.get("paidBy")}` +
                (r.get("sameOrg") ? " (MESMO ÓRGÃO!)" : ""),
            entities: [r.get("personName"), r.get("worksAt"), r.get("companyName"), r.get("paidBy")],
            details: {
                person: r.get("personName"),
                worksAt: r.get("worksAt"),
                company: r.get("companyName"),
                paidBy: r.get("paidBy"),
                sameOrg: r.get("sameOrg"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 11. Expense Splitting (Fracionamento) ---------- */

/**
 * Detects: Same supplier receives 3+ payments from the same agency,
 * each below R$25.000 (dispensa de licitação threshold), suggesting
 * deliberate expense splitting to avoid competitive bidding.
 */
async function detectExpenseSplitting(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (org:Entity)-[r:PAGOU]->(fav:Entity)
            WHERE org.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
              AND r.valor IS NOT NULL
              AND toFloat(r.valor) > 0 AND toFloat(r.valor) < 25000
            WITH org, fav, collect(r) AS payments, count(r) AS payCount,
                 sum(toFloat(r.valor)) AS totalValue
            WHERE payCount >= 3
            RETURN org.name AS orgName, fav.name AS favName, fav.type AS favType,
                   payCount, totalValue,
                   [p IN payments | toFloat(p.valor)][0..5] AS sampleValues
            ORDER BY totalValue DESC
            LIMIT 30
        `);

        return result.records.map((r) => {
            const count = typeof r.get("payCount")?.toNumber === "function" ? r.get("payCount").toNumber() : r.get("payCount") as number;
            const total = typeof r.get("totalValue")?.toNumber === "function" ? r.get("totalValue").toNumber() : r.get("totalValue") as number;
            return {
                type: "EXPENSE_SPLITTING",
                severity: (count >= 5 || total > 100000 ? "CRITICAL" : "HIGH") as "CRITICAL" | "HIGH",
                description: `Possível fracionamento: ${r.get("orgName")} fez ${count} pagamentos a ${r.get("favName")} < R$25mil cada (total: R$${total.toLocaleString("pt-BR")})`,
                entities: [r.get("orgName"), r.get("favName")],
                details: {
                    org: r.get("orgName"),
                    favorecido: r.get("favName"),
                    paymentCount: count,
                    totalValue: total,
                    sampleValues: r.get("sampleValues"),
                },
            };
        });
    } finally {
        await session.close();
    }
}

/* ---------- 12. Revenue Concentration ---------- */

/**
 * Detects: Company where >80% of government revenue comes from
 * a single agency, suggesting unhealthy dependency or favoritism.
 */
async function detectRevenueConcentration(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (org:Entity)-[r:PAGOU|PAYS]->(company:Entity {type: "EMPRESA"})
            WHERE org.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
              AND r.valor IS NOT NULL
            WITH company,
                 org.name AS orgName,
                 sum(toFloat(r.valor)) AS orgTotal
            WITH company,
                 collect({org: orgName, total: orgTotal}) AS orgs,
                 sum(orgTotal) AS grandTotal
            WHERE grandTotal > 0 AND size(orgs) >= 2
            WITH company, orgs, grandTotal,
                 head([o IN orgs | o] ) AS topOrg
            ORDER BY grandTotal DESC
            WITH company, orgs, grandTotal,
                 reduce(best = {org: '', total: 0.0},
                        o IN orgs |
                        CASE WHEN o.total > best.total THEN o ELSE best END) AS topOrg
            WHERE topOrg.total / grandTotal > 0.8
            RETURN company.name AS companyName,
                   topOrg.org AS dominantOrg,
                   topOrg.total AS orgRevenue,
                   grandTotal,
                   round(1000.0 * topOrg.total / grandTotal) / 10.0 AS pctConcentration
            ORDER BY grandTotal DESC
            LIMIT 30
        `);

        return result.records.map((r) => {
            const pct = typeof r.get("pctConcentration")?.toNumber === "function" ? r.get("pctConcentration").toNumber() : r.get("pctConcentration") as number;
            const total = typeof r.get("grandTotal")?.toNumber === "function" ? r.get("grandTotal").toNumber() : r.get("grandTotal") as number;
            return {
                type: "REVENUE_CONCENTRATION",
                severity: (pct >= 95 ? "CRITICAL" : "HIGH") as "CRITICAL" | "HIGH",
                description: `${r.get("companyName")} recebe ${pct}% da receita pública do ${r.get("dominantOrg")} (R$${total.toLocaleString("pt-BR")} total)`,
                entities: [r.get("companyName"), r.get("dominantOrg")],
                details: {
                    company: r.get("companyName"),
                    dominantOrg: r.get("dominantOrg"),
                    concentration: pct,
                    totalRevenue: total,
                },
            };
        });
    } finally {
        await session.close();
    }
}

/* ---------- 13. Company Owner on Welfare ---------- */

/**
 * Detects: Person who OWNS a company AND receives welfare benefits
 * (Bolsa Família, Auxílio Brasil, BPC, etc.)
 * This is a strong fraud signal — company owners should not qualify.
 */
async function detectCompanyOwnerOnWelfare(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (p:Entity {type: "PESSOA"})-[:RECEBEU_AUXILIO]->(b:Entity {type: "BENEFICIO"})
            MATCH (p)-[:OWNS|SOCIA|SOCIO]->(c:Entity {type: "EMPRESA"})
            RETURN p.name AS personName, b.name AS beneficio,
                   collect(DISTINCT c.name) AS companies,
                   count(DISTINCT c) AS companyCount
            ORDER BY companyCount DESC
            LIMIT 30
        `);

        return result.records.map((r) => {
            const count = typeof r.get("companyCount")?.toNumber === "function" ? r.get("companyCount").toNumber() : r.get("companyCount") as number;
            return {
                type: "COMPANY_OWNER_ON_WELFARE",
                severity: "CRITICAL" as const,
                description: `${r.get("personName")} recebe ${r.get("beneficio")} mas é sócio(a) de ${count} empresa(s): ${(r.get("companies") as string[]).slice(0, 3).join(", ")}`,
                entities: [r.get("personName"), r.get("beneficio"), ...(r.get("companies") as string[]).slice(0, 3)],
                details: {
                    person: r.get("personName"),
                    benefit: r.get("beneficio"),
                    companies: r.get("companies"),
                    companyCount: count,
                },
            };
        });
    } finally {
        await session.close();
    }
}

/* ---------- 14. Public Servant on Welfare ---------- */

/**
 * Detects: Public servants (WORKS_FOR an ORGAO_PUBLICO) who also
 * receive welfare benefits. Double-dipping indicates fraud since
 * formal employment disqualifies beneficiaries.
 */
async function detectPublicServantOnWelfare(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (p:Entity {type: "PESSOA"})-[:RECEBEU_AUXILIO]->(b:Entity {type: "BENEFICIO"})
            MATCH (p)-[:WORKS_FOR]->(org:Entity)
            WHERE org.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
            RETURN p.name AS personName, b.name AS beneficio,
                   org.name AS orgName, p.cargo AS cargo
            LIMIT 30
        `);

        return result.records.map((r) => ({
            type: "PUBLIC_SERVANT_ON_WELFARE",
            severity: "CRITICAL" as const,
            description: `${r.get("personName")} é servidor(a) do ${r.get("orgName")}${r.get("cargo") ? ` (${r.get("cargo")})` : ""} e recebe ${r.get("beneficio")}`,
            entities: [r.get("personName"), r.get("orgName"), r.get("beneficio")],
            details: {
                person: r.get("personName"),
                org: r.get("orgName"),
                cargo: r.get("cargo") || "N/A",
                benefit: r.get("beneficio"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 15. Newborn Companies (Empresas Recém-Nascidas) ---------- */

/**
 * Companies that won large contracts within 6 months of being founded.
 * Strong indicator of shell companies created for specific contracts.
 */
async function detectNewbornCompanies(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (e:Entity {type: "EMPRESA"})<-[:CONTRATOU|VENCEU]-(org:Entity)
            WHERE e.data_abertura IS NOT NULL
            WITH e, org,
                 duration.between(date(e.data_abertura), date()).months AS ageMonths
            WHERE ageMonths < 6 AND ageMonths >= 0
            OPTIONAL MATCH (e)<-[p:PAGOU|PAYS]-()
            WITH e, org, ageMonths,
                 sum(CASE WHEN p.valor IS NOT NULL THEN p.valor ELSE 0 END) AS totalPago
            WHERE totalPago > 50000
            RETURN e.name AS company, e.cnpj AS cnpj, e.data_abertura AS dataAbertura,
                   ageMonths, org.name AS orgName, totalPago
            ORDER BY totalPago DESC LIMIT 20
        `);

        return result.records.map((r) => ({
            type: "NEWBORN_COMPANY_CONTRACT",
            severity: "CRITICAL" as const,
            description: `${r.get("company")} (${r.get("ageMonths")} meses de existência) recebeu R$ ${Number(r.get("totalPago")).toLocaleString("pt-BR")} de ${r.get("orgName")}`,
            entities: [r.get("company"), r.get("orgName")],
            details: {
                company: r.get("company"),
                cnpj: r.get("cnpj"),
                dataAbertura: r.get("dataAbertura"),
                ageMonths: r.get("ageMonths"),
                org: r.get("orgName"),
                totalPago: r.get("totalPago"),
            },
        }));
    } catch {
        return []; // date parsing may fail if data_abertura format varies
    } finally {
        await session.close();
    }
}

/* ---------- 16. Shareholder Sanctions (Sócios com Sanções) ---------- */

/**
 * Companies not sanctioned themselves, but whose shareholders have
 * active sanctions — either personal or through other companies.
 */
async function detectShareholderSanctions(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (e:Entity {type: "EMPRESA"})
            WHERE NOT EXISTS { MATCH (e)-[:SANCTIONED|SANCIONADA]-() }
            MATCH (p:Entity {type: "PESSOA"})-[:OWNS|SOCIA|SOCIO]->(e)
            MATCH (p)-[:SANCTIONED|SANCIONADA|OWNS|SOCIA|SOCIO*1..2]-(s:Entity)
            WHERE s.sancionado = true OR s.ceis = true OR s.cnep = true
               OR EXISTS { MATCH (s)-[:SANCTIONED|SANCIONADA]-() }
            RETURN e.name AS company, p.name AS socio,
                   collect(DISTINCT s.name) AS sanctionedEntities,
                   count(DISTINCT s) AS sanctionCount
            ORDER BY sanctionCount DESC LIMIT 20
        `);

        return result.records.map((r) => ({
            type: "SHAREHOLDER_SANCTIONS",
            severity: "HIGH" as const,
            description: `${r.get("company")} tem sócio ${r.get("socio")} com ligações a ${r.get("sanctionCount")} entidades sancionadas`,
            entities: [r.get("company"), r.get("socio"), ...(r.get("sanctionedEntities") as string[]).slice(0, 3)],
            details: {
                company: r.get("company"),
                shareholder: r.get("socio"),
                sanctionedEntities: r.get("sanctionedEntities"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 17. Revolving Door (Porta Giratória) ---------- */

/**
 * Detects ex-public servants who now own companies that have
 * contracts with the agencies where they previously worked.
 */
async function detectRevolvingDoor(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (p:Entity {type: "PESSOA"})-[w:WORKS_FOR]->(org:Entity)
            WHERE org.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
            MATCH (p)-[:OWNS|SOCIA|SOCIO]->(e:Entity {type: "EMPRESA"})
            MATCH (org)-[:CONTRATOU|PAGOU|PAYS]->(e)
            OPTIONAL MATCH (p)-[pay:PAYS|PAGOU]-(org)
            WITH p, org, e, w,
                 CASE WHEN w.data_saida IS NOT NULL THEN true ELSE false END AS isExServant
            RETURN p.name AS person, p.cargo AS cargo,
                   org.name AS orgName, e.name AS company,
                   isExServant
            LIMIT 20
        `);

        return result.records.map((r) => ({
            type: "REVOLVING_DOOR",
            severity: (r.get("isExServant") ? "CRITICAL" : "HIGH") as "CRITICAL" | "HIGH",
            description: `${r.get("person")}${r.get("cargo") ? ` (${r.get("cargo")})` : ""} ${r.get("isExServant") ? "ex-servidor" : "servidor"} do ${r.get("orgName")} é sócio de ${r.get("company")} que tem contrato com o mesmo órgão`,
            entities: [r.get("person"), r.get("orgName"), r.get("company")],
            details: {
                person: r.get("person"),
                cargo: r.get("cargo"),
                org: r.get("orgName"),
                company: r.get("company"),
                isExServant: r.get("isExServant"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 18. Cross-Nepotism (Nepotismo Cruzado) ---------- */

/**
 * People with the same surname in leadership roles at different
 * agencies where both agencies have cross-contracts.
 */
async function detectCrossNepotism(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (p1:Entity {type: "PESSOA"})-[:WORKS_FOR]->(org1:Entity)
            MATCH (p2:Entity {type: "PESSOA"})-[:WORKS_FOR]->(org2:Entity)
            WHERE org1 <> org2
              AND p1 <> p2
              AND org1.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
              AND org2.type IN ["ORGAO_PUBLICO", "GovernmentEntity"]
              AND split(p1.name, " ")[-1] = split(p2.name, " ")[-1]
              AND size(split(p1.name, " ")[-1]) > 3
            MATCH (org1)-[:CONTRATOU|PAGOU|PAYS]->(e:Entity)<-[:CONTRATOU|PAGOU|PAYS]-(org2)
            RETURN p1.name AS person1, org1.name AS org1Name,
                   p2.name AS person2, org2.name AS org2Name,
                   split(p1.name, " ")[-1] AS sobrenome,
                   collect(DISTINCT e.name)[0..3] AS sharedCompanies
            LIMIT 15
        `);

        return result.records.map((r) => ({
            type: "CROSS_NEPOTISM",
            severity: "HIGH" as const,
            description: `${r.get("person1")} (${r.get("org1Name")}) e ${r.get("person2")} (${r.get("org2Name")}) — sobrenome "${r.get("sobrenome")}" — órgãos contratam mesmas empresas`,
            entities: [r.get("person1"), r.get("person2"), r.get("org1Name"), r.get("org2Name")],
            details: {
                person1: r.get("person1"), org1: r.get("org1Name"),
                person2: r.get("person2"), org2: r.get("org2Name"),
                surname: r.get("sobrenome"),
                sharedCompanies: r.get("sharedCompanies"),
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 19. Donor Contractors (Doadores Contratados) ---------- */

/**
 * Companies (or their shareholders) that donated to a politician's campaign
 * and later won contracts from agencies influenced by that politician.
 */
async function detectDonorContractors(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (donor:Entity)-[:DOOU|DONATED]->(pol:Entity)
            WHERE pol.type IN ["CANDIDATO", "POLITICO", "PESSOA"]
            MATCH (donor)-[:CONTRATOU|VENCEU|RECEBEU_CONTRATO]-(org:Entity)
            WHERE org.type IN ["ORGAO_PUBLICO", "GovernmentEntity", "MUNICIPIO"]
            RETURN donor.name AS donorName, donor.type AS donorType,
                   pol.name AS politician,
                   org.name AS orgName,
                   count(*) AS contractCount
            ORDER BY contractCount DESC LIMIT 20
        `);

        return result.records.map((r) => {
            const cnt = typeof r.get("contractCount")?.toNumber === "function"
                ? r.get("contractCount").toNumber() : r.get("contractCount") as number;
            return {
                type: "DONOR_CONTRACTOR",
                severity: "CRITICAL" as const,
                description: `${r.get("donorName")} doou para ${r.get("politician")} e obteve ${cnt} contratos de ${r.get("orgName")}`,
                entities: [r.get("donorName"), r.get("politician"), r.get("orgName")],
                details: {
                    donor: r.get("donorName"),
                    donorType: r.get("donorType"),
                    politician: r.get("politician"),
                    org: r.get("orgName"),
                    contractCount: cnt,
                },
            };
        });
    } finally {
        await session.close();
    }
}

/* ---------- 20. Amendment Triangulation (Triangulação de Emendas) ---------- */

/**
 * Detects cycle: Politician → sends Amendment → to City → that contracts
 * Company → that donated to the same Politician.
 */
async function detectAmendmentTriangulation(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (pol:Entity)-[:EMENDOU|DESTINOU]->(city:Entity)
            WHERE city.type IN ["MUNICIPIO", "CIDADE"]
            MATCH (city)-[:CONTRATOU|PAGOU]->(emp:Entity {type: "EMPRESA"})
            MATCH (emp)-[:DOOU|DONATED]->(pol)
            RETURN pol.name AS politician, city.name AS city,
                   emp.name AS company
            LIMIT 15
        `);

        return result.records.map((r) => ({
            type: "AMENDMENT_TRIANGULATION",
            severity: "CRITICAL" as const,
            description: `TRIANGULAÇÃO: ${r.get("politician")} → emenda → ${r.get("city")} → contrato → ${r.get("company")} → doação → ${r.get("politician")}`,
            entities: [r.get("politician"), r.get("city"), r.get("company")],
            details: {
                politician: r.get("politician"),
                city: r.get("city"),
                company: r.get("company"),
                cycle: "politician→city→company→politician",
            },
        }));
    } finally {
        await session.close();
    }
}

/* ---------- 21. Suspicious Address Clusters (Relação Domiciliar) ---------- */

/**
 * Addresses where many unrelated welfare beneficiaries are registered.
 * Indicates potential phantom addresses or "laranja" operations.
 */
async function detectSuspiciousAddressClusters(): Promise<SuspiciousPattern[]> {
    const session = getSession();
    try {
        const result = await session.run(`
            MATCH (p:Entity {type: "PESSOA"})-[:RESIDE_EM]->(loc:Entity)
            WHERE loc.type IN ["MUNICIPIO", "ENDERECO", "CIDADE"]
            MATCH (p)-[:RECEBEU_AUXILIO]->(b:Entity {type: "BENEFICIO"})
            WITH loc, collect(DISTINCT p.name) AS beneficiaries,
                 count(DISTINCT p) AS numPeople,
                 count(DISTINCT b) AS numPrograms
            WHERE numPeople > 20
            RETURN loc.name AS location, numPeople, numPrograms,
                   beneficiaries[0..5] AS sampleNames
            ORDER BY numPeople DESC LIMIT 15
        `);

        return result.records.map((r) => {
            const num = typeof r.get("numPeople")?.toNumber === "function"
                ? r.get("numPeople").toNumber() : r.get("numPeople") as number;
            return {
                type: "SUSPICIOUS_ADDRESS_CLUSTER",
                severity: (num > 50 ? "CRITICAL" : "HIGH") as "CRITICAL" | "HIGH",
                description: `${r.get("location")}: ${num} beneficiários de auxílio no mesmo local — possível endereço fantasma`,
                entities: [r.get("location"), ...(r.get("sampleNames") as string[]).slice(0, 3)],
                details: {
                    location: r.get("location"),
                    totalBeneficiaries: num,
                    programs: r.get("numPrograms"),
                    sampleNames: r.get("sampleNames"),
                },
            };
        });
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
