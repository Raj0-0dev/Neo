# Neo — Multi-Workspace Hybrid RAG & Enterprise Investigation Platform

**Neo** is a full-stack MERN + Hybrid RAG + Read-Only SQL/Log investigation platform built for high-precision, auditable enterprise Q&A. Every factual claim is backed by clickable, deterministically verified cross-source citations (`[DOC]`, `[SQL]`, `[LOG]`, `[EMAIL]`, `[SLACK]`) and audited at the claim level.

It ships with two complementary modes:
- **Domain-Adapted Flagship Workspace (`MWI Enterprise Investigation`):** Pre-tuned for Media Wave Interactive (`mwi_dataset/`) across 30+ documents, 200 emails + attachments, 650 Slack messages, 48,000 log/CSV lines, and an 11-table relational SQLite database.
- **Custom RAG Workspaces (`+ New Project`):** Isolated workspaces where users upload `.pdf`, `.docx`, `.md`, `.txt`, `.log`, `.json`, and `.csv` files—automatically chunked, embedded into MongoDB Atlas, and inspected for dynamic SQL querying.

---

## Key Capabilities

1. **Hybrid Retrieval + Second-Stage LLM Reranking (`hybridSearch.js`, `reranker.js`)**
   - Combines **MongoDB Atlas `$vectorSearch`** (with automatic in-process exact cosine similarity fallback for local MongoDB) and **SQLite FTS5 / MongoDB `$text` + exact `entity_ids` matching**.
   - Fuses top-20 vector and keyword hits via **Reciprocal Rank Fusion (`RRF_K = 60`)** + exact-ID boost (`+0.02`) + Indian-comma number normalization (`8,00,000` ↔ `800000`).
   - Re-scores top-20 RRF candidates using `LLM_FAST_MODEL` (8s timeout + automatic RRF fallback) and records rank promotions in the trace.

2. **Adaptive Fast-Path vs. Deep-Investigation Router (`agentLoop.js`, `preflight.js`, `rewriter.js`)**
   - `<1ms` regex preflight pre-fetches explicit entities (`EMP-`, `CR-`, `AG-`, `INC-`, `EM-`, `SL-`, IPv4) in parallel with query rewriting (coreference resolution, glossary expansion, IST → UTC normalization).
   - Simple single-hop lookups route down a **1-hop Fast Path**; multi-hop, aggregation, comparison, and audit questions enter an iterative tool loop (`MAX_ITERATIONS = 6`).

3. **Read-Only Structured SQL & Log Tools (`sqlTool.js`, `logTool.js`, `bundleTools.js`, `projectSqlTool.js`)**
   - Read-only SQLite sandbox (`PRAGMA query_only = ON`, `SELECT`/`WITH` validation, `LIMIT + 1` pagination, `12,000`-char budget) over `mwi_enterprise.db` with `analytics_logs.db` attached as `logs.*`.
   - For custom projects, uploaded `.csv` files are persisted in MongoDB and hydrated on demand into per-project SQLite tables with dynamic `PRAGMA table_info`, sample rows, and distinct-value schema inspection.

4. **Dual-Layer Verification (`verifier.js`, `groundingPrompt.js`)**
   - **Deterministic Verifier (`<10ms`):** Audits 100% of citation tags against `turnEvidenceCorpus`, verifies entity IDs/IPs, checks numbers, scans hedge phrases, and triggers 1 targeted repair pass if a citation tag is fabricated.
   - **Semantic Claim Auditor (NLI):** Verifies factual entailment per claim against turn evidence and surfaces `✓ / ✗` claim breakdowns in the UI.

5. **Interactive Investigation Studio (`client/src/`)**
   - Dark-mode React + Tailwind v4 UI with live SSE streaming, abort, and one-click **Retry** on errors.
   - **Evidence Map (`Graph` & `Silo Flow` views):** Visualizes cross-source evidence links and clickable **Key Entities** for follow-up investigations.
   - **Citation Drawer:** Displays source Markdown tables, formatted prose, and `<mark>` term highlighting with auto-scroll.
   - **Project Switcher & File Manager:** Create isolated workspaces, upload/delete files (`sha256` deduplication), and enforce upload-before-query on empty custom projects.

---

## System Architecture

```mermaid
flowchart TD
    UI["React + Vite + Tailwind UI<br/>(Sidebar, ChatWindow, EvidenceMap, CitationDrawer, ProjectFilesModal)"]
    API["Express API + SSE Stream<br/>(/api/chat, /api/projects, /api/conversations, /api/evidence)"]
    ORCH["Adaptive Orchestrator<br/>(Preflight, Rewriter, Fast/Deep Router, AgentLoop, ContextPacker)"]
    RET["Hybrid Retrieval Engine<br/>(MongoDB $vectorSearch + FTS5/$text + RRF + LLM Reranker)"]
    TOOLS["Read-Only SQL & Log Tools<br/>(mwi_enterprise.db, analytics_logs.db, Dynamic project tables.db)"]
    VER["Dual-Layer Verifier<br/>(Deterministic <10ms Audit + Semantic NLI Claim Check)"]
    MONGO["MongoDB Atlas<br/>(KnowledgeChunks + Vectors, Projects, ProjectFiles, Conversations, Messages)"]

    UI <-->|HTTP / SSE| API
    API --> ORCH
    API <--> MONGO
    ORCH --> RET
    ORCH --> TOOLS
    ORCH --> VER
    RET <--> MONGO
    TOOLS <--> MONGO
```

---

## Measured Evaluation Results (`eval.js`)

Evaluated across **12 ground-truth MWI investigation cases** covering policy rules, SLAs, cross-source incidents (`INC-2026-008`, `INC-2026-020`), email attachments (`EM-0018` / `CR-512`), Indian-comma payouts (`EM-0070` / `CR-601` / `8,00,000`), SQL aggregations, cross-DB log counts (`PG_ERR_4092`), temporal `role_permissions`, `cloud_acl_audit.json`, and negative abstention checks:

| Metric | Score |
| :--- | :--- |
| **Retrieval Recall** | **11 / 12 (91.7%)** |
| **Citation & Faithfulness Accuracy** | **12 / 12 (100.0%)** |
| **Grounding Tier (`HIGH 100`)** | **12 / 12** |

---

## Tech Stack

- **Frontend:** React 19, Vite 6, Tailwind CSS v4, `react-markdown`, `remark-gfm`, `lucide-react`
- **Backend:** Node.js ESM, Express, Mongoose (MongoDB / Atlas Vector Search), `better-sqlite3`, `@google/genai`, `pdfjs-dist`, `mammoth`, `csv-parse`, `zod`, `helmet`, `express-rate-limit`

---

## Local Setup & Running

### 1. Prerequisites
- Node.js v20+ / v22 LTS
- MongoDB (local instance or MongoDB Atlas free **M0** cluster)
- Google Gemini API key (`GEMINI_API_KEY`)
- `mwi_dataset/` placed at the repository root

### 2. Install Dependencies
```bash
cd server && npm install
cd ../client && npm install
```

### 3. Configure Environment
Copy `server/.env.example` to `server/.env`:
```env
PORT=5000
NODE_ENV=development
CLIENT_ORIGIN=http://localhost:5173
MONGODB_URI=mongodb://127.0.0.1:27017/mwi_rag
GEMINI_API_KEY=your_gemini_api_key_here
LLM_FAST_MODEL=gemini-2.5-flash
LLM_REASONING_MODEL=gemini-2.5-flash
EMBEDDING_MODEL=gemini-embedding-001
DATASET_DIR=../mwi_dataset
DATA_STORE_DIR=../data_store
```

### 4. Ingest Dataset into MongoDB & Build Local Log Index
```bash
cd server
npm run ingest
```

### 5. Start Development Servers
Terminal 1 (API on `:5000`):
```bash
cd server
npm run dev
```

Terminal 2 (UI on `:5173`):
```bash
cd client
npm run dev
```

Open `http://localhost:5173`.

---

## Production Deployment

Neo is configured for single-service production deployment (`NODE_ENV=production` serves `client/dist/` directly from Express with `trust proxy` and `X-Accel-Buffering: no` for SSE).

1. **MongoDB Atlas Vector Search:**
   - Set `MONGODB_URI` to your MongoDB Atlas connection string.
   - Run `cd server && npm run ingest` once to populate `knowledgechunks`.
   - Create a Vector Search Index named **`vector_index`** on `knowledgechunks`:
     ```json
     {
       "fields": [
         { "type": "vector", "path": "vector", "numDimensions": 3072, "similarity": "cosine" },
         { "type": "filter", "path": "projectId" },
         { "type": "filter", "path": "source_type" },
         { "type": "filter", "path": "timestamp_utc" }
       ]
     }
     ```
2. **Application Server:**
   - **Build Command:** `cd client && npm install && npm run build && cd ../server && npm install`
   - **Start Command:** `cd server && npm start`
   - **Environment Variables:** `NODE_ENV=production`, `MONGODB_URI`, `GEMINI_API_KEY`, `LLM_FAST_MODEL`, `LLM_REASONING_MODEL`, `EMBEDDING_MODEL`, `DATASET_DIR=../mwi_dataset`, `DATA_STORE_DIR=../data_store`
   - On startup, Express automatically builds `analytics_logs.db` from `mwi_dataset/` if not yet present on disk.

---

## API Reference

- `GET /api/health` — MongoDB & SQLite readiness check
- `POST /api/chat` — SSE stream (`meta`, `status`, `token`, `done`, `error`) scoped by `projectId` with `AbortController`
- `GET /api/conversations?projectId=...` & `GET/DELETE /api/conversations/:id` — Project-scoped conversation history
- `GET/POST /api/projects` & `DELETE /api/projects/:projectId` — Multi-project workspace management
- `GET/POST /api/projects/:projectId/files` & `DELETE /api/projects/:projectId/files/:fileId` — Incremental upload & file management
- `GET /api/evidence?type=...&ref=...` — Evidence drill-down (`DOC`, `EMAIL`, `SLACK`, `SQL`, `LOG`)

---

## Known Issues & Limitations

- **Supported File Formats & Payload Cap:** Custom workspace uploads support `.pdf`, `.docx`, `.md`, `.txt`, `.log`, `.json`, and `.csv` (up to `10` files per batch and a `25 MB` JSON payload limit).
- **Selectable PDF Text Only:** PDF parsing extracts embedded text layers via `pdfjs-dist`; scanned image-only PDFs without a text layer are not OCR-parsed yet.
- **Ephemeral Container Restarts:** On stateless hosts without persistent local disks, `analytics_logs.db` is rebuilt from `mwi_dataset/` on startup and uploaded CSV SQLite tables are re-hydrated on demand from MongoDB.

---

## Future Enhancements

- **Authentication & RBAC:** JWT/session authentication scoping workspaces, chat history, and enterprise SQL/log access by user role.
- **OCR & Multimodal PDF Ingestion:** OCR/vision extraction for scanned PDFs, receipts, and embedded charts.
- **Embedding & Query Caching:** LRU/Redis caching for frequent query embeddings and hybrid search results to reduce latency and API quota usage.
- **Automated CI Regression Suite:** Unified `node --test` / Vitest + Playwright E2E tests with deterministic LLM stubs.

---

## Team

- **Harsh Rajput** — Lead Full Stack & AI Developer ([Raj0-0dev](https://github.com/Raj0-0dev))

---

## License

This project is licensed under the **MIT License**.
