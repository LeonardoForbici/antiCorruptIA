/**
 * Shared download utility for data importers.
 * Provides file size display, ETA estimation, and progress reporting.
 */

import { existsSync } from "fs";
import { writeFile } from "fs/promises";
import { execSync } from "child_process";
import { updateJob } from "../job.queue";

/* ---------- Types ---------- */

export interface DownloadOptions {
    /** URL to download from */
    url: string;
    /** Local file path to save to */
    destPath: string;
    /** Job ID for progress updates */
    jobId?: string;
    /** HTTP headers to send */
    headers?: Record<string, string>;
    /** Timeout in ms (default: 5 min) */
    timeoutMs?: number;
    /** Label for log messages, e.g. "CNPJ", "Transparência" */
    label?: string;
    /** Skip download if file already exists */
    skipIfExists?: boolean;
}

export interface DownloadResult {
    /** Whether the file was actually downloaded (false if skipped) */
    downloaded: boolean;
    /** File size in bytes (0 if unknown) */
    sizeBytes: number;
    /** Human-readable file size */
    sizeFormatted: string;
    /** Duration in ms */
    durationMs: number;
    /** File path */
    path: string;
}

/* ---------- Helpers ---------- */

export function formatBytes(bytes: number): string {
    if (bytes === 0) return "tamanho desconhecido";
    const units = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    const val = bytes / Math.pow(1024, i);
    return `${val.toFixed(1)} ${units[i]}`;
}

export function estimateTime(bytes: number, speedBps?: number): string {
    if (bytes === 0) return "tempo desconhecido";
    // Assume average download speed if not provided
    // Default: 2 MB/s (conservative for Brazilian internet)
    const speed = speedBps || 2 * 1024 * 1024;
    const seconds = Math.ceil(bytes / speed);

    if (seconds < 60) return `~${seconds}s`;
    if (seconds < 3600) return `~${Math.ceil(seconds / 60)} min`;
    const hours = Math.floor(seconds / 3600);
    const mins = Math.ceil((seconds % 3600) / 60);
    return `~${hours}h ${mins}min`;
}

/* ---------- Main Download Function ---------- */

/**
 * Downloads a file with progress information.
 * 
 * Flow:
 * 1. HEAD request → get file size
 * 2. Log size + estimated time
 * 3. Update job progress
 * 4. GET request → download
 * 5. Save to disk
 */
export async function downloadWithProgress(options: DownloadOptions): Promise<DownloadResult> {
    const {
        url,
        destPath,
        jobId,
        headers = {},
        timeoutMs = 300_000,
        label = "Download",
        skipIfExists = true,
    } = options;

    // Check if file already exists
    if (skipIfExists && existsSync(destPath)) {
        const { statSync } = await import("fs");
        const stat = statSync(destPath);
        const size = stat.size;
        const sizeStr = formatBytes(size);
        console.log(`[${label}] ✓ Arquivo já existe: ${destPath} (${sizeStr})`);

        if (jobId) {
            updateJob(jobId, {
                message: `Arquivo já existe (${sizeStr}) — pulando download`,
            });
        }

        return {
            downloaded: false,
            sizeBytes: size,
            sizeFormatted: sizeStr,
            durationMs: 0,
            path: destPath,
        };
    }

    // Step 1: HEAD request to get file size
    let fileSize = 0;
    let sizeStr = "tamanho desconhecido";
    let etaStr = "";

    try {
        const headRes = await fetch(url, {
            method: "HEAD",
            headers,
            signal: AbortSignal.timeout(15_000),
        });

        if (headRes.ok) {
            const contentLength = headRes.headers.get("content-length");
            if (contentLength) {
                fileSize = parseInt(contentLength, 10);
                sizeStr = formatBytes(fileSize);
                etaStr = estimateTime(fileSize);
            }
        }
    } catch {
        // HEAD request failed — continue anyway, we'll get size after download
    }

    // Step 2: Log and update job with size/ETA info
    const progressMsg = fileSize > 0
        ? `📥 Baixando (${sizeStr}, ${etaStr})...`
        : `📥 Baixando...`;

    console.log(`[${label}] ${progressMsg} ${url}`);

    if (jobId) {
        updateJob(jobId, {
            status: "downloading",
            message: progressMsg,
        });
    }

    // Step 3: Download the file
    const startTime = Date.now();

    let res;
    let fallbackUsed = false;
    try {
        res = await fetch(url, {
            headers,
            signal: AbortSignal.timeout(timeoutMs),
        });

        if (!res.ok) {
            throw new Error(`HTTP ${res.status}`);
        }
    } catch (err) {
        // Fallback to CURL if Node's fetch is blocked (e.g. WAF, 403 Forbidden, SSL issues)
        console.warn(`[${label}] Fetch HTTP failed (${(err as Error).message}), attempting curl fallback...`);
        fallbackUsed = true;

        try {
            const curlHeaders = Object.entries(headers)
                .map(([k, v]) => `-H "${k}: ${v}"`)
                .join(" ");

            // Execute curl synchronously
            execSync(`curl --location --fail --silent --show-error ${curlHeaders} -o "${destPath}" "${url}"`, { stdio: "pipe" });

            // Verify if curl actually downloaded something valid
            const { statSync } = await import("fs");
            const stat = statSync(destPath);
            if (stat.size < 1000) {
                // Too small, probably an HTML error page
                const content = await import("fs/promises").then(fs => fs.readFile(destPath, "utf-8"));
                if (content.toLowerCase().includes("<html")) {
                    throw new Error("Curl fallback returned an HTML error page instead of ZIP");
                }
            }
        } catch (curlErr) {
            throw new Error(`Download falhou no fetch e no curl fallback: ${(curlErr as Error).message}`);
        }
    }

    // If fetch succeeded, save the buffer
    let buffer: Buffer | null = null;
    if (!fallbackUsed && res) {
        // Get actual size from response if HEAD didn't work
        if (fileSize === 0) {
            const cl = res.headers.get("content-length");
            if (cl) {
                fileSize = parseInt(cl, 10);
                sizeStr = formatBytes(fileSize);
            }
        }

        buffer = Buffer.from(await res.arrayBuffer());
        await writeFile(destPath, buffer);
    }

    const durationMs = Date.now() - startTime;
    const durationStr = formatDuration(durationMs);

    // Calculate actual speed
    let actualSize = 0;
    if (buffer) {
        actualSize = buffer.length;
    } else {
        const { statSync } = await import("fs");
        actualSize = statSync(destPath).size;
    }

    if (actualSize > 0 && fileSize === 0) {
        fileSize = actualSize;
        sizeStr = formatBytes(actualSize);
    }

    const speedMBs = actualSize > 0
        ? (actualSize / 1024 / 1024 / (durationMs / 1000)).toFixed(1)
        : "?";

    console.log(`[${label}] ✓ Download concluído: ${sizeStr} em ${durationStr} (${speedMBs} MB/s)`);

    if (jobId) {
        updateJob(jobId, {
            message: `✓ Download concluído: ${sizeStr} em ${durationStr}`,
        });
    }

    return {
        downloaded: true,
        sizeBytes: fileSize,
        sizeFormatted: sizeStr,
        durationMs,
        path: destPath,
    };
}

function formatDuration(ms: number): string {
    const seconds = Math.floor(ms / 1000);
    if (seconds < 60) return `${seconds}s`;
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins < 60) return `${mins}min ${secs}s`;
    const hours = Math.floor(mins / 60);
    return `${hours}h ${mins % 60}min`;
}

/* ---------- Probe File Size (for UI pre-display) ---------- */

/**
 * Quick probe to get the file size without downloading.
 * Useful for showing the user what they're About to download.
 */
export async function probeFileSize(
    url: string,
    headers?: Record<string, string>
): Promise<{ size: number; formatted: string; eta: string }> {
    try {
        const res = await fetch(url, {
            method: "HEAD",
            headers,
            signal: AbortSignal.timeout(10_000),
        });

        const cl = res.headers.get("content-length");
        if (cl) {
            const size = parseInt(cl, 10);
            return {
                size,
                formatted: formatBytes(size),
                eta: estimateTime(size),
            };
        }
    } catch {
        // Probe failed
    }

    return { size: 0, formatted: "desconhecido", eta: "desconhecido" };
}
