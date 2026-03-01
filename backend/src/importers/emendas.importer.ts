/**
 * Emendas Parlamentares Importer.
 *
 * Source: Portal da Transparência (Manual Local Upload)
 *
 * Graph model:
 * (:CANDIDATO) -[:ENVIOU]-> (:EMENDA) -[:DESTINADA_A]-> (:ORGAO_PUBLICO | :EMPRESA)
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
import { normalizeName } from "../normalization/normalizePerson";
import { formatBytes } from "./download.util";

const DATA_DIR = join(process.cwd(), "data", "emendas");
const BATCH_SIZE = 1000;

export function importEmendas(options?: {
    dataDir?: string;
}): JobProgress {
    const job = createJob("Emendas Parlamentares");
    const dataDir = options?.dataDir || DATA_DIR;

    // Start background process
    doImport(job, dataDir).catch(err => {
        const msg = (err as Error).message;
        addJobError(job.id, msg);
        failJob(job.id, msg);
        console.error("[Emendas] Import failed:", msg);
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
        `Importação de Emendas concluída: ${job.entitiesCreated} entidades, ${job.relationshipsCreated} relacionamentos`
    );
    console.log("[Emendas] Import complete ✓");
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
    // Emendas might be delimited by ; or \t depending on the year, trying standard ; first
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
    const autor = record["Nome do Autor da Emenda"] || record["Nome Autor"] || record["Autor"] || "";
    const numero = record["Código da Emenda"] || record["Número da Emenda"] || record["Emenda"] || "";
    const ano = record["Ano da Emenda"] || record["Ano"] || "";
    const localidade = record["Localidade do gasto"] || record["Localidade"] || record["Município"] || "";

    const valorEmpenhadoRaw = record["Valor Empenhado"] || record["Empenhado"] || "";
    const valorPagoRaw = record["Valor Pago"] || record["Pago"] || "";

    if (!autor || !numero) return;

    const normalizedName = normalizeName(autor);

    // 1. Politician Node
    entities.push({
        name: normalizedName,
        type: "CANDIDATO",
        properties: { source: "portal_transparencia" },
    });

    // 2. Emenda Node
    const emendaName = `Emenda ${numero} (${ano || '?'})`;
    entities.push({
        name: emendaName,
        type: "EMENDA",
        properties: {
            codigo: numero,
            ano: ano,
            valor_empenhado: valorEmpenhadoRaw.replace(/\./g, "").replace(",", "."),
            valor_pago: valorPagoRaw.replace(/\./g, "").replace(",", "."),
            source: "portal_transparencia"
        },
    });

    // 3. Politician -> Emenda Rel
    relationships.push({
        fromName: normalizedName,
        toName: emendaName,
        type: "ENVIOU",
        properties: { ano }
    });

    // 4. Locality Node (City or State) and Rel
    if (localidade) {
        const locName = localidade.trim();
        // Just store locality as ORGAO_PUBLICO for generic tracing if it is a municipality
        entities.push({
            name: locName,
            type: "ORGAO_PUBLICO",
            properties: { source: "portal_transparencia" },
        });

        relationships.push({
            fromName: emendaName,
            toName: locName,
            type: "DESTINADA_A",
            properties: { valor: valorPagoRaw.replace(/\./g, "").replace(",", ".") }
        });
    }
}
