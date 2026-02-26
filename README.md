# 🛡️ AntiCorruptIA

**Plataforma de Análise de Integridade Pública com IA Local**

Open-source corruption and relationship analysis platform that runs 100% locally on Windows using Neo4j, Ollama, and React.

---

## ✨ Features

- 📊 **Graph Database** — Neo4j for storing entities and complex relationships
- 🤖 **Local AI** — Ollama (LLaMA 3.1) for risk analysis, no external APIs
- 🔗 **Interactive Graph** — Cytoscape.js visualization with zoom, pan, and selection
- 📥 **Data Import** — JSON and CSV import with sample corruption dataset
- 🔍 **Entity Search** — Search and manage entities and relationships
- ⚠️ **Risk Detection** — AI-powered integrity risk scoring with red flags and recommendations
- 🔒 **100% Local** — All data stays on your machine

---

## 🏗️ Architecture

```
antiCorruptIA/
├── backend/          # Node.js + Express + TypeScript
│   └── src/
│       ├── index.ts           # Express server with all endpoints
│       ├── neo4j.ts           # Neo4j driver connection
│       ├── ollama.ts          # Ollama AI integration
│       ├── graph.service.ts   # Entity & relationship CRUD
│       └── import.service.ts  # JSON/CSV import + sample data
├── frontend/         # React + Vite + TailwindCSS
│   └── src/
│       ├── App.tsx                  # Main app shell
│       ├── types/index.ts           # Shared TypeScript types
│       ├── services/api.ts          # Axios API client
│       └── components/
│           ├── Sidebar.tsx          # Navigation + health indicators
│           ├── Dashboard.tsx        # Stats overview
│           ├── GraphView.tsx        # Cytoscape.js graph visualization
│           ├── EntityPanel.tsx      # Search + create entities
│           ├── ImportPanel.tsx      # JSON/CSV data import
│           └── AnalysisPanel.tsx    # AI risk analysis display
└── docker-compose.yml  # Neo4j + Ollama containers
```

---

## 📋 Prerequisites

- **Node.js** 18+ — [https://nodejs.org](https://nodejs.org)
- **Neo4j Community Edition** — via Docker or [https://neo4j.com/download](https://neo4j.com/download)
- **Ollama** — [https://ollama.ai](https://ollama.ai)
- **Docker** (optional) — for running Neo4j and Ollama via containers

---

## 🚀 Quick Start (Windows PowerShell)

### 1. Start Neo4j & Ollama

**Option A — Docker (recommended):**
```powershell
docker compose up -d
docker exec anticorruptia-ollama ollama pull llama3.1
```

**Option B — Native install:**
```powershell
# Start Neo4j (if installed natively)
# Start Ollama and pull model:
ollama pull llama3.1
```

### 2. Install & Run Backend

```powershell
cd backend
npm install
npm run dev
```

Backend runs on `http://localhost:3001`

### 3. Install & Run Frontend

```powershell
cd frontend
npm install
npm run dev
```

Frontend runs on `http://localhost:5173`

### 4. Open in Browser

Navigate to [http://localhost:5173](http://localhost:5173)

---

## 🔌 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Check Neo4j and Ollama status |
| POST | `/entity` | Create a new entity |
| POST | `/relationship` | Create a relationship |
| POST | `/import/json` | Import entities and relationships from JSON |
| POST | `/import/csv?type=entities` | Import entities from CSV |
| POST | `/import/csv?type=relationships` | Import relationships from CSV |
| POST | `/import/sample` | Load sample corruption dataset |
| GET | `/graph` | Get full graph (nodes + edges) |
| GET | `/search?q=query` | Search entities by name |
| GET | `/stats` | Get entity/relationship counts |
| POST | `/analyze` | AI analysis of entity relationships |

---

## 📊 Neo4j Graph Model

**Node Labels:** `Entity` (with `type` property: PESSOA, EMPRESA, ORGAO_PUBLICO, CARGO)

**Relationship Types:**
- `CHEFIA` — heads an organization
- `DIRIGE` — directs
- `CONTRATOU` — contracted
- `SOCIA/SOCIO` — partner/shareholder
- `PARENTE` — family relation
- `DOACAO_CAMPANHA` — campaign donation
- `EX_FUNCIONARIA/EX_FUNCIONARIO` — former employee
- `SUBORDINADA_A` — subordinate to

---

## 🤖 AI Analysis

The system sends entity relationships to Ollama (LLaMA 3.1) with a structured prompt asking for:

- **Risk Score** (0-100)
- **Risk Level** (BAIXO, MÉDIO, ALTO, CRÍTICO)
- **Summary** of findings
- **Red Flags** — suspicious patterns detected
- **Recommendations** — suggested actions

---

## ⚙️ Environment Variables

Copy `.env.example` to `backend/.env`:

```
NEO4J_URI=bolt://localhost:7687
NEO4J_USER=neo4j
NEO4J_PASSWORD=anticorruptia123
OLLAMA_BASE_URL=http://localhost:11434
OLLAMA_MODEL=llama3.1
PORT=3001
```

---

## 📄 License

MIT — Open source, free to use and modify.
