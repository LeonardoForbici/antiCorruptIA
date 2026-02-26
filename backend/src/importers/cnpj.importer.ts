/**
 * CNPJ Importer — Downloads and processes Receita Federal CNPJ open data.
 *
 * Source: https://dados.receita.fazenda.gov.br/CNPJ/
 *
 * The Receita Federal publishes CNPJ data as multiple ZIP files containing
 * CSV-like files with semicolon separators and Latin-1 encoding.
 *
 * Files processed:
 * - Empresas*.zip  → Company data (CNPJ root, razão social, natureza jurídica)
 * - Estabelecimentos*.zip → Establishment data (full CNPJ, address, city, state)
 * - Socios*.zip → Partner/owner data (CNPJ root, partner name, CPF, qualification)
 *
 * Graph model:
 * (:Entity {type:"EMPRESA"}) — company
 * (:Entity {type:"PESSOA"}) — partner/owner
 * (:OWNS) — person owns company
 * (:LOCATED_IN) — company located in city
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
import { normalizeCnpj, normalizeCompanyName } from "../normalization/normalizeCompany";
import { normalizeName, normalizeCpf } from "../normalization/normalizePerson";
import { downloadWithProgress, formatBytes, probeFileSize } from "./download.util";

const DATA_DIR = join(process.cwd(), "data", "cnpj");

// Receita Federal CNPJ open data mirrors
// The official URL changes periodically. We try multiple known URLs.
const CNPJ_URLS = [
    "https://dadosabertos.rfb.gov.br/CNPJ/dados_abertos_cnpj/",
    "https://dadosabertos.rfb.gov.br/CNPJ/",
    "https://dados.receita.fazenda.gov.br/CNPJ/dados_abertos_cnpj/",
];

const BATCH_SIZE = 1000;

// Common headers to avoid 403 blocks
const FETCH_HEADERS = {
    "User-Agent": "antiCorruptIA/1.0 (Public Integrity Analysis Platform)",
    "Accept": "application/octet-stream, application/zip, */*",
    "Accept-Language": "pt-BR,pt;q=0.9,en;q=0.8",
};

/* ---------- Main Importer ---------- */

export async function importCnpj(options?: {
    maxFiles?: number;
    dataDir?: string;
    skipDownload?: boolean;
}): Promise<JobProgress> {
    const job = createJob("CNPJ (Receita Federal)");
    const dataDir = options?.dataDir || DATA_DIR;

    try {
        await ensureIndexes();
        mkdirSync(dataDir, { recursive: true });

        if (!options?.skipDownload) {
            updateJob(job.id, { status: "downloading", message: "Indexing Receita Federal data files..." });

            // Try to discover available files from the page
            const fileList = await discoverCnpjFiles(options?.maxFiles);
            updateJob(job.id, {
                message: `Found ${fileList.length} files to download`,
                totalRecords: fileList.length,
            });

            // Probe total size for all files
            let totalSize = 0;
            const probeTasks = fileList.slice(0, 3).map((f) =>
                probeFileSize(f.url, FETCH_HEADERS)
            );
            const probes = await Promise.all(probeTasks);
            const avgSize = probes.reduce((s, p) => s + p.size, 0) / Math.max(probes.filter(p => p.size > 0).length, 1);
            totalSize = avgSize * fileList.length;

            if (totalSize > 0) {
                updateJob(job.id, {
                    message: `📦 ${fileList.length} arquivos (~${formatBytes(totalSize)} total)`,
                });
            }

            let downloaded = 0;
            for (let i = 0; i < fileList.length; i++) {
                const file = fileList[i];
                updateJob(job.id, {
                    status: "downloading",
                    currentFile: file.name,
                    message: `📥 Arquivo ${i + 1}/${fileList.length}: ${file.name}`,
                });
                try {
                    await downloadWithProgress({
                        url: file.url,
                        destPath: join(dataDir, file.name),
                        jobId: job.id,
                        headers: FETCH_HEADERS,
                        label: "CNPJ",
                        timeoutMs: 600_000, // 10 min for large CNPJ files
                    });
                    downloaded++;
                } catch (err) {
                    const msg = `Falha ao baixar ${file.name}: ${(err as Error).message}`;
                    console.warn(`[CNPJ] ${msg}`);
                    addJobError(job.id, msg);
                    // Continue with other files — don't abort the whole import
                }
            }

            if (downloaded === 0) {
                console.log("[CNPJ] No files downloaded. Checking for existing local files...");
            }
        }

        // Process each type of file
        updateJob(job.id, { status: "processing", message: "Processing company data..." });
        await processCnpjFiles(job, dataDir, "empresa");

        updateJob(job.id, { message: "Processing establishment data..." });
        await processCnpjFiles(job, dataDir, "estabelecimento");

        updateJob(job.id, { message: "Processing partner data..." });
        await processCnpjFiles(job, dataDir, "socio");

        completeJob(
            job.id,
            `CNPJ import complete: ${job.entitiesCreated} entities, ${job.relationshipsCreated} relationships`
        );
        console.log("[CNPJ] Import complete ✓");
    } catch (err) {
        const msg = (err as Error).message;
        addJobError(job.id, msg);
        failJob(job.id, msg);
        console.error("[CNPJ] Import failed:", msg);
    }

    return job;
}

/* ---------- File Discovery ---------- */

interface CnpjFile {
    name: string;
    url: string;
    type: "empresa" | "estabelecimento" | "socio";
}

/**
 * Discover the working base URL by trying known mirrors.
 */
async function findWorkingBaseUrl(): Promise<string> {
    for (const baseUrl of CNPJ_URLS) {
        try {
            const res = await fetch(baseUrl, {
                method: "HEAD",
                headers: FETCH_HEADERS,
                signal: AbortSignal.timeout(10_000),
            });
            if (res.ok || res.status === 403) {
                // 403 might mean the directory listing is blocked but files are accessible
                console.log(`[CNPJ] Using base URL: ${baseUrl}`);
                return baseUrl;
            }
        } catch {
            // Try next URL
        }
    }
    // Default to first URL
    console.warn("[CNPJ] No base URL responded, using default.");
    return CNPJ_URLS[0];
}

async function discoverCnpjFiles(maxFiles?: number): Promise<CnpjFile[]> {
    const baseUrl = await findWorkingBaseUrl();
    const files: CnpjFile[] = [];

    // The Receita Federal publishes files with numbered suffixes
    // Empresas0.zip through Empresas9.zip (approx.)
    const types: Array<{ prefix: string; type: CnpjFile["type"]; count: number }> = [
        { prefix: "Empresas", type: "empresa", count: 10 },
        { prefix: "Estabelecimentos", type: "estabelecimento", count: 10 },
        { prefix: "Socios", type: "socio", count: 10 },
    ];

    for (const { prefix, type, count } of types) {
        const limit = maxFiles ? Math.min(maxFiles, count) : count;
        for (let i = 0; i < limit; i++) {
            const name = `${prefix}${i}.zip`;
            files.push({
                name,
                url: `${baseUrl}${name}`,
                type,
            });
        }
    }

    return files;
}

/* ---------- Process Zip Files ---------- */

async function processCnpjFiles(job: JobProgress, dataDir: string, type: string): Promise<void> {
    const { readdirSync } = await import("fs");
    const files = readdirSync(dataDir).filter(
        (f) => f.toLowerCase().includes(type) && f.endsWith(".zip")
    );

    for (const file of files) {
        const filePath = join(dataDir, file);
        updateJob(job.id, { currentFile: file });

        try {
            await processZipFile(job, filePath, type);
        } catch (err) {
            addJobError(job.id, `Error processing ${file}: ${(err as Error).message}`);
        }
    }
}

async function processZipFile(job: JobProgress, zipPath: string, type: string): Promise<void> {
    console.log(`[CNPJ] Processing: ${zipPath}`);

    const zip = createReadStream(zipPath).pipe(unzipper.Parse());

    for await (const entry of zip) {
        const typedEntry = entry as unzipper.Entry;
        if (typedEntry.type === "File") {
            await processCSVStream(job, typedEntry, type);
        } else {
            typedEntry.autodrain();
        }
    }
}

/* ---------- CSV Stream Processing ---------- */

async function processCSVStream(
    job: JobProgress,
    stream: NodeJS.ReadableStream,
    type: string
): Promise<void> {
    const entityBatch: BatchEntity[] = [];
    const relBatch: Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }> = [];

    // Receita Federal uses Latin-1 encoding and semicolon separator
    const decoder = iconv.decodeStream("latin1");
    const parser = parse({
        delimiter: ";",
        quote: '"',
        relax_column_count: true,
        skip_empty_lines: true,
    });

    const processor = new Writable({
        objectMode: true,
        write(record: string[], _encoding, callback) {
            try {
                if (type === "empresa") {
                    processEmpresaRecord(record, entityBatch);
                } else if (type === "estabelecimento") {
                    processEstabelecimentoRecord(record, entityBatch, relBatch);
                } else if (type === "socio") {
                    processSocioRecord(record, entityBatch, relBatch);
                }

                job.processedRecords++;

                // Flush batches when full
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
            const n = await batchCreateEntities(entityBatch);
            job.entitiesCreated += n;
        } catch (err) {
            addJobError(job.id, (err as Error).message);
        }
    }
    if (relBatch.length > 0) {
        try {
            const n = await batchCreateMixedRelationships(relBatch);
            job.relationshipsCreated += n;
        } catch (err) {
            addJobError(job.id, (err as Error).message);
        }
    }
}

/* ---------- Record Processors ---------- */

/**
 * Empresas file columns (0-indexed):
 * 0: CNPJ Básico (root)
 * 1: Razão Social
 * 2: Natureza Jurídica
 * 3: Qualificação do Responsável
 * 4: Capital Social
 * 5: Porte da Empresa
 * 6: Ente Federativo Responsável
 */
function processEmpresaRecord(record: string[], entities: BatchEntity[]): void {
    const cnpjRoot = (record[0] || "").trim();
    const razaoSocial = (record[1] || "").trim();
    if (!cnpjRoot || !razaoSocial) return;

    const name = normalizeCompanyName(razaoSocial) || razaoSocial;
    entities.push({
        name,
        type: "EMPRESA",
        cnpj: cnpjRoot,
        properties: {
            cnpj_root: cnpjRoot,
            razao_social: razaoSocial,
            natureza_juridica: (record[2] || "").trim(),
            capital_social: (record[4] || "").trim(),
            porte: (record[5] || "").trim(),
            source: "receita_federal",
        },
    });
}

/**
 * Estabelecimentos file columns (0-indexed, selected):
 * 0: CNPJ Básico
 * 1: CNPJ Ordem
 * 2: CNPJ DV
 * 3: Identificador Matriz/Filial
 * 4: Nome Fantasia
 * 5: Situação Cadastral
 * ...
 * 11: Tipo de Logradouro
 * 12: Logradouro
 * 13: Número
 * 14: Complemento
 * 15: Bairro
 * 16: CEP
 * 17: UF
 * 18: Código do Município
 * 19: Município (when available)
 */
function processEstabelecimentoRecord(
    record: string[],
    _entities: BatchEntity[],
    relationships: Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }>
): void {
    const cnpjRoot = (record[0] || "").trim();
    const uf = (record[17] || "").trim();
    const municipio = (record[19] || "").trim();
    if (!cnpjRoot || !uf) return;

    // Create LOCATED_IN relationship if we have city data
    if (municipio) {
        const cityName = `${normalizeName(municipio)} - ${uf}`;
        relationships.push({
            fromName: cnpjRoot, // Will need resolution later
            toName: cityName,
            type: "LOCATED_IN",
            properties: {
                uf,
                cep: (record[16] || "").trim(),
                logradouro: (record[12] || "").trim(),
            },
        });
    }
}

/**
 * Socios file columns (0-indexed):
 * 0: CNPJ Básico
 * 1: Identificador de Sócio (1=PJ, 2=PF, 3=Estrangeiro)
 * 2: Nome do Sócio / Razão Social
 * 3: CNPJ/CPF do Sócio
 * 4: Qualificação do Sócio
 * 5: Data de Entrada na Sociedade
 * 6: País
 * 7: Representante Legal (CPF)
 * 8: Nome do Representante
 * 9: Qualificação do Representante
 * 10: Faixa Etária
 */
function processSocioRecord(
    record: string[],
    entities: BatchEntity[],
    relationships: Array<{ fromName: string; toName: string; type: string; properties: Record<string, unknown> }>
): void {
    const cnpjRoot = (record[0] || "").trim();
    const tipoSocio = (record[1] || "").trim();
    const nomeSocio = (record[2] || "").trim();
    const cpfCnpjSocio = (record[3] || "").trim();
    if (!cnpjRoot || !nomeSocio) return;

    const isPessoa = tipoSocio === "2";

    // Create partner entity
    const name = isPessoa ? normalizeName(nomeSocio) : normalizeCompanyName(nomeSocio);
    entities.push({
        name: name || nomeSocio,
        type: isPessoa ? "PESSOA" : "EMPRESA",
        cpf: isPessoa ? normalizeCpf(cpfCnpjSocio) : undefined,
        cnpj: !isPessoa ? normalizeCnpj(cpfCnpjSocio) : undefined,
        properties: {
            qualificacao: (record[4] || "").trim(),
            data_entrada: (record[5] || "").trim(),
            source: "receita_federal",
        },
    });

    // Create OWNS relationship
    relationships.push({
        fromName: name || nomeSocio,
        toName: cnpjRoot, // References the company by CNPJ root
        type: "OWNS",
        properties: {
            qualificacao: (record[4] || "").trim(),
            data_entrada: (record[5] || "").trim(),
        },
    });
}

/* ---------- Import from local files only (skip download) ---------- */

export async function importCnpjLocal(dataDir?: string): Promise<JobProgress> {
    return importCnpj({ skipDownload: true, dataDir });
}
