/**
 * TSE (Tribunal Superior Eleitoral) Importer.
 *
 * Source: https://dadosabertos.tse.jus.br/
 *
 * Downloads and processes:
 * - Candidatos (candidate registration data)
 * - Bens de Candidatos (candidate assets)
 *
 * Graph model:
 * (:Entity {type:"PESSOA"}) — candidate
 * (:Entity {type:"PARTIDO"}) — political party
 * (:MEMBER_OF) — candidate member of party
 * (:CANDIDATO_EM) — candidate ran in election for a position
 *
 * TSE data is CSV with Latin-1 encoding and semicolon separator.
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

const DATA_DIR = join(process.cwd(), "data", "tse");
const BATCH_SIZE = 1000;

// TSE open data base URL
const BASE_URL = "https://cdn.tse.jus.br/estatistica/sead/odsele/consulta_cand";

/* ---------- Main Importer ---------- */

export async function importTse(options?: {
    year?: number;
    dataDir?: string;
    skipDownload?: boolean;
    localFile?: string;
}): Promise<JobProgress> {
    const job = createJob("TSE (Tribunal Superior Eleitoral)");
    const dataDir = options?.dataDir || DATA_DIR;
    const year = options?.year || 2022; // Default to last general election

    try {
        await ensureIndexes();
        mkdirSync(dataDir, { recursive: true });

        if (options?.localFile) {
            updateJob(job.id, { status: "processing", message: `Processing local file: ${options.localFile}` });
            if (options.localFile.endsWith(".zip")) {
                await processTseZip(job, options.localFile);
            } else {
                await processTseCsv(job, createReadStream(options.localFile));
            }
        } else if (!options?.skipDownload) {
            const fileName = `consulta_cand_${year}.zip`;
            const url = `${BASE_URL}/${fileName}`;
            const destPath = join(dataDir, fileName);

            updateJob(job.id, { status: "downloading", message: `Downloading ${fileName}...` });

            if (!existsSync(destPath)) {
                await downloadFile(url, destPath);
            }

            updateJob(job.id, { status: "processing", message: `Processing ${fileName}...` });
            await processTseZip(job, destPath);
        } else {
            // Process local files
            updateJob(job.id, { status: "processing", message: "Processing local TSE files..." });
            const { readdirSync } = await import("fs");
            const files = readdirSync(dataDir).filter((f) => f.endsWith(".zip") || f.endsWith(".csv"));

            for (const file of files) {
                updateJob(job.id, { currentFile: file });
                const filePath = join(dataDir, file);
                if (file.endsWith(".zip")) {
                    await processTseZip(job, filePath);
                } else {
                    await processTseCsv(job, createReadStream(filePath));
                }
            }
        }

        completeJob(
            job.id,
            `TSE import complete: ${job.entitiesCreated} entities, ${job.relationshipsCreated} relationships`
        );
        console.log("[TSE] Import complete ✓");
    } catch (err) {
        const msg = (err as Error).message;
        addJobError(job.id, msg);
        failJob(job.id, msg);
        console.error("[TSE] Import failed:", msg);
    }

    return job;
}

/* ---------- Download ---------- */

async function downloadFile(url: string, destPath: string): Promise<void> {
    console.log(`[TSE] Downloading: ${url}`);
    const res = await fetch(url);
    if (!res.ok) {
        throw new Error(`Download failed: ${url} → ${res.status}`);
    }
    const { writeFile } = await import("fs/promises");
    const buffer = Buffer.from(await res.arrayBuffer());
    await writeFile(destPath, buffer);
    console.log(`[TSE] Downloaded: ${destPath}`);
}

/* ---------- Process ZIP ---------- */

async function processTseZip(job: JobProgress, zipPath: string): Promise<void> {
    console.log(`[TSE] Processing ZIP: ${zipPath}`);

    const zip = createReadStream(zipPath).pipe(unzipper.Parse());

    for await (const entry of zip) {
        const typedEntry = entry as unzipper.Entry;
        if (typedEntry.type === "File" && typedEntry.path.toLowerCase().endsWith(".csv")) {
            updateJob(job.id, { currentFile: typedEntry.path });
            await processTseCsv(job, typedEntry);
        } else {
            typedEntry.autodrain();
        }
    }
}

/* ---------- Process CSV ---------- */

async function processTseCsv(job: JobProgress, stream: NodeJS.ReadableStream): Promise<void> {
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
                processCandidatoRecord(record, entityBatch, relBatch);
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
 * TSE candidate CSV columns (common names):
 * NM_CANDIDATO — candidate name
 * NR_CPF_CANDIDATO — CPF
 * SG_PARTIDO — party abbreviation
 * NM_PARTIDO — party name
 * DS_CARGO — position (Deputado Federal, Senador, etc.)
 * NM_UE — electoral unit (state or city)
 * SG_UF — state abbreviation
 * DS_SIT_TOT_TURNO — election result
 * ANO_ELEICAO — election year
 * NR_CANDIDATO — candidate number
 */
function processCandidatoRecord(
    record: Record<string, string>,
    entities: BatchEntity[],
    relationships: Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }>
): void {
    const nome = record["NM_CANDIDATO"] || record["NM_URNA_CANDIDATO"] || "";
    const cpf = record["NR_CPF_CANDIDATO"] || "";
    const siglaPartido = record["SG_PARTIDO"] || "";
    const nomePartido = record["NM_PARTIDO"] || "";
    const cargo = record["DS_CARGO"] || "";
    const uf = record["SG_UF"] || "";
    const anoEleicao = record["ANO_ELEICAO"] || "";
    const resultado = record["DS_SIT_TOT_TURNO"] || "";

    if (!nome) return;

    const normalizedName = normalizeName(nome);
    const normalizedCpf = normalizeCpf(cpf);

    // Create candidate entity
    entities.push({
        name: normalizedName,
        type: "CANDIDATO",
        cpf: normalizedCpf || undefined,
        properties: {
            cargo_candidatura: cargo,
            uf_candidatura: uf,
            ano_eleicao: anoEleicao,
            resultado_eleicao: resultado,
            numero_candidato: record["NR_CANDIDATO"] || "",
            source: "tse",
        },
    });

    // Create party entity
    if (siglaPartido) {
        const partyName = nomePartido ? `${nomePartido} (${siglaPartido})` : siglaPartido;
        entities.push({
            name: partyName,
            type: "PARTIDO",
            properties: {
                sigla: siglaPartido,
                nome: nomePartido,
                source: "tse",
            },
        });

        // MEMBER_OF relationship
        relationships.push({
            fromName: normalizedName,
            toName: partyName,
            type: "MEMBER_OF",
            properties: {
                ano: anoEleicao,
                cargo: cargo,
            },
        });
    }
}
