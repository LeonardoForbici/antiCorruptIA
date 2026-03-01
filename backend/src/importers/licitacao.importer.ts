/**
 * Licitações e Contratos Importer.
 *
 * Source: Portal da Transparência (Manual Local Upload)
 *
 * Graph model:
 * (:EMPRESA) -[:VENCEU]-> (:CONTRATO)
 * (:ORGAO_PUBLICO) -[:REALIZOU]-> (:CONTRATO)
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

const DATA_DIR = join(process.cwd(), "data", "licitacao");
const BATCH_SIZE = 1000;

export function importLicitacoes(options?: {
    dataDir?: string;
}): JobProgress {
    const job = createJob("Licitações e Contratos");
    const dataDir = options?.dataDir || DATA_DIR;

    // Start background process
    doImport(job, dataDir).catch(err => {
        const msg = (err as Error).message;
        addJobError(job.id, msg);
        failJob(job.id, msg);
        console.error("[Licitações] Import failed:", msg);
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
        `Importação de Licitações concluída: ${job.entitiesCreated} entidades, ${job.relationshipsCreated} relacionamentos`
    );
    console.log("[Licitações] Import complete ✓");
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
        delimiter: ";", // Portal da Transparência defaults to ;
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
    // Portal da Transparência common headers for Contracts and Bids
    const keyCnpjCpf = record["CNPJ CONTRATADO"] || record["CNPJ Fornecedor"] || record["CPF/CNPJ Fornecedor"] || record["CPF/CNPJ do Vencedor"] || record["CNPJ Vencedor"] || record["CPF Vencedor"] || record["CNPJ"] || "";
    const nameContratado = record["NOME CONTRATADO"] || record["Nome Fornecedor"] || record["Razão Social"] || record["Nome do Vencedor"] || record["Nome"] || "";
    const nameOrgao = record["NOME ÓRGÃO"] || record["Nome Órgão Superior"] || record["Órgão Superior"] || record["Órgão"] || record["Nome do Órgão"] || "";

    const valorRaw = record["VALOR INICIAL COMPRA"] || record["Valor Adjudicado"] || record["Valor Inicial (R$)"] || record["Valor Global do Contrato"] || record["Valor"] || "";
    const valor = valorRaw.replace(/\./g, "").replace(",", "."); // sanitize Brazilian currency

    const numeroProcesso = record["NÚMERO CONTRATO"] || record["Número do Processo"] || record["Número"] || record["Número Contrato"] || record["NÚMERO PROCESSO"] || "";
    const objeto = record["OBJETO"] || record["Objeto"] || record["Descrição do Objeto"] || "";
    const dataExtrato = record["DATA ASSINATURA CONTRATO"] || record["Data Assinatura"] || record["Data Publicação"] || record["Data"] || "";

    if (!keyCnpjCpf || !numeroProcesso) return;

    // Detect if supplier is Person or Company
    const cleanKey = keyCnpjCpf.replace(/\D/g, "");
    const isCompany = cleanKey.length > 11;
    const type = isCompany ? "EMPRESA" : "PESSOA";

    let normalizedName = nameContratado;
    if (type === "EMPRESA") {
        normalizedName = nameContratado; // usually pre-normalized in portal, or we keep raw
    } else {
        normalizedName = normalizeName(nameContratado);
    }

    // Identifier mapping
    const cpf = type === "PESSOA" ? normalizeCpf(keyCnpjCpf) : undefined;
    const cnpj = type === "EMPRESA" ? normalizeCnpj(keyCnpjCpf) : undefined;

    // 1. Supplier Node
    entities.push({
        name: normalizedName,
        type,
        cpf,
        cnpj,
        properties: { source: "portal_transparencia" },
    });

    // 2. Government Agency Node
    const orgao = nameOrgao.trim();
    if (orgao) {
        entities.push({
            name: orgao,
            type: "ORGAO_PUBLICO",
            properties: { source: "portal_transparencia" },
        });
    }

    // 3. Contract / Bid Node
    const contratoName = `Contrato ${numeroProcesso} - ${orgao || 'Gov'}`;
    entities.push({
        name: contratoName,
        type: "CONTRATO",
        properties: {
            processo: numeroProcesso,
            valor,
            objeto,
            data_assinatura: dataExtrato,
            source: "portal_transparencia"
        },
    });

    // 4. Relationships
    relationships.push({
        fromName: normalizedName,
        toName: contratoName,
        type: "VENCEU",
        properties: { valor, data: dataExtrato }
    });

    if (orgao) {
        relationships.push({
            fromName: orgao,
            toName: contratoName,
            type: "REALIZOU",
            properties: { data: dataExtrato }
        });
    }
}
