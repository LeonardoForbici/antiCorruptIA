/**
 * In-memory job queue for tracking import progress.
 * Each job has a unique ID, status, and progress tracking.
 */

export interface JobProgress {
    id: string;
    source: string;
    status: "queued" | "downloading" | "extracting" | "processing" | "completed" | "failed";
    totalRecords: number;
    processedRecords: number;
    entitiesCreated: number;
    relationshipsCreated: number;
    errors: string[];
    startedAt: string;
    completedAt?: string;
    currentFile?: string;
    message?: string;
}

const jobs = new Map<string, JobProgress>();

let jobCounter = 0;

export function createJob(source: string): JobProgress {
    jobCounter++;
    const id = `job-${Date.now()}-${jobCounter}`;
    const job: JobProgress = {
        id,
        source,
        status: "queued",
        totalRecords: 0,
        processedRecords: 0,
        entitiesCreated: 0,
        relationshipsCreated: 0,
        errors: [],
        startedAt: new Date().toISOString(),
    };
    jobs.set(id, job);
    return job;
}

export function getJob(id: string): JobProgress | undefined {
    return jobs.get(id);
}

export function getAllJobs(): JobProgress[] {
    return Array.from(jobs.values()).sort(
        (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime()
    );
}

export function updateJob(id: string, updates: Partial<JobProgress>): JobProgress | undefined {
    const job = jobs.get(id);
    if (!job) return undefined;

    Object.assign(job, updates);

    // Cap errors array at 100 to prevent memory issues
    if (job.errors.length > 100) {
        job.errors = job.errors.slice(-100);
    }

    return job;
}

export function addJobError(id: string, error: string): void {
    const job = jobs.get(id);
    if (job) {
        job.errors.push(error);
        if (job.errors.length > 100) {
            job.errors = job.errors.slice(-100);
        }
    }
}

export function completeJob(id: string, message?: string): void {
    updateJob(id, {
        status: "completed",
        completedAt: new Date().toISOString(),
        message: message || "Import completed successfully",
    });
}

export function failJob(id: string, error: string): void {
    updateJob(id, {
        status: "failed",
        completedAt: new Date().toISOString(),
        message: error,
    });
}

export function deleteJob(id: string): boolean {
    return jobs.delete(id);
}

export function clearCompletedJobs(): number {
    let count = 0;
    for (const [id, job] of jobs.entries()) {
        if (job.status === "completed" || job.status === "failed") {
            jobs.delete(id);
            count++;
        }
    }
    return count;
}
