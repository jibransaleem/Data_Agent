# Data Agent Platform — Simple Overview

Everything built from the **Data Agent - Full Architecture** Miro board, organized into simple parts.

---

## 1. Core Services (A2A Architecture)

All agents run behind a single Express server (`server.ts`) on port `3000` and communicate with shared `trace_id` and `session_id` values.

| Service | Miro Port | What it does | Endpoint |
| --- | --- | --- | --- |
| **Gateway API** | `:443` | Public entry point. Assigns session and trace IDs, validates requests, enforces rate limits, and streams live updates via SSE. | `POST /api/chat/stream` |
| **Orchestrator (Data Agent)** | `:8000` | Router model that picks which agent(s) to run, chains them together, merges results, and retries up to 2 times if the Judge score is below 75. | `POST /api/a2a/orchestrator/tasks` |
| **SQL Analyst Agent** | `:8001` | Reads the database schema, writes a read-only `SELECT`/`WITH` query, validates it, runs it, and explains the result table. | `POST /api/a2a/sql_analyst/tasks` |
| **Excel Agent** | `:8002` | Profiles uploaded `.csv` and `.xlsx` spreadsheets, removes exact duplicates, computes column stats, builds basic charts, and outputs a cleaned CSV URL. | `POST /api/a2a/excel_agent/tasks` |
| **Dashboard Agent** | `:8003` | Turns verified SQL tables and findings into KPI and Recharts chart specs, saves them to the Dashboards gallery, and returns a shareable link. | `POST /api/a2a/dashboard_agent/tasks` |
| **Insights Agent** | `:8004` | ReAct reasoning loop (`Plan → Investigate → Evaluate → Conclude → Report`). Queries the SQL Analyst over A2A with a hard limit of 10 steps. | `POST /api/a2a/insights_agent/tasks` |
| **Judge (LLM-as-Judge)** | `:8005` | Checks correctness, safety, and claim grounding against the actual SQL tables or file stats. Sends retry feedback when needed (max 2 retries). | `POST /api/a2a/judge/tasks` |

Agent Cards can be inspected at:
- `GET /.well-known/agent.json`
- `GET /api/a2a/cards`
- `GET /api/a2a/:agentId/card`

---

## 2. Data Stores

- **Business SQL Database (`server/db.ts`)**: In-process SQLite database (`sql.js`) with 6 tables (`regions`, `products`, `customers`, `sales`, `marketing_campaigns`, `monthly_targets`) seeded with Jan–Oct 2026 data (1,161 rows). Includes a strict read-only validator that blocks `INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, stacked statements, and comment bypasses.
- **File Store (`server/fileStore.ts`)**: In-memory object store for uploaded `.csv` and `.xlsx` spreadsheets (10 MB limit, parsed with built-in CSV parser and `read-excel-file`). Pre-seeded with `q3_paid_search_export.csv`. Agents pass URLs (`/api/files/:id/cleaned.csv`), not raw bytes.
- **Dashboards & Traces Store (`server/a2a.ts`)**: Keeps all recorded A2A traces and saved dashboards in memory. Pre-seeded with the live SQL-backed **Executive Revenue & September Variance** dashboard.

---

## 3. API Endpoints

| Route | Purpose |
| --- | --- |
| `GET /api/health` | Service health, row counts, and whether `GEMINI_API_KEY` is configured |
| `POST /api/chat/stream` | Main SSE streaming pipeline for the Workbench |
| `GET /api/schema` | Database tables, columns, and row counts |
| `POST /api/sql/run` | Direct read-only SQL runner |
| `GET /api/files` | List stored spreadsheets |
| `POST /api/files` | Upload and profile a `.csv` or `.xlsx` file |
| `GET /api/files/:id/cleaned.csv` | Download deduplicated cleaned CSV |
| `DELETE /api/files/:id` | Delete a stored file |
| `GET /api/dashboards` | List saved dashboards |
| `GET /api/dashboards/:id` | Fetch a single dashboard |
| `DELETE /api/dashboards/:id` | Delete a dashboard |
| `GET /api/traces` | List recorded A2A traces |
| `GET /api/traces/:id` | Fetch a single trace with all hops |
| `GET /api/architecture` | Agent cards, CI/CD stages, `docker-compose.yml`, service catalog, and roadmap |
| `POST /api/evals/run` | Runs the live 10-check contract, security, unit, eval, and smoke test suite |

---

## 4. App Pages (UI Views)

1. **Workbench (`src/components/WorkbenchView.tsx`)** — Chat prompt box, CSV/Excel attachment, auto/manual agent routing, embedded SQL tables, charts, dashboard link cards, Judge audit breakdown, and live right-side A2A trace stream.
2. **Dashboards (`src/components/DashboardsView.tsx`)** — Gallery and detail view for SQL-backed KPIs, Recharts bar/line/area/pie charts, underlying SQL tables, and share link copy.
3. **Architecture (`src/components/ArchitectureView.tsx`)** — Interactive diagrams for Frame 1 (System Architecture with clickable Agent Cards), Frame 2 (A2A Request Flow), and Frame 3 (Insights LangGraph Loop).
4. **Data & Files (`src/components/DataFilesView.tsx`)** — Table schema browser, interactive read-only SQL console, and CSV/Excel upload and profiler.
5. **Traces (`src/components/TracesView.tsx`)** — History of real A2A request traces with per-hop latency, payloads, and artifacts.
6. **Deploy & Tests (`src/components/DeployTestingView.tsx`)** — Live test suite runner, 6-stage CI/CD pipeline, copyable `docker-compose.yml`, service catalog table, and 4-phase build roadmap.

---

## 5. Key Project Files

- `server.ts` — Express + Vite entry point and all API routes
- `server/gemini.ts` — Server-side Gemini client (`ai.interactions.create` with `gemini-helium`)
- `server/db.ts` — SQL database seeding and read-only SQL validator
- `server/fileStore.ts` — CSV/XLSX upload, profiling, cleaning, and chart inference
- `server/a2a.ts` — Agent cards, Orchestrator, specialist agents, Judge loop, traces, and dashboards
- `server/contracts.ts` — `docker-compose.yml`, CI/CD stages, catalog, roadmap, and live test runner
- `src/shared/types.ts` — Shared TypeScript interfaces
- `src/App.tsx` — Navigation shell and state wiring
- `src/components/DataChart.tsx` — Reusable Recharts visualization card
- `src/components/ResultTable.tsx` — SQL result table with CSV export and SQL toggle
- `src/components/RichText.tsx` — Safe React markdown renderer
