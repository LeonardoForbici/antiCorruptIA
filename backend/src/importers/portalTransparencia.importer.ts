/**
 * Portal da Transparência — Mega Importer.
 *
 * Unified importer for federal open data CSVs:
 *   - Despesas (expenses/payments)
 *   - Contratos (contracts)
 *   - Licitações (bidding processes)
 *
 * Auto-detects the dataset type from CSV column headers.
 * Processes via streaming (iconv → csv-parse → batch MERGE) to handle
 * multi-million-line files without memory issues.
 *
 * Source: https://portaldatransparencia.gov.br/download-de-dados
 * Encoding: Windows-1252 (Latin-1), separator: ';'
 */

import { createReadStream, existsSync, mkdirSync, readdirSync, statSync } from "fs";
import { join, extname } from "path";
import { Writable } from "stream";
import { pipeline } from "stream/promises";
import * as unzipper from "unzipper";
import * as iconv from "iconv-lite";
import { parse } from "csv-parse";

import {
    createJob, updateJob, completeJob, failJob,
    addJobError, type JobProgress
} from "../job.queue";
import {
    batchCreateEntities, batchCreateMixedRelationships,
    ensureIndexes, type BatchEntity
} from "../graph.builder";
import { normalizeName, normalizeCpf } from "../normalization/normalizePerson";
import { normalizeCnpj } from "../normalization/normalizeCompany";
import { cleanPortalString, normalizeOrgaoName, parseBRL } from "../normalization/normalizeString";

const DATA_DIR = join(process.cwd(), "data", "portal-transparencia");
const BATCH_SIZE = 1000;

type RelBatch = Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }>;

/* ================================================================
   DATASET TYPE DETECTION
   ================================================================ */

type DatasetType = "despesas" | "contratos" | "licitacoes" | "unknown";

/** Detect which dataset a CSV belongs to by inspecting column headers. */
function detectDatasetType(columns: string[]): DatasetType {
    const joined = columns.join("|").toUpperCase();

    if (joined.includes("VALOR_PAGO") || joined.includes("VALOR PAGO") || joined.includes("VALOR_LIQUIDADO")) {
        return "despesas";
    }
    if (joined.includes("VALOR_CONTRATO") || joined.includes("NUMERO_CONTRATO") || joined.includes("NÚMERO CONTRATO")) {
        return "contratos";
    }
    if (joined.includes("MODALIDADE") && (joined.includes("LICITACAO") || joined.includes("LICITAÇÃO") || joined.includes("OBJETO"))) {
        return "licitacoes";
    }
    return "unknown";
}

/* ================================================================
   MAIN ENTRY POINT
   ================================================================ */

export function importPortalTransparencia(options?: {
    dataDir?: string;
}): JobProgress {
    const job = createJob("Portal da Transparência (Despesas/Contratos/Licitações)");
    const dataDir = options?.dataDir || DATA_DIR;

    doImport(job, dataDir).catch((err) => {
        const msg = (err as Error).message;
        addJobError(job.id, msg);
        failJob(job.id, msg);
        console.error("[PortalTransparência] Import failed:", msg);
    });

    return job;
}

async function doImport(job: JobProgress, dataDir: string) {
    await ensureIndexes();
    mkdirSync(dataDir, { recursive: true });

    updateJob(job.id, { status: "processing", message: "Procurando arquivos CSV/ZIP locais..." });

    const files = readdirSync(dataDir);
    const csvFiles = files.filter((f) => f.endsWith(".csv"));
    const zipFiles = files.filter((f) => f.endsWith(".zip"));

    if (csvFiles.length === 0 && zipFiles.length === 0) {
        failJob(job.id, "Nenhum arquivo CSV ou ZIP encontrado em " + dataDir);
        return;
    }

    updateJob(job.id, {
        status: "processing",
        message: `Encontrados ${csvFiles.length} CSV + ${zipFiles.length} ZIP`,
        totalRecords: 0,
    });

    // Process ZIPs first
    for (const zipFile of zipFiles) {
        const zipPath = join(dataDir, zipFile);
        updateJob(job.id, { currentFile: zipFile, message: `Extraindo ${zipFile}...` });
        try {
            await processZipFile(job, zipPath);
        } catch (err) {
            addJobError(job.id, `ZIP ${zipFile}: ${(err as Error).message}`);
        }
    }

    // Then loose CSVs
    for (const csvFile of csvFiles) {
        const csvPath = join(dataDir, csvFile);
        updateJob(job.id, { currentFile: csvFile, message: `Processando ${csvFile}...` });
        try {
            const stream = createReadStream(csvPath);
            await processCSVStream(job, stream, csvFile);
        } catch (err) {
            addJobError(job.id, `CSV ${csvFile}: ${(err as Error).message}`);
        }
    }

    completeJob(
        job.id,
        `Portal da Transparência: ${job.entitiesCreated} entidades, ${job.relationshipsCreated} relações, ${job.processedRecords} registros`
    );
    console.log("[PortalTransparência] Import complete ✓");
}

/* ================================================================
   ZIP PROCESSING
   ================================================================ */

async function processZipFile(job: JobProgress, zipPath: string): Promise<void> {
    const zip = createReadStream(zipPath).pipe(unzipper.Parse({ forceStream: true }));
    for await (const entry of zip) {
        const typedEntry = entry as unzipper.Entry;
        if (typedEntry.type === "File" && typedEntry.path.endsWith(".csv")) {
            updateJob(job.id, { currentFile: typedEntry.path });
            await processCSVStream(job, typedEntry, typedEntry.path);
        } else {
            typedEntry.autodrain();
        }
    }
}

/* ================================================================
   CSV STREAM PROCESSING (chunked)
   ================================================================ */

async function processCSVStream(
    job: JobProgress,
    stream: NodeJS.ReadableStream,
    fileName: string
): Promise<void> {
    const entityBatch: BatchEntity[] = [];
    const relBatch: RelBatch = [];
    let datasetType: DatasetType | null = null;
    let headerLogged = false;

    const decoder = iconv.decodeStream("latin1");
    const parser = parse({
        delimiter: ";",
        quote: '"',
        columns: true,
        skip_empty_lines: true,
        relax_column_count: true,
        trim: true,
    });

    const processor = new Writable({
        objectMode: true,
        write(record: Record<string, string>, _encoding, callback) {
            try {
                // Auto-detect dataset type from first row's columns
                if (!headerLogged) {
                    const columns = Object.keys(record);
                    datasetType = detectDatasetType(columns);
                    console.log(`[PortalTransparência] ${fileName} → detected as: ${datasetType} (${columns.length} cols)`);
                    headerLogged = true;
                }

                switch (datasetType) {
                    case "despesas":
                        processDespesaRecord(record, entityBatch, relBatch);
                        break;
                    case "contratos":
                        processContratoRecord(record, entityBatch, relBatch);
                        break;
                    case "licitacoes":
                        processLicitacaoRecord(record, entityBatch, relBatch);
                        break;
                    default:
                        // Skip unknown
                        break;
                }

                job.processedRecords++;

                // Flush entity batch
                if (entityBatch.length >= BATCH_SIZE) {
                    const batch = entityBatch.splice(0, BATCH_SIZE);
                    batchCreateEntities(batch)
                        .then((n) => { job.entitiesCreated += n; })
                        .catch((err) => addJobError(job.id, (err as Error).message));
                }

                // Flush relationship batch
                if (relBatch.length >= BATCH_SIZE) {
                    const batch = relBatch.splice(0, BATCH_SIZE);
                    batchCreateMixedRelationships(batch)
                        .then((n) => { job.relationshipsCreated += n; })
                        .catch((err) => addJobError(job.id, (err as Error).message));
                }

                // Progress log every 10k records
                if (job.processedRecords % 10_000 === 0) {
                    updateJob(job.id, {
                        message: `${fileName}: ${job.processedRecords.toLocaleString()} registros processados`,
                    });
                }

                callback();
            } catch (err) {
                addJobError(job.id, (err as Error).message);
                callback();
            }
        },
    });

    await pipeline(stream, decoder, parser, processor);

    // Flush remaining entities
    if (entityBatch.length > 0) {
        try {
            job.entitiesCreated += await batchCreateEntities(entityBatch);
        } catch (err) {
            addJobError(job.id, (err as Error).message);
        }
    }

    // Flush remaining relationships
    if (relBatch.length > 0) {
        try {
            job.relationshipsCreated += await batchCreateMixedRelationships(relBatch);
        } catch (err) {
            addJobError(job.id, (err as Error).message);
        }
    }
}

/* ================================================================
   RECORD PROCESSORS — One per dataset type
   ================================================================ */

/**
 * DESPESAS (Expenses/Payments)
 *
 * Key columns (typical):
 *   CODIGO_ORGAO_SUPERIOR, NOME_ORGAO_SUPERIOR,
 *   CODIGO_ORGAO, NOME_ORGAO,
 *   CODIGO_FAVORECIDO / CPF_CNPJ_FAVORECIDO, NOME_FAVORECIDO,
 *   VALOR_PAGO, VALOR_LIQUIDADO
 */
function processDespesaRecord(
    record: Record<string, string>,
    entities: BatchEntity[],
    relationships: RelBatch
): void {
    const orgao = cleanPortalString(
        record["NOME_ORGAO"] || record["NOME ÓRGÃO"] || record["NOME_ORGAO_SUPERIOR"] || ""
    );
    const favorecido = cleanPortalString(
        record["NOME_FAVORECIDO"] || record["NOME FAVORECIDO"] || ""
    );
    const cpfCnpj = cleanPortalString(
        record["CPF_CNPJ_FAVORECIDO"] || record["CODIGO_FAVORECIDO"] || record["CPF/CNPJ FAVORECIDO"] || ""
    );
    const valorPago = parseBRL(record["VALOR_PAGO"] || record["VALOR PAGO"] || record["VALOR_LIQUIDADO"] || "0");

    if (!orgao || !favorecido) return;

    // Determine if favorecido is PESSOA or EMPRESA based on CPF/CNPJ length
    const docDigits = cpfCnpj.replace(/\D/g, "");
    const isCnpj = docDigits.length >= 14;
    const isCpf = docDigits.length === 11;
    const tipo = isCnpj ? "EMPRESA" : "PESSOA";

    // Orgão entity
    entities.push({
        name: orgao,
        type: "ORGAO_PUBLICO",
        properties: { source: "portal_transparencia_despesas" },
    });

    // Favorecido entity
    entities.push({
        name: favorecido,
        type: tipo,
        cpf: isCpf ? normalizeCpf(docDigits) : undefined,
        cnpj: isCnpj ? normalizeCnpj(docDigits) : undefined,
        properties: { source: "portal_transparencia_despesas" },
    });

    // PAGOU relationship
    if (valorPago > 0) {
        relationships.push({
            fromName: orgao,
            toName: favorecido,
            type: "PAGOU",
            properties: {
                valor: valorPago,
                objeto: cleanPortalString(record["DESCRICAO"] || record["ELEMENTO_DESPESA"] || ""),
                data: record["DATA_PAGAMENTO"] || record["DATA PAGAMENTO"] || "",
            },
        });
    }
}

/**
 * CONTRATOS
 *
 * Key columns (typical):
 *   ORGAO_ENTIDADE / ORGAO, CNPJ_CONTRATADA, RAZAO_SOCIAL_CONTRATADA,
 *   NUMERO_CONTRATO, VALOR_CONTRATO, VIGENCIA_INICIO, VIGENCIA_FIM, OBJETO
 */
function processContratoRecord(
    record: Record<string, string>,
    entities: BatchEntity[],
    relationships: RelBatch
): void {
    const orgao = cleanPortalString(
        record["ORGAO_ENTIDADE"] || record["ORGAO"] || record["NOME_ORGAO"] || record["ÓRGÃO"] || ""
    );
    const empresa = cleanPortalString(
        record["RAZAO_SOCIAL_CONTRATADA"] || record["NOME_CONTRATADA"] || record["RAZÃO SOCIAL CONTRATADA"] || ""
    );
    const cnpj = record["CNPJ_CONTRATADA"] || record["CNPJ CONTRATADA"] || "";
    const numero = cleanPortalString(record["NUMERO_CONTRATO"] || record["NÚMERO CONTRATO"] || "");
    const valor = parseBRL(record["VALOR_CONTRATO"] || record["VALOR CONTRATO"] || "0");
    const objeto = cleanPortalString(record["OBJETO"] || record["OBJETO_CONTRATO"] || "");

    if (!orgao || !empresa) return;

    // Orgão
    entities.push({
        name: orgao,
        type: "ORGAO_PUBLICO",
        properties: { source: "portal_transparencia_contratos" },
    });

    // Empresa
    entities.push({
        name: empresa,
        type: "EMPRESA",
        cnpj: cnpj ? normalizeCnpj(cnpj) : undefined,
        properties: { source: "portal_transparencia_contratos" },
    });

    // Contrato node
    const contratoName = numero ? `Contrato ${numero}` : `Contrato ${orgao} - ${empresa}`;
    entities.push({
        name: contratoName,
        type: "CONTRATO",
        properties: {
            valor,
            objeto,
            vigencia_inicio: record["VIGENCIA_INICIO"] || record["VIGÊNCIA INÍCIO"] || "",
            vigencia_fim: record["VIGENCIA_FIM"] || record["VIGÊNCIA FIM"] || "",
            source: "portal_transparencia_contratos",
        },
    });

    // CONTRATOU: orgão → empresa
    relationships.push({
        fromName: orgao,
        toName: empresa,
        type: "CONTRATOU",
        properties: { contrato: contratoName, valor, objeto },
    });

    // REALIZOU: orgão → contrato
    relationships.push({
        fromName: orgao,
        toName: contratoName,
        type: "REALIZOU",
        properties: { valor },
    });

    // RECEBEU_CONTRATO: empresa → contrato
    relationships.push({
        fromName: empresa,
        toName: contratoName,
        type: "RECEBEU_CONTRATO",
        properties: { valor },
    });
}

/**
 * LICITAÇÕES
 *
 * Key columns (typical):
 *   ORGAO, MODALIDADE_LICITACAO, OBJETO, CNPJ_VENCEDOR,
 *   NOME_VENCEDOR, VALOR_LICITACAO
 */
function processLicitacaoRecord(
    record: Record<string, string>,
    entities: BatchEntity[],
    relationships: RelBatch
): void {
    const orgao = cleanPortalString(
        record["ORGAO"] || record["NOME_ORGAO"] || record["ÓRGÃO"] || ""
    );
    const vencedor = cleanPortalString(
        record["NOME_VENCEDOR"] || record["RAZAO_SOCIAL_VENCEDOR"] || record["NOME VENCEDOR"] || ""
    );
    const cnpj = record["CNPJ_VENCEDOR"] || record["CNPJ VENCEDOR"] || "";
    const modalidade = cleanPortalString(record["MODALIDADE_LICITACAO"] || record["MODALIDADE"] || "");
    const objeto = cleanPortalString(record["OBJETO"] || "");
    const valor = parseBRL(record["VALOR_LICITACAO"] || record["VALOR LICITAÇÃO"] || "0");
    const numero = cleanPortalString(record["NUMERO_LICITACAO"] || record["NÚMERO LICITAÇÃO"] || "");

    if (!orgao || !vencedor) return;

    // Orgão
    entities.push({
        name: orgao,
        type: "ORGAO_PUBLICO",
        properties: { source: "portal_transparencia_licitacoes" },
    });

    // Vencedor (empresa)
    entities.push({
        name: vencedor,
        type: "EMPRESA",
        cnpj: cnpj ? normalizeCnpj(cnpj) : undefined,
        properties: { source: "portal_transparencia_licitacoes" },
    });

    // Licitação node
    const licitName = numero ? `Licitação ${numero}` : `Licitação ${orgao} - ${modalidade}`;
    entities.push({
        name: licitName,
        type: "LICITACAO",
        properties: {
            modalidade,
            objeto,
            valor,
            source: "portal_transparencia_licitacoes",
        },
    });

    // REALIZOU: orgão → licitação
    relationships.push({
        fromName: orgao,
        toName: licitName,
        type: "REALIZOU",
        properties: { modalidade, valor },
    });

    // VENCEU: empresa → licitação
    relationships.push({
        fromName: vencedor,
        toName: licitName,
        type: "VENCEU",
        properties: { valor },
    });
}
