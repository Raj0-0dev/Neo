# Neo — MWI Enterprise Investigation RAG Chatbot

**Neo** is a MERN + Agentic Hybrid RAG + Read-Only SQL/Logs investigation assistant built for **Media Wave Interactive Pvt. Ltd. (`mwi_dataset/`)**. Every factual claim is backed by clickable, deterministically verified cross-source citations (`[DOC]`, `[SQL]`, `[LOG]`, `[EMAIL]`, `[SLACK]`).

---

## Architecture Overview

Neo uses a **3-Engine Agentic Hybrid RAG** pipeline:

1. **Engine 1 — Hybrid Knowledge Search (`search_knowledge`):**
   * **580 chunks** across 30 documents (`.pdf`, `.docx`, `.md`, `.txt`), 200 emails (+ inlined attachments), and 650 enriched Slack messages.
   * Embedded locally with **LanceDB** (`data_store/lancedb/`) + mirrored in **SQLite FTS5** (`knowledge_fts` in `data_store/analytics_logs.db`), fused via **Reciprocal Rank Fusion (RRF)** (`1 / (60 + rank)`) + exact-ID boost (`+0.02`).
   * Includes Indian-comma number normalization (`8,00,000` ↔ `800000`) and `glossary.json` acronym expansion.

2. **Engine 2 — Read-Only SQL Sandbox (`query_enterprise_db`):**
   * Read-only SQLite connection (`PRAGMA query_only = ON`) to `mwi_enterprise.db` (11 tables) with `data_store/analytics_logs.db` attached as `logs.*` for cross-DB joins (`transactions.txn_id = logs.payment_gateway_log.txn_id`).
   * Enforces `SELECT`/`WITH` validation, `LIMIT + 1` overflow detection (`total_matching_rows`, `truncated`, `next_offset`), and a `12,000`-char cap.

3. **Engine 3 — Log Search & Investigation Bundles (`search_logs`, `get_log_context`, `get_entity_profile`, `get_incident_bundle`, `get_thread`, `get_doc_page`):**
   * Indexes all **48,000** log/CSV/JSONL lines with exact 1-indexed `line_number` citations and ±10 line context lookup.
   * Automatic SQL → Hybrid Search & Logs fallback when entities are absent from SQLite.

4. **Orchestrator & Deterministic Verification:**
   * `<1ms` regex preflight + `gemini-2.5-flash` query rewriting (coreference, glossary expansion, IST→UTC) + parallel Step 1 baseline + `Promise.all` tool loop (`MAX_ITERATIONS = 6`) + `5,500`-token context packer.
   * `<10ms` deterministic post-stream verifier auditing 100% of citation tags, entity IDs/IPs, Indian-comma numbers, and unquoted hedge phrases, with 1 targeted repair pass only if a citation tag is fabricated.

---

## Measured Evaluation Results (`eval.js`)

Evaluated across **12 ground-truth cases** covering policy rules, SLAs, cross-source incidents (`INC-2026-008`, `INC-2026-020`), email attachments (`EM-0018` / `CR-512`), Indian-comma payouts (`EM-0070` / `CR-601` / `8,00,000`), SQL aggregations, cross-DB log counts (`PG_ERR_4092`), temporal `role_permissions`, `cloud_acl_audit.json`, and negative abstention tests:

| Metric | Score |
| :--- | :--- |
| **Retrieval Recall** | **11 / 12 (91.7%)** |
| **Citation & Faithfulness Accuracy** | **12 / 12 (100.0%)** |
| **Grounding Tier (`HIGH 100`)** | **12 / 12** |

---

## Tech Stack

* **Frontend:** React 19 (Vite), Tailwind CSS v4, `react-markdown`, `remark-gfm`, `lucide-react`
* **Backend:** Node.js ESM, Express, Mongoose (MongoDB), `better-sqlite3`, `@lancedb/lancedb`, `@google/genai`, `pdfjs-dist`, `mammoth`, `csv-parse`, `zod`, `helmet`, `express-rate-limit`

---

## Setup & Running Locally

### 1. Prerequisites
* Node.js v20+ / v22 LTS
* MongoDB (local or Atlas URI)
* Gemini API key (`GEMINI_API_KEY`)
* `mwi_dataset/` placed at the repository root

### 2. Install Dependencies
```bash
cd server && npm install
cd ../client && npm install
```

### 3. Configure Environment
Copy `server/.env.example` to `server/.env` and set:
```env
PORT=5000
CLIENT_ORIGIN=http://localhost:5173
MONGODB_URI=mongodb://127.0.0.1:27017/mwi_rag
GEMINI_API_KEY=your_gemini_api_key_here
LLM_FAST_MODEL=gemini-2.5-flash
LLM_REASONING_MODEL=gemini-2.5-flash
EMBEDDING_MODEL=gemini-embedding-001
DATASET_DIR=../mwi_dataset
DATA_STORE_DIR=../data_store
```

### 4. Build Local Indexes (`data_store/`)
```bash
cd server
npm run ingest
```

### 5. Start Backend & Frontend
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

Open `http://localhost:5173` in your browser.

---

## API Endpoints

* `GET /api/health` — MongoDB + SQLite readiness check
* `POST /api/chat` — SSE stream (`meta`, `status`, `token`, `done`, `error`) with `AbortController`
* `GET /api/conversations` & `GET/DELETE /api/conversations/:id` — Conversation history
* `GET /api/evidence?type=...&ref=...` — Live evidence drill-down (`DOC`, `EMAIL`, `SLACK`, `SQL`, `LOG`)
* `POST /api/feedback` — User thumbs up/down + issue category
* `GET /api/monitor` — Live grounding distribution, citation coverage, and feedback aggregates
