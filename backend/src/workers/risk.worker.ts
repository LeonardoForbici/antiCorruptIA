/**
 * Background risk analysis worker.
 * Continuously processes entities that haven't been scored yet.
 */

import { analyzeEntityRisk, getUnanalyzedEntities } from "../analysis/risk.engine";
import { checkOllama } from "../ollama";
import { verifyConnection } from "../neo4j";

let running = false;
let intervalId: ReturnType<typeof setInterval> | null = null;
let processed = 0;
let errors = 0;
let lastRun: string | undefined;
const BATCH_SIZE = 25;
const CONCURRENCY = 3;

export interface WorkerStatus {
    running: boolean;
    processed: number;
    errors: number;
    lastRun?: string;
}

/**
 * Start the risk analysis worker. Runs every 30 seconds.
 */
export function startRiskWorker(intervalMs: number = 30_000): void {
    if (running) return;
    running = true;
    console.log("[RiskWorker] Started — will analyze unscored entities");

    // Run immediately, then on interval
    processNextBatch();
    intervalId = setInterval(processNextBatch, intervalMs);
}

/**
 * Stop the worker.
 */
export function stopRiskWorker(): void {
    running = false;
    if (intervalId) {
        clearInterval(intervalId);
        intervalId = null;
    }
    console.log("[RiskWorker] Stopped");
}

/**
 * Get worker status.
 */
export function getWorkerStatus(): WorkerStatus {
    return { running, processed, errors, lastRun };
}

/**
 * Process a batch of unanalyzed entities.
 */
async function processNextBatch(): Promise<void> {
    try {
        // Check prerequisites
        const neo4jOk = await verifyConnection();
        if (!neo4jOk) return;

        const entities = await getUnanalyzedEntities(BATCH_SIZE);
        if (entities.length === 0) return;

        console.log(`[RiskWorker] Analyzing ${entities.length} entities (concurrency=${CONCURRENCY})...`);
        lastRun = new Date().toISOString();

        // Process in chunks of CONCURRENCY entities in parallel
        for (let i = 0; i < entities.length; i += CONCURRENCY) {
            const chunk = entities.slice(i, i + CONCURRENCY);
            const results = await Promise.allSettled(
                chunk.map((name) => analyzeEntityRisk(name))
            );
            for (let j = 0; j < results.length; j++) {
                const r = results[j];
                if (r.status === "fulfilled") {
                    processed++;
                    console.log(`[RiskWorker] ${chunk[j]}: score=${r.value.risk_score} level=${r.value.risk_level}`);
                } else {
                    errors++;
                    console.error(`[RiskWorker] Error analyzing ${chunk[j]}:`, r.reason?.message || r.reason);
                }
            }
        }
    } catch (err) {
        errors++;
        console.error("[RiskWorker] Batch error:", (err as Error).message);
    }
}
