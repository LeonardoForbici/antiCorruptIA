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
    return { running, processed, errors };
}

/**
 * Process a batch of unanalyzed entities.
 */
async function processNextBatch(): Promise<void> {
    try {
        // Check prerequisites
        const neo4jOk = await verifyConnection();
        if (!neo4jOk) return;

        const entities = await getUnanalyzedEntities(10);
        if (entities.length === 0) return;

        console.log(`[RiskWorker] Analyzing ${entities.length} entities...`);

        for (const name of entities) {
            try {
                const result = await analyzeEntityRisk(name);
                processed++;
                console.log(`[RiskWorker] ${name}: score=${result.risk_score} level=${result.risk_level}`);
            } catch (err) {
                errors++;
                console.error(`[RiskWorker] Error analyzing ${name}:`, (err as Error).message);
            }
        }
    } catch (err) {
        errors++;
        console.error("[RiskWorker] Batch error:", (err as Error).message);
    }
}
