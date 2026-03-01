/**
 * IBGE Importer — downloads Brazilian states and cities from the IBGE API.
 * Creates (:Entity {type: "ESTADO"}) and (:Entity {type: "CIDADE"}) nodes.
 * Creates (:Cidade)-[:IN_STATE]->(:Estado) relationships.
 * Uses the public API: https://servicodados.ibge.gov.br/api/v1/localidades
 */

import { createJob, updateJob, completeJob, failJob, addJobError, type JobProgress } from "../job.queue";
import { batchCreateEntities, batchCreateRelationships, type BatchEntity, ensureIndexes } from "../graph.builder";

const IBGE_STATES_URL = "https://servicodados.ibge.gov.br/api/v1/localidades/estados?orderBy=nome";
const IBGE_CITIES_URL = "https://servicodados.ibge.gov.br/api/v1/localidades/municipios?orderBy=nome";
const IBGE_COORDS_CSV_URL = "https://raw.githubusercontent.com/kelvins/Municipios-Brasileiros/main/csv/municipios.csv";

interface IbgeState {
    id: number;
    sigla: string;
    nome: string;
    regiao: { id: number; sigla: string; nome: string };
}

interface IbgeCity {
    id: number;
    nome: string;
    microrregiao?: {
        mesorregiao?: {
            UF?: { id: number; sigla: string; nome: string };
        };
    };
    // Alternative path used by some IBGE API responses
    "regiao-imediata"?: {
        "regiao-intermediaria"?: {
            UF?: { id: number; sigla: string; nome: string };
        };
    };
}

/**
 * Extract UF from a city record, handling multiple possible data paths.
 */
function extractUF(city: IbgeCity): { sigla: string; nome: string } | null {
    // Primary path: microrregiao -> mesorregiao -> UF
    const uf1 = city.microrregiao?.mesorregiao?.UF;
    if (uf1?.sigla && uf1?.nome) return uf1;

    // Fallback path: regiao-imediata -> regiao-intermediaria -> UF
    const ri = city["regiao-imediata"];
    const uf2 = ri?.["regiao-intermediaria"]?.UF;
    if (uf2?.sigla && uf2?.nome) return uf2;

    return null;
}

export async function importIbge(): Promise<JobProgress> {
    const job = createJob("IBGE");
    updateJob(job.id, { status: "downloading", message: "Downloading IBGE data..." });

    try {
        await ensureIndexes();

        // --- Download states ---
        console.log("[IBGE] Downloading states...");
        const statesRes = await fetch(IBGE_STATES_URL);
        if (!statesRes.ok) throw new Error(`IBGE states API returned ${statesRes.status}`);
        const states: IbgeState[] = await statesRes.json() as IbgeState[];

        // --- Download cities ---
        console.log("[IBGE] Downloading cities...");
        const citiesRes = await fetch(IBGE_CITIES_URL);
        if (!citiesRes.ok) throw new Error(`IBGE cities API returned ${citiesRes.status}`);
        const allCities: IbgeCity[] = await citiesRes.json() as IbgeCity[];

        // Filter out cities where we cannot determine the UF
        const cities = allCities.filter((c) => extractUF(c) !== null);
        const skipped = allCities.length - cities.length;
        if (skipped > 0) {
            console.log(`[IBGE] Skipped ${skipped} cities with missing UF data`);
            addJobError(job.id, `Skipped ${skipped} cities with missing UF data`);
        }

        // --- Download Coordinates CSV ---
        console.log("[IBGE] Downloading geographic coordinates...");
        updateJob(job.id, { status: "downloading", message: "Downloading geographic coordinates..." });

        const coordsRes = await fetch(IBGE_COORDS_CSV_URL);
        const coordsText = coordsRes.ok ? await coordsRes.text() : "";
        const cityCoords = new Map<string, { lat: number, lng: number }>();

        if (coordsText) {
            const lines = coordsText.split("\n").slice(1);
            for (const line of lines) {
                const parts = line.split(",");
                if (parts.length >= 4) {
                    const id = parts[0].trim();
                    const lat = parseFloat(parts[2].trim());
                    const lng = parseFloat(parts[3].trim());
                    if (!isNaN(lat) && !isNaN(lng)) {
                        cityCoords.set(id, { lat, lng });
                    }
                }
            }
        }

        const total = states.length + cities.length;
        updateJob(job.id, {
            status: "processing",
            totalRecords: total,
            message: `Processing ${states.length} states and ${cities.length} cities...`,
        });

        // --- Create state entities ---
        const stateEntities: BatchEntity[] = states.map((s) => ({
            name: s.nome,
            type: "ESTADO",
            properties: {
                sigla: s.sigla,
                ibge_id: s.id.toString(),
                regiao: s.regiao.nome,
            },
        }));

        const statesCreated = await batchCreateEntities(stateEntities);
        updateJob(job.id, {
            processedRecords: states.length,
            entitiesCreated: statesCreated,
        });

        // --- Create city entities ---
        const cityEntities: BatchEntity[] = cities.map((c) => {
            const uf = extractUF(c)!;
            const ibgeStr = c.id.toString();
            // Try 7-digit lookup
            let coords = cityCoords.get(ibgeStr);
            // Fallback to 6-digit prefix lookup if not found (kelvins CSV sometimes uses 6-digits)
            if (!coords && ibgeStr.length === 7) {
                coords = cityCoords.get(ibgeStr.substring(0, 6));
            }

            return {
                name: `${c.nome} - ${uf.sigla}`,
                type: "CIDADE",
                properties: {
                    ibge_id: ibgeStr,
                    uf: uf.sigla,
                    estado: uf.nome,
                    lat: coords ? coords.lat : null,
                    lng: coords ? coords.lng : null,
                },
            };
        });

        const citiesCreated = await batchCreateEntities(cityEntities);
        updateJob(job.id, {
            processedRecords: total,
            entitiesCreated: statesCreated + citiesCreated,
        });

        // --- Create city -> state relationships ---
        const cityStateRels = cities.map((c) => {
            const uf = extractUF(c)!;
            return {
                fromName: `${c.nome} - ${uf.sigla}`,
                toName: uf.nome,
                properties: {} as Record<string, unknown>,
            };
        });

        const relsCreated = await batchCreateRelationships(cityStateRels, "IN_STATE");
        updateJob(job.id, { relationshipsCreated: relsCreated });

        completeJob(
            job.id,
            `IBGE import complete: ${statesCreated} states, ${citiesCreated} cities, ${relsCreated} relationships`
        );
        console.log(`[IBGE] Import complete ✓`);
    } catch (err) {
        const msg = (err as Error).message;
        addJobError(job.id, msg);
        failJob(job.id, msg);
        console.error("[IBGE] Import failed:", msg);
    }

    return job;
}
