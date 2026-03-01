/**
 * Benefícios ao Cidadão Importer.
 *
 * Source: Portal da Transparência — download-de-dados/beneficios-cidadao
 *   https://portaldatransparencia.gov.br/download-de-dados/beneficios-cidadao
 *
 * Processes:
 *   - Bolsa Família
 *   - Auxílio Brasil / Auxílio Emergencial
 *   - BPC (Benefício de Prestação Continuada)
 *   - Seguro Defeso
 *
 * Graph model:
 *   (:Entity {type:"PESSOA"})      — beneficiary
 *   (:Entity {type:"BENEFICIO"})   — benefit program
 *   (:Entity {type:"MUNICIPIO"})   — municipality
 *   (:RECEBEU_AUXILIO)             — person received benefit
 *
 * CSV encoding: Windows-1252 (Latin-1), separator: ';' or '\t'
 *
 * Typical columns:
 *   MÊS_REFERÊNCIA, MÊS_COMPETÊNCIA, UF, CÓDIGO_MUNICÍPIO, NOME_MUNICÍPIO,
 *   CPF_FAVORECIDO / NIS_FAVORECIDO, NOME_FAVORECIDO,
 *   VALOR_PARCELA, NOME_PROGRAMA / TIPO_BENEFÍCIO
 */

import { createReadStream, mkdirSync, readdirSync } from "fs";
import { join } from "path";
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
import { cleanPortalString, parseBRL } from "../normalization/normalizeString";

const DATA_DIR = join(process.cwd(), "data", "beneficios");
const BATCH_SIZE = 1000;

type RelBatch = Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }>;

/* ================================================================
   MAIN ENTRY POINT
   ================================================================ */

export function importBeneficios(options?: {
    dataDir?: string;
}): JobProgress {
    const job = createJob("Benefícios ao Cidadão (Bolsa Família / Auxílio Brasil)");
    const dataDir = options?.dataDir || DATA_DIR;

    doImport(job, dataDir).catch((err) => {
        const msg = (err as Error).message;
        addJobError(job.id, msg);
        failJob(job.id, msg);
        console.error("[Benefícios] Import failed:", msg);
    });

    return job;
}

async function doImport(job: JobProgress, dataDir: string) {
    await ensureIndexes();
    mkdirSync(dataDir, { recursive: true });

    updateJob(job.id, { status: "processing", message: "Procurando arquivos CSV/ZIP de benefícios..." });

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
    });

    // Process ZIPs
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
        `Benefícios: ${job.entitiesCreated} entidades, ${job.relationshipsCreated} relações, ${job.processedRecords} registros`
    );
    console.log("[Benefícios] Import complete ✓");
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
   CSV STREAM PROCESSING
   ================================================================ */

async function processCSVStream(
    job: JobProgress,
    stream: NodeJS.ReadableStream,
    fileName: string
): Promise<void> {
    const entityBatch: BatchEntity[] = [];
    const relBatch: RelBatch = [];

    // Detect separator: try semicolon first (most common in Portal)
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
                processBeneficioRecord(record, entityBatch, relBatch);
                job.processedRecords++;

                // Flush entities
                if (entityBatch.length >= BATCH_SIZE) {
                    const batch = entityBatch.splice(0, BATCH_SIZE);
                    batchCreateEntities(batch)
                        .then((n) => { job.entitiesCreated += n; })
                        .catch((err) => addJobError(job.id, (err as Error).message));
                }

                // Flush relationships
                if (relBatch.length >= BATCH_SIZE) {
                    const batch = relBatch.splice(0, BATCH_SIZE);
                    batchCreateMixedRelationships(batch)
                        .then((n) => { job.relationshipsCreated += n; })
                        .catch((err) => addJobError(job.id, (err as Error).message));
                }

                // Progress log every 10k
                if (job.processedRecords % 10_000 === 0) {
                    updateJob(job.id, {
                        message: `${fileName}: ${job.processedRecords.toLocaleString()} registros`,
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

    // Flush remaining
    if (entityBatch.length > 0) {
        try { job.entitiesCreated += await batchCreateEntities(entityBatch); }
        catch (err) { addJobError(job.id, (err as Error).message); }
    }
    if (relBatch.length > 0) {
        try { job.relationshipsCreated += await batchCreateMixedRelationships(relBatch); }
        catch (err) { addJobError(job.id, (err as Error).message); }
    }
}

/* ================================================================
   RECORD PROCESSOR
   ================================================================ */

/**
 * Portal da Transparência — Benefícios ao Cidadão
 *
 * Common column names (vary by year/program):
 *   MÊS REFERÊNCIA / MES_REFERENCIA
 *   UF
 *   CÓDIGO MUNICÍPIO / CODIGO_MUNICIPIO_SIAFI
 *   NOME MUNICÍPIO / NOME_MUNICIPIO
 *   CPF FAVORECIDO / CPF_FAVORECIDO
 *   NIS FAVORECIDO / NIS_FAVORECIDO
 *   NOME FAVORECIDO / NOME_FAVORECIDO
 *   VALOR PARCELA / VALOR_PARCELA
 *   NOME PROGRAMA / TIPO_BENEFÍCIO
 */
function processBeneficioRecord(
    record: Record<string, string>,
    entities: BatchEntity[],
    relationships: RelBatch
): void {
    // Extract fields — handle column name variations
    const nome = cleanPortalString(
        record["NOME FAVORECIDO"] || record["NOME_FAVORECIDO"] || record["NOME"] || ""
    );
    const cpf = record["CPF FAVORECIDO"] || record["CPF_FAVORECIDO"] || record["CPF"] || "";
    const nis = record["NIS FAVORECIDO"] || record["NIS_FAVORECIDO"] || record["NIS"] || "";
    const valorStr = record["VALOR PARCELA"] || record["VALOR_PARCELA"] || record["VALOR"] || "0";
    const programa = cleanPortalString(
        record["NOME PROGRAMA"] || record["NOME_PROGRAMA"] ||
        record["TIPO BENEFÍCIO"] || record["TIPO_BENEFICIO"] ||
        record["PROGRAMA"] || "BENEFICIO"
    );
    const municipio = cleanPortalString(
        record["NOME MUNICÍPIO"] || record["NOME_MUNICIPIO"] || record["MUNICIPIO"] || ""
    );
    const uf = (record["UF"] || record["SIGLA_UF"] || "").trim();
    const mesRef = record["MÊS REFERÊNCIA"] || record["MES_REFERENCIA"] ||
        record["MÊS COMPETÊNCIA"] || record["MES_COMPETENCIA"] || "";

    if (!nome) return;

    const normalizedName = normalizeName(nome);
    const normalizedCpf = normalizeCpf(cpf);
    const valor = parseBRL(valorStr);

    // Person entity (beneficiary)
    entities.push({
        name: normalizedName,
        type: "PESSOA",
        cpf: normalizedCpf || undefined,
        properties: {
            nis: nis || undefined,
            source: "beneficios_cidadao",
        },
    });

    // Benefit program entity
    const programaName = programa.toUpperCase().replace(/\s+/g, " ").trim() || "BENEFICIO";
    entities.push({
        name: programaName,
        type: "BENEFICIO",
        properties: {
            source: "beneficios_cidadao",
        },
    });

    // RECEBEU_AUXILIO relationship: person → benefit
    relationships.push({
        fromName: normalizedName,
        toName: programaName,
        type: "RECEBEU_AUXILIO",
        properties: {
            valor,
            mes_referencia: mesRef,
            municipio: municipio || undefined,
            uf: uf || undefined,
        },
    });

    // Municipality entity + lives-in relationship (if available)
    if (municipio) {
        const munFullName = uf ? `${municipio} - ${uf}` : municipio;
        entities.push({
            name: munFullName,
            type: "MUNICIPIO",
            properties: {
                uf: uf || undefined,
                source: "beneficios_cidadao",
            },
        });

        relationships.push({
            fromName: normalizedName,
            toName: munFullName,
            type: "RESIDE_EM",
            properties: {},
        });
    }
}
