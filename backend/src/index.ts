import express from "express";
import cors from "cors";
import multer from "multer";
import dotenv from "dotenv";
import { verifyConnection, closeDriver } from "./neo4j";
import { queryOllama, checkOllama, buildAnalysisPrompt } from "./ollama";
import {
    createEntity,
    createRelationship,
    getFullGraph,
    getFilteredGraph,
    getGraphSummary,
    getEntityRelationships,
    searchEntities,
    ensureFulltextIndex,
    getStats,
    findSimilarEntities,
} from "./graph.service";
import { importJson, importCsv, importSampleData } from "./import.service";
import { ensureIndexes } from "./graph.builder";

// Importers
import { importIbge } from "./importers/ibge.importer";
import { importCnpj, importCnpjLocal } from "./importers/cnpj.importer";
import { importTransparencia } from "./importers/transparencia.importer";
import { importTse } from "./importers/tse.importer";
import { importLicitacoes } from "./importers/licitacao.importer";
import { importEmendas } from "./importers/emendas.importer";
import { importSancoes } from "./importers/sancoes.importer";
import { importPortalTransparencia } from "./importers/portalTransparencia.importer";
import { importBeneficios } from "./importers/beneficios.importer";

// Job queue
import { getAllJobs, getJob } from "./job.queue";

// Datasets manager
import { getLocalDatasets, deleteLocalDataset } from "./datasets.service";

// Suspicious detection
import {
    detectAllSuspiciousPatterns,
    getSuspiciousEntities,
    analyzePatternWithAI,
} from "./analysis/suspicious.detector";

// Risk engine
import { analyzeEntityRisk, getEntityDetail } from "./analysis/risk.engine";

// Risk worker
import { startRiskWorker, stopRiskWorker, getWorkerStatus } from "./workers/risk.worker";

// Investigation services
import { expandNode, getEntityTimeline, getMapEntities, advancedSearch, getCityBeneficiaries } from "./investigation.service";

// AI service layer
import { aiService, ollamaHealthCheck, listModels } from "./ai";

dotenv.config();

const app = express();
const PORT = parseInt(process.env.PORT || "3001", 10);

// Set up disk storage for manual CSV/ZIP uploads
const diskStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        let folder = "data/temp";
        if (req.path.includes("licitacao")) folder = "data/licitacao";
        if (req.path.includes("emendas")) folder = "data/emendas";
        if (req.path.includes("sancoes")) folder = "data/sancoes";

        import("fs").then(fs => {
            fs.mkdirSync(folder, { recursive: true });
            cb(null, folder);
        });
    },
    filename: (req, file, cb) => {
        cb(null, file.originalname);
    }
});
const diskUpload = multer({ storage: diskStorage });
const upload = multer({ storage: multer.memoryStorage() });

app.use(cors());
app.use(express.json({ limit: "10mb" }));

/* ================================================================
   HEALTH
   ================================================================ */
app.get("/health", async (_req, res) => {
    const neo4jOk = await verifyConnection();
    const ollamaHealth = await ollamaHealthCheck();
    const worker = getWorkerStatus();
    res.json({
        status: "ok",
        neo4j: neo4jOk,
        ollama: ollamaHealth.ok,
        ollamaModels: ollamaHealth.models,
        riskWorker: worker,
    });
});

/* ================================================================
   ENTITIES
   ================================================================ */
app.post("/entity", async (req, res) => {
    try {
        const node = await createEntity(req.body);
        res.json(node);
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

/* ================================================================
   RELATIONSHIPS
   ================================================================ */
app.post("/relationship", async (req, res) => {
    try {
        const edge = await createRelationship(req.body);
        res.json(edge);
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

/* ================================================================
   BASIC IMPORT (JSON / CSV / Sample)
   ================================================================ */
app.post("/import/json", async (req, res) => {
    try {
        const result = await importJson(req.body);
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

app.post("/import/csv", upload.single("file"), async (req, res) => {
    try {
        if (!req.file) return res.status(400).json({ error: "No file uploaded" });
        const type = (req.query.type as string) === "relationships" ? "relationships" : "entities";
        const result = await importCsv(req.file.buffer.toString("utf-8"), type);
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

app.post("/import/sample", async (_req, res) => {
    try {
        const result = await importSampleData();
        res.json(result);
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

/* ================================================================
   BRAZILIAN DATA IMPORTERS
   ================================================================ */
app.post("/import/ibge", async (_req, res) => {
    try {
        const job = await importIbge();
        res.json({ jobId: job.id, message: "IBGE import started", job });
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

app.post("/import/cnpj", async (req, res) => {
    try {
        const { maxFiles, dataDir, skipDownload } = req.body || {};
        const job = importCnpj({ maxFiles, dataDir, skipDownload });
        const jobData = await Promise.race([
            job,
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 500)),
        ]).catch(() => null);

        if (jobData) {
            res.json({ jobId: jobData.id, message: "CNPJ import complete", job: jobData });
        } else {
            const jobs = getAllJobs();
            const latest = jobs.find((j) => j.source.includes("CNPJ"));
            res.json({ jobId: latest?.id, message: "CNPJ import started (running in background)", job: latest });
        }
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

app.post("/import/cnpj/local", async (req, res) => {
    try {
        const { dataDir } = req.body || {};
        const job = importCnpjLocal(dataDir);
        const jobData = await Promise.race([
            job,
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 500)),
        ]).catch(() => null);
        const jobs = getAllJobs();
        const latest = jobs.find((j) => j.source.includes("CNPJ"));
        res.json({ jobId: jobData?.id || latest?.id, message: "CNPJ local import started", job: jobData || latest });
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

app.post("/import/transparencia", async (req, res) => {
    try {
        const { year, month, dataDir, skipDownload, localFile } = req.body || {};
        const job = importTransparencia({ year, month, dataDir, skipDownload, localFile });
        const jobData = await Promise.race([
            job,
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 500)),
        ]).catch(() => null);
        const jobs = getAllJobs();
        const latest = jobs.find((j) => j.source.includes("Transparência"));
        res.json({ jobId: jobData?.id || latest?.id, message: "Transparência import started", job: jobData || latest });
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

app.post("/import/tse", async (req, res) => {
    try {
        const { year, dataDir, skipDownload, localFile } = req.body || {};
        const job = importTse({ year, dataDir, skipDownload, localFile });
        const jobData = await Promise.race([
            job,
            new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 500)),
        ]).catch(() => null);
        const jobs = getAllJobs();
        const latest = jobs.find((j) => j.source.includes("TSE"));
        res.json({ jobId: jobData?.id || latest?.id, message: "TSE import started", job: jobData || latest });
    } catch (err) {
        res.status(500).json({ error: (err as Error).message });
    }
});

app.post("/import/licitacao", diskUpload.single("file"), (req, res) => {
    try {
        const job = importLicitacoes();
        res.json({ jobId: job.id, message: "Licitações import started", job });
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.post("/import/emendas", diskUpload.single("file"), (req, res) => {
    try {
        const job = importEmendas();
        res.json({ jobId: job.id, message: "Emendas import started", job });
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.post("/import/sancoes", diskUpload.single("file"), (req, res) => {
    try {
        const job = importSancoes();
        res.json({ jobId: job.id, message: "Sanções import started", job });
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.post("/import/portal-transparencia", diskUpload.single("file"), (req, res) => {
    try {
        const job = importPortalTransparencia();
        res.json({ jobId: job.id, message: "Portal da Transparência import started", job });
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.post("/import/beneficios", diskUpload.single("file"), (req, res) => {
    try {
        const job = importBeneficios();
        res.json({ jobId: job.id, message: "Benefícios ao Cidadão import started", job });
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.get("/search/similar", async (req, res) => {
    try {
        const name = req.query.name as string;
        if (!name) return res.status(400).json({ error: "Query param 'name' is required" });
        const threshold = parseFloat(req.query.threshold as string) || 0.7;
        const limit = parseInt(req.query.limit as string) || 10;
        const results = await findSimilarEntities(name, threshold, limit);
        res.json(results);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.get("/search/city-beneficiaries", async (req, res) => {
    try {
        const city = req.query.city as string;
        if (!city) return res.status(400).json({ error: "Query param 'city' is required" });
        const limit = parseInt(req.query.limit as string) || 200;
        const result = await getCityBeneficiaries(city, limit);
        res.json(result);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   JOB STATUS
   ================================================================ */
app.get("/import/status", async (_req, res) => {
    try { res.json({ jobs: getAllJobs() }); }
    catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.get("/import/status/:id", async (req, res) => {
    try {
        const job = getJob(req.params.id);
        if (!job) return res.status(404).json({ error: "Job not found" });
        res.json(job);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   LOCAL DATASETS (Disk Management)
   ================================================================ */
app.get("/datasets", (_req, res) => {
    try {
        res.json(getLocalDatasets());
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.delete("/datasets/:id", (req, res) => {
    try {
        const result = deleteLocalDataset(req.params.id);
        res.json(result);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   GRAPH
   ================================================================ */
app.get("/graph", async (req, res) => {
    try {
        const type = req.query.type as string | undefined;
        const state = req.query.state as string | undefined;
        const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;
        const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : undefined;

        // If any filter is provided, use filtered graph; otherwise use legacy (capped)
        if (type || state || limit || offset) {
            res.json(await getFilteredGraph({ type, state, limit, offset }));
        } else {
            res.json(await getFullGraph());
        }
    }
    catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.get("/graph/summary", async (_req, res) => {
    try { res.json(await getGraphSummary()); }
    catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.get("/search", async (req, res) => {
    try {
        const q = (req.query.q as string) || "";
        const type = req.query.type as string | undefined;
        const minRisk = req.query.minRisk ? parseInt(req.query.minRisk as string, 10) : undefined;
        const maxRisk = req.query.maxRisk ? parseInt(req.query.maxRisk as string, 10) : undefined;
        const sortBy = (req.query.sortBy as "name" | "risk" | "connections") || undefined;
        const sortDir = (req.query.sortDir as "asc" | "desc") || undefined;
        const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : undefined;
        const offset = req.query.offset ? parseInt(req.query.offset as string, 10) : undefined;

        const data = await searchEntities({ query: q, type, minRisk, maxRisk, sortBy, sortDir, limit, offset });
        res.json(data);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.get("/stats", async (_req, res) => {
    try { res.json(await getStats()); }
    catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   INVESTIGATION — GRAPH EXPAND
   ================================================================ */
app.get("/graph/expand/:nodeId", async (req, res) => {
    try {
        const data = await expandNode(req.params.nodeId);
        if (!data) return res.status(404).json({ error: "Node not found" });
        res.json(data);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   INVESTIGATION — TIMELINE
   ================================================================ */
app.get("/entity/:id/timeline", async (req, res) => {
    try {
        const timeline = await getEntityTimeline(req.params.id);
        res.json(timeline);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   INVESTIGATION — ENTITY DETAIL
   ================================================================ */
app.get("/entity/:id/detail", async (req, res) => {
    try {
        const detail = await getEntityDetail(req.params.id);
        if (!detail) return res.status(404).json({ error: "Entity not found" });
        res.json(detail);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   INVESTIGATION — MAP
   ================================================================ */
app.get("/map/entities", async (_req, res) => {
    try { res.json(await getMapEntities()); }
    catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   AI ANALYSIS (legacy endpoint, kept for backward compatibility)
   ================================================================ */
app.post("/analyze", async (req, res) => {
    try {
        const { entity } = req.body;
        if (!entity) return res.status(400).json({ error: "Missing 'entity' field" });
        const relationships = await getEntityRelationships(entity);
        const prompt = buildAnalysisPrompt(entity, relationships);
        const rawResponse = await queryOllama(prompt);
        let analysis;
        try {
            const jsonMatch = rawResponse.match(/\{[\s\S]*\}/);
            analysis = jsonMatch ? JSON.parse(jsonMatch[0]) : { raw: rawResponse };
        } catch { analysis = { raw: rawResponse }; }
        res.json({ entity, relationships, analysis });
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   AI SERVICE — New structured AI endpoints
   ================================================================ */

// Full entity analysis with structured risk scoring
app.post("/ai/analyze", async (req, res) => {
    try {
        const { entity, relationships } = req.body;
        if (!entity) return res.status(400).json({ error: "Missing 'entity' field" });

        const result = await aiService.analyzeEntity(
            entity,
            relationships || []
        );
        res.json(result);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

// Entity matching / deduplication
app.post("/ai/match", async (req, res) => {
    try {
        const { entityA, entityB } = req.body;
        if (!entityA || !entityB) {
            return res.status(400).json({ error: "Missing 'entityA' and/or 'entityB' fields" });
        }
        const result = await aiService.matchEntities(entityA, entityB);
        res.json(result);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

// Natural language → Cypher query generation
app.post("/ai/cypher", async (req, res) => {
    try {
        const { request } = req.body;
        if (!request) return res.status(400).json({ error: "Missing 'request' field" });
        const result = await aiService.generateCypherQuery(request);
        res.json(result);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

// Entity normalization
app.post("/ai/normalize", async (req, res) => {
    try {
        const { entity } = req.body;
        if (!entity) return res.status(400).json({ error: "Missing 'entity' field" });
        const result = await aiService.normalizeEntity(entity);
        res.json(result);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

// Relationship analysis
app.post("/ai/relationship", async (req, res) => {
    try {
        const { from, to, relationType } = req.body;
        if (!from || !to || !relationType) {
            return res.status(400).json({ error: "Missing 'from', 'to', or 'relationType' fields" });
        }
        const result = await aiService.analyzeRelationship(from, to, relationType);
        res.json(result);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

// List available Ollama models
app.get("/ai/models", async (_req, res) => {
    try {
        const models = await listModels();
        const available = await aiService.isAvailable();
        res.json({ available, models });
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   RISK ANALYSIS
   ================================================================ */
app.post("/risk/analyze/:name", async (req, res) => {
    try {
        const result = await analyzeEntityRisk(req.params.name);
        res.json(result);
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.get("/risk/worker/status", async (_req, res) => {
    res.json(getWorkerStatus());
});

app.post("/risk/worker/start", async (_req, res) => {
    startRiskWorker();
    res.json({ message: "Risk worker started", ...getWorkerStatus() });
});

app.post("/risk/worker/stop", async (_req, res) => {
    stopRiskWorker();
    res.json({ message: "Risk worker stopped", ...getWorkerStatus() });
});

/* ================================================================
   SUSPICIOUS PATTERN DETECTION
   ================================================================ */
app.get("/suspicious", async (_req, res) => {
    try { res.json(await detectAllSuspiciousPatterns()); }
    catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.get("/suspicious/entities", async (req, res) => {
    try {
        const limit = parseInt((req.query.limit as string) || "20", 10);
        res.json(await getSuspiciousEntities(limit));
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

app.post("/suspicious/analyze", async (req, res) => {
    try {
        const { pattern } = req.body;
        if (!pattern) return res.status(400).json({ error: "Missing 'pattern' field" });
        res.json(await analyzePatternWithAI(pattern));
    } catch (err) { res.status(500).json({ error: (err as Error).message }); }
});

/* ================================================================
   START
   ================================================================ */
app.listen(PORT, async () => {
    console.log(`\n🛡️  antiCorruptIA Intelligence Platform on http://localhost:${PORT}`);
    const neo4jOk = await verifyConnection();
    if (neo4jOk) {
        await ensureIndexes();
        await ensureFulltextIndex();
        startRiskWorker(60_000); // Run risk worker every 60s
    }
    const ollamaHealth = await ollamaHealthCheck();
    if (ollamaHealth.ok) {
        console.log(`🤖 Ollama: connected ✓  Models: ${ollamaHealth.models.join(", ")}`);
    } else {
        console.log(`🤖 Ollama: not available (AI analysis disabled)`);
    }
    console.log(`📊 Intelligence API endpoints ready.\n`);
});

// Graceful shutdown
process.on("SIGINT", async () => {
    stopRiskWorker();
    await closeDriver();
    process.exit(0);
});
