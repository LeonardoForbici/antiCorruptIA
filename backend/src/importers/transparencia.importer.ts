/**
 * Portal da Transparência Importer.
 *
 * Source: https://portaldatransparencia.gov.br/download-de-dados
 *
 * Downloads and processes:
 * - Servidores Públicos (federal civil servants)
 * - Pagamentos (payment data)
 *
 * Graph model:
 * (:Entity {type:"PESSOA"})      — public servant
 * (:Entity {type:"ORGAO_PUBLICO"}) — government entity
 * (:WORKS_FOR) — person works for gov entity
 * (:PAYS) — gov entity pays person
 *
 * The Transparência data is published as CSV files in ZIP archives.
 * Encoding: Latin-1 (Windows-1252), separator: semicolon or tab.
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
import { downloadWithProgress, formatBytes } from "./download.util";

const DATA_DIR = join(process.cwd(), "data", "transparencia");
const BATCH_SIZE = 1000;

// Base URL for downloading — year and month are parameters
const BASE_URL = "https://portaldatransparencia.gov.br/download-de-dados/servidores";

// Headers to prevent 403 blocks from the portal
const FETCH_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36 Edg/122.0.0.0",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    "Accept-Language": "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7",
    "Accept-Encoding": "gzip, deflate, br",
    "Connection": "keep-alive",
    "Upgrade-Insecure-Requests": "1",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Site": "none",
    "Sec-Fetch-User": "?1",
};

/* ---------- Main Importer ---------- */

export async function importTransparencia(options?: {
    year?: number;
    month?: number;
    dataDir?: string;
    skipDownload?: boolean;
    localFile?: string;
}): Promise<JobProgress> {
    const job = createJob("Transparência (Servidores)");
    const dataDir = options?.dataDir || DATA_DIR;
    const now = new Date();
    const year = options?.year || now.getFullYear();
    // Use 2 months ago by default — current/previous month data is often not yet published
    const month = options?.month || (now.getMonth() === 0 ? 11 : now.getMonth() - 1);
    const effectiveYear = (!options?.month && now.getMonth() === 0) ? year - 1 : year;

    try {
        await ensureIndexes();
        mkdirSync(dataDir, { recursive: true });

        if (options?.localFile) {
            // Process local file
            updateJob(job.id, { status: "processing", message: `Processing local file: ${options.localFile}` });
            await processTransparenciaZip(job, options.localFile);
        } else if (!options?.skipDownload) {
            // Try to download — will try current month then fall back to older months
            const downloaded = await tryDownloadTransparencia(job, dataDir, effectiveYear, month);

            if (downloaded) {
                updateJob(job.id, { status: "processing", message: `Processing downloaded file...` });
                await processTransparenciaZip(job, downloaded);
            } else {
                // Try to process existing local files instead
                updateJob(job.id, { status: "processing", message: "No download available. Processing local files..." });
                await processLocalFiles(job, dataDir);
            }
        } else {
            // Process existing files in data dir
            updateJob(job.id, { status: "processing", message: "Processing local files..." });
            await processLocalFiles(job, dataDir);
        }

        completeJob(
            job.id,
            `Transparência import complete: ${job.entitiesCreated} entities, ${job.relationshipsCreated} relationships`
        );
        console.log("[Transparência] Import complete ✓");
    } catch (err) {
        const msg = (err as Error).message;
        addJobError(job.id, msg);
        failJob(job.id, msg);
        console.error("[Transparência] Import failed:", msg);
    }

    return job;
}

/* ---------- Download with Fallback ---------- */

async function tryDownloadTransparencia(
    job: JobProgress,
    dataDir: string,
    startYear: number,
    startMonth: number
): Promise<string | null> {
    // Try current target month, then go back up to 6 months
    for (let offset = 0; offset < 6; offset++) {
        let m = startMonth - offset;
        let y = startYear;
        while (m < 1) { m += 12; y--; }

        const monthStr = m.toString().padStart(2, "0");
        const fileName = `${y}${monthStr}_Servidores.zip`;
        const url = `${BASE_URL}/${y}${monthStr}`;
        const destPath = join(dataDir, fileName);

        // Skip download if file already exists locally
        if (existsSync(destPath)) {
            console.log(`[Transparência] Using existing local file: ${destPath}`);
            return destPath;
        }

        updateJob(job.id, {
            status: "downloading",
            message: `Trying ${y}/${monthStr} — Downloading ${fileName}...`,
        });

        try {
            const result = await downloadWithProgress({
                url,
                destPath,
                jobId: job.id,
                headers: FETCH_HEADERS,
                label: "Transparência",
                timeoutMs: 600_000,
            });
            if (result.downloaded || existsSync(destPath)) {
                return destPath;
            }
        } catch (err) {
            const msg = `${y}/${monthStr}: ${(err as Error).message}`;
            console.warn(`[Transparência] ${msg}`);
            addJobError(job.id, msg);
            // Try older month
        }
    }

    return null;
}

async function processLocalFiles(job: JobProgress, dataDir: string): Promise<void> {
    const { readdirSync } = await import("fs");
    const files = readdirSync(dataDir).filter((f) => f.endsWith(".zip") || f.endsWith(".csv"));

    if (files.length > 0) {
        updateJob(job.id, {
            message: `📂 ${files.length} arquivo(s) local(is) encontrado(s)`,
        });
    }

    for (const file of files) {
        const filePath = join(dataDir, file);
        const { statSync } = await import("fs");
        const size = statSync(filePath).size;
        updateJob(job.id, {
            currentFile: file,
            message: `📄 Processando ${file} (${formatBytes(size)})...`,
        });

        if (file.endsWith(".zip")) {
            await processTransparenciaZip(job, filePath);
        } else if (file.endsWith(".csv")) {
            await processTransparenciaCsv(job, createReadStream(filePath));
        }
    }
}

/* ---------- Process ZIP ---------- */

async function processTransparenciaZip(job: JobProgress, zipPath: string): Promise<void> {
    console.log(`[Transparência] Processing ZIP: ${zipPath}`);

    const zip = createReadStream(zipPath).pipe(unzipper.Parse());

    for await (const entry of zip) {
        const typedEntry = entry as unzipper.Entry;
        if (typedEntry.type === "File" && typedEntry.path.endsWith(".csv")) {
            updateJob(job.id, { currentFile: typedEntry.path });
            await processTransparenciaCsv(job, typedEntry);
        } else {
            typedEntry.autodrain();
        }
    }
}

/* ---------- Process CSV ---------- */

async function processTransparenciaCsv(job: JobProgress, stream: NodeJS.ReadableStream): Promise<void> {
    const entityBatch: BatchEntity[] = [];
    const relBatch: Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }> = [];

    const decoder = iconv.decodeStream("latin1");
    const parser = parse({
        delimiter: ";",
        quote: '"',
        columns: true, // Use header row
        skip_empty_lines: true,
        relax_column_count: true,
        trim: true,
    });

    const processor = new Writable({
        objectMode: true,
        write(record: Record<string, string>, _encoding, callback) {
            try {
                processServidorRecord(record, entityBatch, relBatch);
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

/* ---------- Record Processor ---------- */

/**
 * Common Portal da Transparência column names:
 * - Id_SERVIDOR_PORTAL / CPF
 * - NOME
 * - DESCRICAO_CARGO / CARGO
 * - ORG_LOTACAO / ORGAO_LOTACAO
 * - ORG_EXERCICIO / ORGAO_EXERCICIO
 * - REMUNERACAO_BASICA_BRUTA_R$
 * - REMUNERACAO_APOS_DEDUCOES_OBRIGATORIAS_R$
 */
function processServidorRecord(
    record: Record<string, string>,
    entities: BatchEntity[],
    relationships: Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }>
): void {
    // Extract fields — handle various column name formats
    const nome = record["NOME"] || record["Nome"] || record["nome"] || "";
    const cpf = record["CPF"] || record["cpf"] || record["Id_SERVIDOR_PORTAL"] || "";
    const cargo = record["DESCRICAO_CARGO"] || record["CARGO"] || record["Cargo"] || "";
    const orgaoLotacao =
        record["ORG_LOTACAO"] || record["ORGAO_LOTACAO"] || record["Órgão de Lotação"] || "";
    const orgaoExercicio =
        record["ORG_EXERCICIO"] || record["ORGAO_EXERCICIO"] || record["Órgão de Exercício"] || "";
    const remuneracao =
        record["REMUNERACAO_BASICA_BRUTA_R$"] ||
        record["REMUNERAÇÃO BÁSICA BRUTA (R$)"] ||
        record["Remuneração Básica Bruta (R$)"] ||
        "";

    if (!nome) return;

    const normalizedName = normalizeName(nome);
    const normalizedCpf = normalizeCpf(cpf);

    // Create person entity
    entities.push({
        name: normalizedName,
        type: "PESSOA",
        cpf: normalizedCpf || undefined,
        properties: {
            cargo,
            remuneracao: remuneracao.replace(/\./g, "").replace(",", "."),
            source: "portal_transparencia",
        },
    });

    // Create government entity (org lotação)
    const orgName = orgaoLotacao || orgaoExercicio;
    if (orgName) {
        entities.push({
            name: orgName.trim(),
            type: "ORGAO_PUBLICO",
            properties: { source: "portal_transparencia" },
        });

        // WORKS_FOR relationship
        relationships.push({
            fromName: normalizedName,
            toName: orgName.trim(),
            type: "WORKS_FOR",
            properties: { cargo },
        });

        // PAYS relationship (if remuneracao available)
        if (remuneracao) {
            relationships.push({
                fromName: orgName.trim(),
                toName: normalizedName,
                type: "PAYS",
                properties: {
                    valor: remuneracao.replace(/\./g, "").replace(",", "."),
                    cargo,
                },
            });
        }
    }
}
