# MWI Enterprise Investigation RAG Chatbot — Version 1 Master Implementation Plan

> **Purpose of this file:** Self-contained blueprint for building the **MERN + Hybrid RAG + Read-Only SQL/Logs** chatbot over `mwi_dataset/`. Any fresh chat reading this file has 100% of the architecture, dataset quirks, anti-hallucination rules, Git workflow, and commit-by-commit implementation steps.

---

## 1. Verified Dataset Profile (`mwi_dataset/`)

* **Company & Scope:** Media Wave Interactive Pvt. Ltd. (`mwi.in`), Indian live-streaming platform. Strict **UTC** (`YYYY-MM-DDTHH:MM:SSZ`) across all sources; currency **INR (`₹`)**; data window `2026-07-01T00:00:00Z` to `2026-11-25T23:59:59Z`.
* **Documents (`mwi_dataset/documents/`) — 30 files:**
  * **20 `.pdf` files** totaling **63 pages** (verified: 100% extractable text, **0 empty/scanned pages** — no OCR needed).
  * **5 `.docx` files**, **3 `.md` files**, **2 `.txt` files**.
* **Emails (`mwi_dataset/emails/`) — 200 emails + 2 external attachments:**
  * `emails.json`: 200 email objects (`email_id`, `thread_id`, `timestamp_utc`, `sender`, `recipients`, `cc`, `subject`, `body`, `attachments`).
  * `attachments/`: `dmca_notice_apex_audio_vortex.txt` (linked to `EM-0018`) and `hdfc_fraud_alert_nov17.txt` (linked to `EM-0070`).
* **Slack (`mwi_dataset/slack/`) — 650 messages:**
  * `channels.json`: 7 channels (`CH-01` `#general`, `CH-02` `#infra-alerts`, `CH-03` `#eng-staging`, `CH-04` `#trust-and-safety`, `CH-05` `#mod-ops`, `CH-06` `#creator-partnerships`, `CH-07` `#incident-response`).
  * `users.json`: 60 users (`user_id`, `emp_id`, `name`, `display_name`, `role`, `department`, `email`).
  * `messages.json`: 650 messages (`message_id`, `channel_id`, `channel_name`, `thread_ts`, `is_thread_reply`, `user_id`, `emp_id`, `timestamp_utc`, `text`).
* **SQLite Database (`mwi_dataset/database/mwi_enterprise.db`) — 11 tables:**
  * `employees` (60), `role_permissions` (120), `agencies` (12), `creators` (120), `channel_status` (120), `dmca_strikes` (25), `projects` (15), `transactions` (2,500), `payouts` (300), `fraud_overrides` (15), `incidents` (12).
  * Verified enums:
    * `creators.tier`: `'Partner' | 'Affiliate' | 'Standard'`
    * `creators.kyc_status`: `'VERIFIED' | 'PENDING' | 'REJECTED'`
    * `payouts.status`: `'PAID' | 'FROZEN' | 'PENDING'`
    * `transactions.status`: `'COMPLETED' | 'FAILED_REVERSAL' | 'REFUNDED'`
    * `transactions.item_type`: `'SUBSCRIPTION' | 'SUPER_CROWN' | 'MWI_GEMS'`
    * `dmca_strikes.status`: `'ACTIVE' | 'RESOLVED' | 'APPEALED'`
    * `incidents.severity`: `'SEV-1' | 'SEV-2' | 'SEV-3'`
    * `projects.status`: `'COMPLETED' | 'ACTIVE' | 'DELAYED'`
* **Logs & CSVs (`mwi_dataset/logs/`) — ~48,000 lines total:**
  * `auth_access.log` (5,000 lines) — mixed `[AUTH] key=val` + syslog (`vpn-gw-01`, `pam_unix`, `sshd`).
  * `moderation_audit.log` (5,000 lines) — mixed `[AUDIT] key=val` + `[INFO]` classifier/worker prose.
  * `rtmp_ingest.log` (10,000 lines) — mixed `[INFO] key=val` + `hls-packager` / `kernel` prose.
  * `cloud_acl_audit.json` (8,000 JSON-lines; `action` enums: `ASSUME_ROLE`, `GET_BUCKET_ACL`, `GET_OBJECT`, `HEAD_OBJECT`, `KMS_DECRYPT`, `LIST_BUCKET`, `PUT_BUCKET_ACL`, `PUT_OBJECT`; `status`: `DENIED | SUCCESS`).
  * `gifting_events.csv` (10,001 lines incl. header; `item_type`: `MEGA_CHEER`, `MWI_GEMS`, `NEON_ROSE`, `STAR_BADGE`, `SUPER_CROWN`).
  * `payment_gateway.csv` (10,001 lines incl. header; `event_type`: `AUTH_INIT`, `CHARGEBACK_REVERSAL`, `PAYMENT_CAPTURED`, `REFUND_FAILED`, `REFUND_INIT`, `SETTLEMENT_POSTED`, `WEBHOOK_CONFIRMED`; `status`: `FAILED | SUCCESS`).

### Critical Dataset Quirks to Respect in Code
1. **Cross-Source Entities Missing From SQLite:** IDs like `CR-512` (`dmca_notice_apex_audio_vortex.txt`), `CR-601..603` / `PAY-9101..9103` (`hdfc_fraud_alert_nov17.txt`), and `EMP-087` / `EMP-119` / `EMP-125` (`release_checklist_q4_2026.md`, `internal_glossary_and_acronyms.md`) exist in docs/attachments/logs even if absent from `mwi_enterprise.db`. **SQL zero-result lookups MUST fall back to Hybrid Search.**
2. **Indian Lakh/Crore Number Formatting:** `hdfc_fraud_alert_nov17.txt` formats INR as `8,00,000.00`. Both indexing and verification must normalize Indian commas (`8,00,000` <-> `800000`).
3. **Temporal Permissions (`role_permissions`):** Permissions have `granted_at` and `revoked_at`. Always filter by `granted_at <= event_time AND (revoked_at IS NULL OR revoked_at > event_time)` when checking historical access.
4. **Mixed Log Formats:** Never assume all `.log` lines are `key=value`; index `raw_line` in FTS5 + extract regex entities (`emp_id`, `creator_id`, `ip`, `status`) universally while keeping exact 1-indexed `line_number`.
5. **Mandatory Citation Format (`mwi_dataset/README.md`):**
   * Documents: `[DOC: <filename>#p<page>]` (or section for `.docx`/`.md`)
   * SQLite: `[SQL: <table>:<primary_key>]`
   * Logs: `[LOG: <filename>:<line_number>]`
   * Emails: `[EMAIL: <email_id>]`
   * Slack: `[SLACK: <message_id>]`

---

## 2. Locked Version 1 Tech Stack & Folder Structure

* **Frontend:** React (Vite), Tailwind CSS, `react-markdown`, `remark-gfm`, `lucide-react`
* **Backend:** Node.js (v20/v22 LTS ESM), Express, `mongoose`, `better-sqlite3`, `@lancedb/lancedb`, `pdfjs-dist`, `mammoth`, `csv-parse`, `zod`, `helmet`, `cors`, `express-rate-limit`
* **App & Monitoring DB:** MongoDB (Atlas M0 free tier or local MongoDB)
* **Vector DB:** **LanceDB** (`@lancedb/lancedb` embedded in `data_store/lancedb/`) + **SQLite FTS5 mirror** (`knowledge_fts`) in `data_store/analytics_logs.db`
* **AI Provider:** Single provider SDK (`@google/genai` or `openai` — isolated behind `server/src/services/llm/llmClient.js`)

```text
ragq/
├── docs/
│   └── V1_PLAN.md
├── mwi_dataset/                     # Untouched read-only source dataset
├── data_store/                      # Gitignored generated indexes (rebuilt via npm run ingest)
│   ├── analytics_logs.db            # Indexed logs/CSVs + FTS5 + knowledge_fts + glossary mirror
│   ├── glossary.json                # Extracted acronyms/terms from internal_glossary_and_acronyms.md
│   └── lancedb/                     # Embedded LanceDB vector tables
├── server/
│   ├── scripts/
│   │   ├── ingest.js                # Full clean re-ingest script
│   │   ├── eval.js                  # Decoupled retrieval + faithfulness benchmark
│   │   └── eval.json                # 15-20 ground-truth test questions
│   ├── src/
│   │   ├── config/                  # env.js (zod), mongo.js, sqlite.js (read-only singleton)
│   │   ├── models/                  # Conversation.js, Message.js, Feedback.js
│   │   ├── ingest/                  # parseDocs.js, parseEmails.js, parseSlack.js, indexLogs.js
│   │   ├── services/
│   │   │   ├── llm/                 # llmClient.js
│   │   │   ├── retrieval/           # embedder.js, vectorStore.js, hybridSearch.js
│   │   │   ├── tools/               # schemaPrompt.js, sqlTool.js, logTool.js, bundleTools.js
│   │   │   ├── orchestrator/        # preflight.js, rewriter.js, contextPacker.js, agentLoop.js
│   │   │   └── verification/        # groundingPrompt.js, verifier.js
│   │   ├── routes/                  # health.js, chat.js, conversations.js, evidence.js, feedback.js, monitor.js
│   │   └── app.js
│   ├── .env.example
│   └── package.json
└── client/
    ├── src/
    │   ├── components/              # Sidebar.jsx, ChatWindow.jsx, MessageBubble.jsx, CitationDrawer.jsx, GroundingBadge.jsx, FeedbackModal.jsx, MonitorModal.jsx
    │   ├── hooks/                   # useSSEChat.js
    │   └── App.jsx
    └── package.json
```

---

## 3. Core Design & Anti-Hallucination Rules (What TO Build & What to Avoid in V1)

### Must-Have Accuracy Rules
1. **3-Engine Architecture (No Brittle 40-File Router):**
   * Engine 1 (`search_knowledge`): LanceDB Vector + SQLite FTS5 + RRF across all 30 Docs, 200 Emails (+ attachments), and 650 Slack messages.
   * Engine 2 (`query_enterprise_db`): `mwi_enterprise.db` with `analytics_logs.db` attached (read-only) for SQL & cross-CSV joins (`transactions.txn_id = logs.payment_gateway_log.txn_id`).
   * Engine 3 (`search_logs` & `get_log_context`): Structured + FTS5 search across all 6 log/CSV/JSON-line files preserving 1-indexed `line_number`.
2. **Routing Hallucination Prevention (In Code):**
   * Parallel dual-engine baseline on Step 1 (`search_knowledge` + SQL/entity lookup via `Promise.all`) for investigative questions.
   * Automatic zero-result fallback: SQL/entity misses (`CR-512`, `CR-601`, `EMP-125`) automatically fall back to `search_knowledge` + `search_logs`.
   * Strict `enum` validation on `filename`, `source_type`, and `channel_name` tool args; never apply narrow filters unless requested.
3. **SQL Row-Cap Safety:**
   * Push `WHERE` / `GROUP BY` / `ORDER BY` / aggregations into SQL.
   * Fetch `LIMIT + 1`; if overflow occurs, run `SELECT COUNT(*)` and return `{ total_matching_rows, returned_count, truncated: true, next_offset }` with token-aware cap (`~12,000` chars).
4. **Verification Contract:**
   * `temperature: 0`, pre-stamped citation tags on every tool line/row, explicit policy-vs-reality separation, explicit abstention listing checked sources.
   * Deterministic post-stream JS verification (`<10ms`): 100% citation-ID audit against `turnEvidenceCorpus`, entity/IP audit, Indian-comma numeric check (warn-only in V1), hedge-phrase scanner (ignoring quoted text), `groundingScore` (`HIGH` / `MODERATE` / `LOW`).

### Explicitly Excluded From V1 (Do NOT Add Prematurely)
* **No live secondary LLM-as-a-judge** on chat traffic (keep judging offline in `eval.js`).
* **No synchronous auto-rewrite loops on soft warnings** (only run 1 targeted repair if a citation tag itself is fabricated; otherwise surface the Grounding Badge).
* **No incremental file-hash manifests** (corpus is ~400–500 chunks; clean re-ingest takes seconds).
* **No response caching** until `eval.js` baseline is verified.
* **No raw `0.7 * vec + 0.3 * kw` score mixing** (always use rank-based RRF) and **no Jaccard overlap** scoring.

---

## 4. GitHub Branching & Pre-Flight Repo Setup

### Step 0: Initialize Clean Git Repo (Run Once Before Branching)
> **Important Workspace Note:** `mwi_dataset/` currently contains its own nested `.git` folder (`mwi_dataset/.git`). Before running `git init` at `ragq/`, choose one:
> * **Option A (Keep dataset external/clean repo):** Add `mwi_dataset/` to root `.gitignore` and document dataset clone steps in `README.md`.
> * **Option B (Include dataset in your repo):** Delete `mwi_dataset/.git` first so Git doesn't create a broken submodule link.

```bash
# On main: create .gitignore and initial commit
git init
git checkout -b main
# Add .gitignore (node_modules/, .env, data_store/, client/dist/, *.log) and docs/V1_PLAN.md
git add .gitignore docs/V1_PLAN.md
git commit -m "docs: add V1 master implementation plan and repo gitignore"
```

### Branch Map (5 Feature Branches -> `main` -> Tag `v1.0.0`)
1. `feat/setup-and-ingest` → Commits 1, 2, 3
2. `feat/sql-and-tools` → Commit 4
3. `feat/orchestrator-verification` → Commits 5, 6
4. `feat/api-and-ui` → Commits 7, 8, 9
5. `feat/eval-and-docs` → Commit 10 → Merge to `main` → `git tag -a v1.0.0 -m "Version 1"`

---

## 5. Step-by-Step Commit Plan & Execution Prompts

---

### Branch 1: `feat/setup-and-ingest`
```bash
git checkout -b feat/setup-and-ingest
```

#### Commit 1 (Part 1): Monorepo Scaffolding, Env Config & DB Connectors
* **Files:** `server/package.json`, `server/.env.example`, `server/src/config/env.js`, `server/src/config/mongo.js`, `server/src/config/sqlite.js`, `server/src/routes/health.js`, `server/src/app.js`, `client/` (Vite + Tailwind setup).
* **Verify:** `npm install` succeeds cleanly on Windows (especially `better-sqlite3` and `@lancedb/lancedb`); `GET /api/health` returns `{ ok: true, mongo: "connected", sqlite: "ready" }`.
* **Commit:** `git commit -m "chore(setup): initialize MERN monorepo, env validation, and health endpoint"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 1 on branch feat/setup-and-ingest: initialize server/ (Node.js ESM, Express, mongoose, better-sqlite3, @lancedb/lancedb, pdfjs-dist, mammoth, csv-parse, zod, dotenv, cors, helmet, express-rate-limit, and the chosen LLM SDK) and client/ (React Vite + Tailwind CSS + react-markdown + remark-gfm + lucide-react). Add server/src/config/env.js (zod validation), mongo.js, sqlite.js (read-only singleton for mwi_dataset/database/mwi_enterprise.db), GET /api/health, and .env.example. Verify npm install and /api/health.`

#### Commit 2 (Part 2A): Unstructured Parsers, Attachment Inlining & Slack Enrichment
* **Files:** `server/src/ingest/parseDocs.js`, `server/src/ingest/parseEmails.js`, `server/src/ingest/parseSlack.js`, `server/src/ingest/chunkUtils.js`, `server/scripts/test-parsers.js`.
* **Details:**
  * PDFs (`20` files, `63` pages): `pdfjs-dist` page-by-page coordinate sorting preserving tables and exact `[DOC: filename#pN]` tags.
  * DOCX (`5` files): `mammoth.convertToHtml()` -> heading + Markdown table-safe chunks (`[DOC: filename#section]`).
  * MD/TXT (`5` files): heading/divider split keeping Markdown table headers intact; extract `internal_glossary_and_acronyms.md` into `data_store/glossary.json`.
  * Emails (`200`): inline `emails/attachments/` onto `EM-0018` and `EM-0070` AND index attachments separately with `parent_email_id`.
  * Slack (`650`): enrich with `users.json` (`name`, `role`, `department`) and `channels.json` (`#channel`), group by `(channel_id, thread_ts)` or 8-msg/30-min windows, prefix each line `[SL-xxxx | timestamp | Name (EMP-xxx, Role)]`.
  * Prepend contextual header to every chunk, extract `entity_ids`, add Indian-comma normalized shadow numbers (`8,00,000` -> `800000`).
* **Verify:** Run `node server/scripts/test-parsers.js` and inspect sample chunks from a dense PDF table page, `EM-0070`, and a Slack thread.
* **Commit:** `git commit -m "feat(ingest): add page-aware PDF, email attachment, and Slack thread parsers"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 2: build parseDocs.js, parseEmails.js, parseSlack.js, and chunkUtils.js in server/src/ingest/ following all Part 2 rules (63-page PDF page-by-page extraction, mammoth DOCX tables, glossary.json extraction, EM-0018/EM-0070 attachment inlining, Slack user/channel enrichment and thread grouping, contextual headers, entity_ids regex extraction, and Indian-comma number normalization). Add scripts/test-parsers.js and verify sample chunks.`

#### Commit 3 (Part 2B & Part 3): Unified Log/CSV Index, LanceDB Ingest & Hybrid Search
* **Files:** `server/src/ingest/indexLogs.js`, `server/scripts/ingest.js`, `server/src/services/retrieval/embedder.js`, `server/src/services/retrieval/vectorStore.js`, `server/src/services/retrieval/hybridSearch.js`.
* **Details:**
  * Build `data_store/analytics_logs.db` with `gifting_events_log` (10k), `payment_gateway_log` (10k), `cloud_acl_audit_log` (8k), `system_logs` + `system_logs_fts` (20k lines across `auth_access.log`, `moderation_audit.log`, `rtmp_ingest.log`), all with 1-indexed `line_number`.
  * Mirror all Commit 2 unstructured chunks into `knowledge_fts` (FTS5) inside `analytics_logs.db` AND batch-embed into `data_store/lancedb/` (`knowledge_chunks`).
  * `hybridSearch.js`: embed query -> LanceDB top-20 + hyphen-safe quoted SQLite FTS5 top-20 (`"CR-601"`) -> RRF (`1/(60+rank)`) + exact-ID boost (`+0.02`), optional `source_type` / `start_date` / `end_date` filters.
* **Verify:** Run `npm run ingest`; test hybrid search on a policy query, `"EM-0070 800000"`, and `"CR-601"`.
* **Commit:** `git commit -m "feat(retrieval): build log SQLite FTS5 index, LanceDB ingest, and RRF hybrid search"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 3: build indexLogs.js and scripts/ingest.js to populate data_store/analytics_logs.db (all 6 log/CSV/JSON-line files with exact 1-indexed line_number + system_logs_fts + knowledge_fts) and data_store/lancedb/ (knowledge_chunks embeddings). Build embedder.js, vectorStore.js, and hybridSearch.js (LanceDB top-20 + quoted hyphen-safe FTS5 top-20 + RRF + exact-ID boost + optional metadata filters). Run npm run ingest and verify test queries.`

*(Merge `feat/setup-and-ingest` into `main` before starting Branch 2.)*

---

### Branch 2: `feat/sql-and-tools`
```bash
git checkout main && git checkout -b feat/sql-and-tools
```

#### Commit 4 (Part 4): Read-Only SQL Sandbox, Log Search & Typed Investigation Tools
* **Files:** `server/src/services/tools/schemaPrompt.js`, `server/src/services/tools/sqlTool.js`, `server/src/services/tools/logTool.js`, `server/src/services/tools/bundleTools.js`, `server/scripts/test-tools.js`.
* **Details:**
  * Attach `analytics_logs.db` (`READONLY`) in `sqlite.js`.
  * `schemaPrompt.js`: compact schema of all 11 enterprise tables + 4 log tables, verified enum values, `role_permissions` temporal rule, and UTC/IST rule.
  * `sqlTool.js` (`query_enterprise_db`): `SELECT`/`WITH` validation, block multi-statements/writes/PRAGMA, pre-stamp `[SQL: table:pk]`, `LIMIT + 1` overflow check (`total_matching_rows`, `truncated`, `next_offset`), `12,000`-char token cap, clean SQL error message for LLM auto-repair.
  * `logTool.js` (`search_logs`, `get_log_context`): strict enum filename validation, mixed structured + FTS5 search, `[LOG: file:line]` pre-stamping, ±10 surrounding lines lookup.
  * `bundleTools.js`: `get_entity_profile` (with automatic SQL->Vector/Logs fallback for `CR-512`, `CR-601`, `EMP-125`), `get_incident_bundle`, `get_thread`, `get_doc_page`.
* **Verify:** Run `scripts/test-tools.js` verifying cross-DB `transactions` <-> `payment_gateway_log` join, overflow `truncated: true`, `get_entity_profile("CR-601")` fallback, and `get_log_context`.
* **Commit:** `git commit -m "feat(tools): add read-only SQL sandbox, overflow detection, log FTS5, and typed bundles"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 4 on branch feat/sql-and-tools: attach analytics_logs.db in read-only mode, build schemaPrompt.js (exact schema, enums, temporal permission rule, UTC note), sqlTool.js (SELECT/WITH guard, pre-stamped [SQL: table:pk], LIMIT+1 overflow count/truncated/offset, 12k char cap, syntax error feedback), logTool.js (search_logs & get_log_context with [LOG: file:line] and strict filename enums), and bundleTools.js (get_entity_profile with SQL->Vector fallback, get_incident_bundle, get_thread, get_doc_page). Verify with test-tools.js.`

*(Merge `feat/sql-and-tools` into `main` before starting Branch 3.)*

---

### Branch 3: `feat/orchestrator-verification`
```bash
git checkout main && git checkout -b feat/orchestrator-verification
```

#### Commit 5 (Part 5): Agentic Orchestrator, Rewriter & Context Packer
* **Files:** `server/src/services/llm/llmClient.js`, `server/src/services/orchestrator/preflight.js`, `server/src/services/orchestrator/rewriter.js`, `server/src/services/orchestrator/contextPacker.js`, `server/src/services/orchestrator/agentLoop.js`.
* **Details:**
  * `preflight.js`: `<1ms` regex ID/IP detector triggering parallel pre-fetch (`get_entity_profile`, `get_incident_bundle`, `get_thread`).
  * `rewriter.js`: fast model + `glossary.json` + last 2–3 conversation turns resolving pronouns (`"his"`, `"that incident"`), expanding MWI acronyms, normalizing IST->UTC and Indian currency, and splitting compound queries.
  * `contextPacker.js`: deduplicate by `chunk_id` / `[SQL: table:pk]`, rank SQL/Logs/Bundles above chunks, pack whole items up to `5,500` tokens without slicing mid-rule.
  * `agentLoop.js`: parallel dual-engine Step 1 (`search_knowledge` + SQL/entity check), `Promise.all` tool execution, duplicate-call guard, `MAX_ITERATIONS = 6`, SSE status & token streaming callbacks.
* **Verify:** CLI test script running 3 multi-source questions (e.g., `INC-2026-008`, `EM-0070` / `AG-09`, and a follow-up question using `"they"`).
* **Commit:** `git commit -m "feat(agent): add preflight ID fetch, coreference rewriter, token packer, and parallel loop"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 5 on branch feat/orchestrator-verification: build llmClient.js (fast + reasoning model wrapper with streaming & tool calling), preflight.js (regex ID/IP pre-fetch), rewriter.js (last 2-3 turns coreference + glossary.json expansion + IST->UTC + sub-query split), contextPacker.js (deduplicated whole-chunk 5,500-token budget), and agentLoop.js (parallel dual-engine Step 1, Promise.all tools, duplicate-call guard, MAX_ITERATIONS=6, status/token callbacks). Test on 3 cross-source CLI queries.`

#### Commit 6 (Part 6): Grounding Prompt Contract & Post-Generation Verifier
* **Files:** `server/src/services/verification/groundingPrompt.js`, `server/src/services/verification/verifier.js`, wire into `agentLoop.js`.
* **Details:**
  * `groundingPrompt.js`: `temperature: 0`, closed-world grounding, policy-vs-reality rule, mandatory abstention listing checked sources, exact pre-stamped citation rule.
  * `verifier.js`: deterministic `<10ms` audit against `turnEvidenceCorpus`:
    1. Citation tag existence check (`100%` of `[DOC]`, `[SQL]`, `[LOG]`, `[EMAIL]`, `[SLACK]` tags).
    2. Entity ID & IP audit.
    3. Indian-comma normalized numeric check (warn-only in V1).
    4. Hedge-phrase scanner (stripping quoted text first).
    5. Compute `groundingScore` + `HIGH` / `MODERATE` / `LOW` tier.
  * Trigger 1 targeted silent repair pass **only** if a citation tag itself is fabricated; otherwise return verification metadata cleanly.
* **Verify:** Unit/integration test confirming fabricated citation triggers repair and grounded responses score `HIGH`.
* **Commit:** `git commit -m "feat(verify): add closed-world grounding prompt and deterministic citation verifier"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 6: build server/src/services/verification/groundingPrompt.js (temperature=0, closed-world grounding, policy-vs-reality separation, explicit abstention rule, pre-stamped citation contract) and verifier.js (<10ms post-generation checks against turnEvidenceCorpus: citation-tag existence audit, entity/IP audit, Indian-comma numeric warning check, non-quoted hedge-phrase scanner, groundingScore & HIGH/MODERATE/LOW tier). Wire into agentLoop.js (1 repair pass ONLY if a citation tag is fabricated) and add unit tests.`

*(Merge `feat/orchestrator-verification` into `main` before starting Branch 4.)*

---

### Branch 4: `feat/api-and-ui`
```bash
git checkout main && git checkout -b feat/api-and-ui
```

#### Commit 7 (Part 7): Mongoose Schemas & Express SSE / REST API
* **Files:** `server/src/models/Conversation.js`, `server/src/models/Message.js`, `server/src/models/Feedback.js`, `server/src/routes/chat.js`, `server/src/routes/conversations.js`, `server/src/routes/evidence.js`, `server/src/routes/feedback.js`, `server/src/routes/monitor.js`, update `server/src/app.js`.
* **Details:**
  * `POST /api/chat` SSE (`meta`, `status`, `token`, `done`, `error`) with `AbortController` on `req.on('close')`; saves user + assistant `Message` (with `citations`, `verification`, `trace`) to MongoDB.
  * `GET /api/conversations`, `GET/DELETE /api/conversations/:id`.
  * `GET /api/evidence?type=...&ref=...` serving full PDF page, full email+attachment, SQL row, or ±10 log lines.
  * `POST /api/feedback` + `GET /api/monitor` (`RAGMonitor` aggregates).
  * `helmet`, `cors`, `express-rate-limit` on `/api/chat`.
* **Verify:** Test `/api/chat` SSE stream, `/api/conversations`, `/api/evidence`, and `/api/feedback` via PowerShell `Invoke-RestMethod` / `curl`.
* **Commit:** `git commit -m "feat(api): add Mongoose models, SSE chat stream, evidence drill-down, and monitor endpoints"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 7 on branch feat/api-and-ui: create Mongoose models (Conversation, Message with citations/verification/trace, Feedback) and Express routes: POST /api/chat (SSE meta/status/token/done/error + AbortController), GET/DELETE /api/conversations/:id, GET /api/evidence (live lookup for full DOC page, EMAIL+attachment, SQL row, or ±10 LOG lines), POST /api/feedback, and GET /api/monitor. Wire helmet, cors, and rate limiting in app.js and verify endpoints.`

#### Commit 8 (Part 8A): React Chat UI, SSE Hook & Clickable Citation Drawer
* **Files:** `client/src/hooks/useSSEChat.js`, `client/src/components/Sidebar.jsx`, `client/src/components/ChatWindow.jsx`, `client/src/components/MessageBubble.jsx`, `client/src/components/CitationDrawer.jsx`, `client/src/App.jsx`.
* **Details:**
  * Clean dark/light investigative chat UI: sidebar conversation list + New Chat + Delete.
  * `useSSEChat` handling `meta`, live `status` indicators (*"Searching SQLite & Emails..."*), streaming Markdown `token`s, `done` citations/verification, and Stop button (`AbortController`).
  * Custom Markdown inline parser turning `[DOC: ...]`, `[SQL: ...]`, `[LOG: ...]`, `[EMAIL: ...]`, `[SLACK: ...]` into color-coded clickable pills.
  * Slide-over `CitationDrawer` fetching full evidence from `GET /api/evidence` (with line highlighting for logs).
* **Verify:** End-to-end browser chat test asking a multi-source question and clicking a citation pill to open the drawer.
* **Commit:** `git commit -m "feat(ui): build streaming React chat interface and clickable citation drawer"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 8: build the React (Vite + Tailwind) UI in client/src/: useSSEChat.js (SSE meta/status/token/done/error + Stop button), Sidebar.jsx, ChatWindow.jsx (live agent step progress + starter prompts), MessageBubble.jsx (react-markdown + remark-gfm turning [DOC]/[SQL]/[LOG]/[EMAIL]/[SLACK] tags into clickable citation badges), and CitationDrawer.jsx fetching full context from GET /api/evidence. Verify end-to-end streaming and drawer drill-down.`

#### Commit 9 (Part 8B): Grounding Badge, User Feedback & Monitor Modal
* **Files:** `client/src/components/GroundingBadge.jsx`, `client/src/components/FeedbackModal.jsx`, `client/src/components/MonitorModal.jsx`, integrate into `MessageBubble.jsx` & `App.jsx`.
* **Details:**
  * `GroundingBadge` displaying `HIGH` / `MODERATE` / `LOW` confidence + popover showing `citationCoverage` and any `unverifiedFlags`.
  * 👍 / 👎 buttons + correction reason modal submitting to `POST /api/feedback`.
  * `MonitorModal` reading `GET /api/monitor` (total queries, grounding distribution, flagged hallucination rate).
* **Verify:** Submit feedback in UI, confirm MongoDB persistence and live update in `MonitorModal`.
* **Commit:** `git commit -m "feat(ui): add grounding confidence badge, feedback controls, and monitor modal"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 9: add GroundingBadge.jsx (HIGH/MODERATE/LOW with coverage & warning breakdown), FeedbackModal.jsx (👍/👎 + issue category + correction note wired to POST /api/feedback), and MonitorModal.jsx (live RAGMonitor stats from GET /api/monitor). Wire into MessageBubble.jsx and App.jsx and verify in browser.`

*(Merge `feat/api-and-ui` into `main` before starting Branch 5.)*

---

### Branch 5: `feat/eval-and-docs`
```bash
git checkout main && git checkout -b feat/eval-and-docs
```

#### Commit 10 (Part 8C): Decoupled Evaluation Suite (`eval.js`) & Final README
* **Files:** `server/scripts/eval.json`, `server/scripts/eval.js`, root `README.md`.
* **Details:**
  * 15–20 verified ground-truth test cases across: policy rules, SQL aggregations, temporal `role_permissions`, mixed `.log` lines, attachment-only entities (`CR-512`, `CR-601`, `PAY-9101`), cross-source incidents (`INC-2026-008`, `INC-2026-020`), and negative/unanswerable abstention tests.
  * `eval.js` reports **decoupled** metrics:
    1. **Retrieval Recall** (did tools fetch the expected source/SQL/log line?)
    2. **Citation & Faithfulness Accuracy** (valid citations + expected facts + zero unverified hallucinations + proper abstention on negative cases).
  * Document exact setup, architecture, and measured `eval.js` scores in root `README.md`.
* **Verify:** Run `node server/scripts/eval.js`, review any failed edge case, calibrate prompts/FTS if needed, merge to `main`, and tag `v1.0.0`.
* **Commit:** `git commit -m "test(eval): add decoupled retrieval/faithfulness eval suite and project README"`
* **Prompt for Fresh Chat:**
  > `Read docs/V1_PLAN.md. Implement Commit 10 on branch feat/eval-and-docs: create server/scripts/eval.json (18 ground-truth questions covering policies, SQL aggregations, temporal role_permissions, mixed logs, attachment-only entities CR-512/CR-601, cross-source incidents, and negative abstention tests) and server/scripts/eval.js measuring Retrieval Recall separately from Citation/Faithfulness Accuracy. Run eval.js, report results, and write root README.md with setup instructions and architecture summary.`

### Final Release Tag
```bash
git checkout main
git merge feat/eval-and-docs
git tag -a v1.0.0 -m "Version 1: Accurate MERN Hybrid RAG + SQL/Logs + Citation Verification"
```
