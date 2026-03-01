/**
 * Sanções Importer (CEIS / CNEP / CEPIM)
 *
 * Source: Portal da Transparência (Manual Local Upload)
 *
 * Graph model:
 * (:PESSOA | :EMPRESA) -[:SOFREU]-> (:SANCAO)
 */

import { createReadStream, existsSync, mkdirSync } from "fs";
import { join } from "path";
import { Writable } from "stream";
import { pipeline } from "stream/promises";
import * as unzipper from "unzipper";
import * as iconv from "iconv-lite";
import { parse } from "csv-parse";

import { createJob, updateJob, completeJob, failJob, addJobError, type JobProgress } from "../job.queue";
import { batchCreateEntities, batchCreateMixedRelationships, ensureIndexes, type BatchEntity } from "../graph.builder";
import { normalizeName, normalizeCpf } from "../normalization/normalizePerson";
import { normalizeCnpj } from "../normalization/normalizeCompany";
import { formatBytes } from "./download.util";

const DATA_DIR = join(process.cwd(), "data", "sancoes");
const BATCH_SIZE = 1000;

export function importSancoes(options?: {
    dataDir?: string;
}): JobProgress {
    const job = createJob("Sanções Administrativas");
    const dataDir = options?.dataDir || DATA_DIR;

    // Start background process
    doImport(job, dataDir).catch(err => {
        const msg = (err as Error).message;
        addJobError(job.id, msg);
        failJob(job.id, msg);
        console.error("[Sanções] Import failed:", msg);
    });

    return job;
}

async function doImport(job: JobProgress, dataDir: string) {
    await ensureIndexes();
    mkdirSync(dataDir, { recursive: true });

    updateJob(job.id, { status: "processing", message: "Procurando arquivos CSV/ZIP locais..." });
    await processLocalFiles(job, dataDir);

    completeJob(
        job.id,
        `Importação de Sanções concluída: ${job.entitiesCreated} entidades, ${job.relationshipsCreated} relacionamentos`
    );
    console.log("[Sanções] Import complete ✓");
}

async function processLocalFiles(job: JobProgress, dataDir: string): Promise<void> {
    const { readdirSync, statSync } = await import("fs");
    const files = readdirSync(dataDir).filter((f) => f.endsWith(".zip") || f.endsWith(".csv"));

    if (files.length === 0) {
        throw new Error(`Nenhum arquivo .zip ou .csv encontrado na pasta ${dataDir}`);
    }

    updateJob(job.id, {
        message: `📂 ${files.length} arquivo(s) local(is) encontrado(s)`,
    });

    for (const file of files) {
        const filePath = join(dataDir, file);
        const size = statSync(filePath).size;
        updateJob(job.id, {
            currentFile: file,
            message: `📄 Processando ${file} (${formatBytes(size)})...`,
        });

        if (file.endsWith(".zip")) {
            await processZip(job, filePath);
        } else if (file.endsWith(".csv")) {
            await processCsv(job, createReadStream(filePath));
        }
    }
}

async function processZip(job: JobProgress, zipPath: string): Promise<void> {
    const zip = createReadStream(zipPath).pipe(unzipper.Parse());

    for await (const entry of zip) {
        const typedEntry = entry as unzipper.Entry;
        if (typedEntry.type === "File" && typedEntry.path.endsWith(".csv")) {
            updateJob(job.id, { currentFile: typedEntry.path });
            await processCsv(job, typedEntry);
        } else {
            typedEntry.autodrain();
        }
    }
}

async function processCsv(job: JobProgress, stream: NodeJS.ReadableStream): Promise<void> {
    const entityBatch: BatchEntity[] = [];
    const relBatch: Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }> = [];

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
                processRecord(record, entityBatch, relBatch);
                job.processedRecords++;

                if (entityBatch.length >= BATCH_SIZE) {
                    const batch = entityBatch.splice(0, BATCH_SIZE);
                    batchCreateEntities(batch)
                        .then((n) => { job.entitiesCreated += n; })
                        .catch((err) => addJobError(job.id, (err as Error).message));
                }
                if (relBatch.length >= BATCH_SIZE) {
                    const batch = relBatch.splice(0, BATCH_SIZE);
                    batchCreateMixedRelationships(batch)
                        .then((n) => { job.relationshipsCreated += n; })
                        .catch((err) => addJobError(job.id, (err as Error).message));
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
        try {
            job.entitiesCreated += await batchCreateEntities(entityBatch);
        } catch (err) {
            addJobError(job.id, (err as Error).message);
        }
    }
    if (relBatch.length > 0) {
        try {
            job.relationshipsCreated += await batchCreateMixedRelationships(relBatch);
        } catch (err) {
            addJobError(job.id, (err as Error).message);
        }
    }
}

function processRecord(
    record: Record<string, string>,
    entities: BatchEntity[],
    relationships: Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }>
): void {
    const keyCnpjCpf = record["CPF OU CNPJ DO SANCIONADO"] || record["CPF/CNPJ do Sancionado"] || record["CPF/CNPJ CPF/CNPJ"] || record["CNPJ"] || record["CPF/CNPJ"] || "";
    const nameSancionado = record["NOME DO SANCIONADO"] || record["Nome do Sancionado"] || record["Razão Social"] || record["Nome"] || "";

    const organSancionador = record["ÓRGÃO SANCIONADOR"] || record["Órgão Sancionador"] || "";
    const fundamentoLegal = record["FUNDAMENTAÇÃO LEGAL"] || record["Fundamentação Legal"] || "";
    const tipoSancao = record["TIPO DE SANÇÃO"] || record["Categoria da Sanção"] || record["Tipo"] || "SANCAO_PADRAO";

    const dataInicio = record["DATA INÍCIO SANÇÃO"] || record["Data Início"] || record["Data de Início da Sanção"] || "";
    const dataFim = record["DATA FINAL SANÇÃO"] || record["Data Final"] || record["Data de Fim da Sanção"] || "";

    if (!keyCnpjCpf || !nameSancionado) return;

    const cleanKey = keyCnpjCpf.replace(/\D/g, "");
    const isCompany = cleanKey.length > 11;
    const type = isCompany ? "EMPRESA" : "PESSOA";

    let normalizedName = nameSancionado;
    if (type === "EMPRESA") {
        normalizedName = nameSancionado;
    } else {
        normalizedName = normalizeName(nameSancionado);
    }

    const cpf = type === "PESSOA" ? normalizeCpf(keyCnpjCpf) : undefined;
    const cnpj = type === "EMPRESA" ? normalizeCnpj(keyCnpjCpf) : undefined;

    // 1. Sanctioned Entity Node
    entities.push({
        name: normalizedName,
        type,
        cpf,
        cnpj,
        properties: { source: "portal_transparencia" },
    });

    // 2. Sanction Node
    // Creating a unique ID based on the entity and date to avoid massive node overlaps
    const sancaoName = `${tipoSancao} - ${cleanKey} (${dataInicio})`;
    entities.push({
        name: sancaoName,
        type: "SANCAO",
        properties: {
            tipo: tipoSancao,
            fundamento_legal: fundamentoLegal,
            orgao_sancionador: organSancionador,
            data_inicio: dataInicio,
            data_fim: dataFim,
            source: "portal_transparencia"
        },
    });

    // 3. Entity -> Sanction Rel
    relationships.push({
        fromName: normalizedName,
        toName: sancaoName,
        type: "SOFREU",
        properties: { data_inicio: dataInicio, orgao: organSancionador }
    });
}
