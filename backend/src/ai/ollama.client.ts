/**
 * Low-level Ollama HTTP client.
 *
 * Features:
 * - Configurable model and base URL
 * - AbortController-based timeout
 * - Exponential backoff retry (3 attempts)
 * - Structured logging
 * - Stream mode OFF for predictable JSON responses
 */

import dotenv from "dotenv";
dotenv.config();

const BASE_URL = process.env.OLLAMA_BASE_URL || "http://localhost:11434";
const DEFAULT_TIMEOUT_MS = 120_000; // 2 minutes
const MAX_RETRIES = 3;
const RETRY_BASE_MS = 1_000;

/* ---------- Types ---------- */

export interface OllamaGenerateRequest {
    model: string;
    prompt: string;
    system?: string;
    stream?: boolean;
    options?: {
        temperature?: number;
        top_p?: number;
        top_k?: number;
        num_predict?: number;
        stop?: string[];
    };
}

export interface OllamaGenerateResponse {
    model: string;
    created_at: string;
    response: string;
    done: boolean;
    total_duration?: number;
    eval_count?: number;
}

export interface OllamaModel {
    name: string;
    size: number;
    digest: string;
    modified_at: string;
}

/* ---------- Client ---------- */

/**
 * Send a prompt to Ollama and return the raw text response.
 * Includes retry with exponential backoff and configurable timeout.
 */
export async function ollamaGenerate(
    request: OllamaGenerateRequest,
    timeoutMs: number = DEFAULT_TIMEOUT_MS
): Promise<string> {
    const body: OllamaGenerateRequest = {
        ...request,
        stream: false,
    };

    let lastError: Error | null = null;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);

        try {
            const res = await fetch(`${BASE_URL}/api/generate`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
                signal: controller.signal,
            });

            clearTimeout(timer);

            if (!res.ok) {
                const errBody = await res.text().catch(() => "");
                throw new Error(
                    `Ollama HTTP ${res.status}: ${errBody.slice(0, 200)}`
                );
            }

            const data = (await res.json()) as OllamaGenerateResponse;

            if (data.eval_count) {
                console.log(
                    `[OllamaClient] model=${request.model} tokens=${data.eval_count} ` +
                    `duration=${data.total_duration ? (data.total_duration / 1e9).toFixed(1) + "s" : "?"}`
                );
            }

            return data.response;
        } catch (err) {
            clearTimeout(timer);
            lastError = err as Error;

            const isTimeout = (err as Error).name === "AbortError";
            const tag = isTimeout ? "TIMEOUT" : "ERROR";

            console.warn(
                `[OllamaClient] ${tag} attempt ${attempt}/${MAX_RETRIES} model=${request.model}: ${(err as Error).message}`
            );

            if (attempt < MAX_RETRIES) {
                const delay = RETRY_BASE_MS * Math.pow(2, attempt - 1);
                await sleep(delay);
            }
        }
    }

    throw new Error(
        `[OllamaClient] All ${MAX_RETRIES} attempts failed for model=${request.model}: ${lastError?.message}`
    );
}

/**
 * Check if Ollama is reachable and return available models.
 */
export async function ollamaHealthCheck(): Promise<{
    ok: boolean;
    models: string[];
}> {
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5_000);

        const res = await fetch(`${BASE_URL}/api/tags`, {
            signal: controller.signal,
        });
        clearTimeout(timer);

        if (!res.ok) return { ok: false, models: [] };

        const data = (await res.json()) as { models?: OllamaModel[] };
        const models = (data.models || []).map((m) => m.name);
        return { ok: true, models };
    } catch {
        return { ok: false, models: [] };
    }
}

/**
 * Check if Ollama is reachable (simple boolean).
 */
export async function isOllamaOnline(): Promise<boolean> {
    const { ok } = await ollamaHealthCheck();
    return ok;
}

/**
 * List installed models.
 */
export async function listModels(): Promise<string[]> {
    const { models } = await ollamaHealthCheck();
    return models;
}

/* ---------- Helpers ---------- */

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Parse JSON from a text response that may contain extra text around the JSON.
 * Handles markdown code blocks, leading/trailing text, etc.
 */
export function extractJson<T = Record<string, unknown>>(text: string): T | null {
    // Try direct parse first
    try {
        return JSON.parse(text) as T;
    } catch {
        // continue
    }

    // Try extracting from markdown code block
    const codeBlockMatch = text.match(/```(?:json)?\s*\n?([\s\S]*?)\n?```/);
    if (codeBlockMatch) {
        try {
            return JSON.parse(codeBlockMatch[1].trim()) as T;
        } catch {
            // continue
        }
    }

    // Try extracting the first JSON object
    const jsonMatch = text.match(/\{[\s\S]*\}/);
    if (jsonMatch) {
        try {
            return JSON.parse(jsonMatch[0]) as T;
        } catch {
            // continue
        }
    }

    // Try extracting JSON array
    const arrayMatch = text.match(/\[[\s\S]*\]/);
    if (arrayMatch) {
        try {
            return JSON.parse(arrayMatch[0]) as T;
        } catch {
            // continue
        }
    }

    return null;
}
