# AGENTS.md

Shared rules for **4-lane concurrent collaboration** across Backend and Frontend (`main` branch, native Windows + Linux).

## 1. Repo State & Setup Prerequisites
- **Backend Runtime:** **Node.js 22 + TypeScript (ESM)** via `package.json`, `tsconfig.json`, `vitest.config.ts`, and `flake.nix` (`devShells.default`).
- **Frontend Runtime:** **React 19 + Vite + TypeScript** under `frontend/` (`frontend/package.json`).
- **Environment Execution:** Run Node/test/build commands inside `nix develop` (or directly with `npm` on Windows).
- **Smoke Check:** `npm run smoke-spike` verifies `highs` MILP, Fastify, Zod, `@google/genai`, `mqtt`, `unpdf`, and `node:sqlite`.

## 2. Authoritative Specs & Contract Lock
- **Single Source of Truth:** Read `spec/ARCHITECTURE.md`, `spec/USER_FLOWS.md`, and `spec/CONTRACTS.md` before coding.
- **Explicit Non-Goals (`spec/ARCHITECTURE.md` §7):** No user auth/OAuth/RBAC, no full ERP CRUD admin panels, no image-based OCR/VLM, no live external GPS/carrier APIs or VRP dispatch, no multi-agent LLM loops, and no automated outbound customer emails (draft-only).
- **Contract Lock:** Never silently alter existing API routes, payloads, error codes, or DB schemas—stop, get human approval, update `spec/CONTRACTS.md` + Zod schemas (`backend/src/schemas/`) first, and broadcast to `frontend` and backend peers before modifying shared interfaces.
- **Mock-First / Seed Alignment:** Build and test against `backend/src/db/seed.ts` Dunder Mifflin fixtures (`spec/CONTRACTS.md` §3).

## 3. Architecture, Safety Gates & Data Integrity
- **Neuro-symbolic boundary:** Gemini 2.5 Flash (`@google/genai`) only extracts unstructured email/PDF inputs and writes *"Why This Plan?"* summaries. The `highs` MILP solver + deterministic TypeScript calculate impact, analytics, forecasts, shortages, restock recommendations, and recovery plans (`CHEAPEST`, `FASTEST`, `CUSTOMER_PROTECTION`). Never let an LLM invent quantities or bypass the solver.
- **Safety gates (`spec/ARCHITECTURE.md` §5 A–J):**
  - Block planning while `status === "NEEDS_CONFIRMATION"` until confirmed via `POST /api/v1/disruptions/{id}/confirm`.
  - Track `safety_buffer_qty`, `last_verified_at`, `stock_source`, and `is_stale`; enforce `ATP = max(0, physical - reserved - safety_buffer_qty)`.
  - Never fabricate 3 plans (`0..3` feasible only); record `snapshot_hash`, revalidate at approval (`409 STALE_PLAN` if changed), require `idempotency_key` on `decision` & `execute`, and separate `APPROVED` → `EXECUTING`/`PARTIALLY_EXECUTED`/`FAILED` → `VERIFIED`/`FAILED`.
  - Plans `> $2,500.00` or relaxed plans require `override_confirmed: true`; transfers from stale inventory require `confirm_stale_stock: true`.
  - **Non-fabrication & Measured vs. Estimated transparency:** Never manufacture historical supplier performance records from `suppliers.reliability_score` (`null` / `trend_available: false` when insufficient observations exist); clearly distinguish **Measured Outcomes** from **Estimates** across SDG 9/12/13 and Distributor Efficiency; label simulated MQTT telemetry `SIMULATED`.
- **`DEMO_MODE` behavior:** `DEMO_MODE=true` bypasses Gemini API calls using deterministic regex/template fallbacks (`10s` LLM timeout, `1` retry) and **never** mocks `highs` or the Impact Engine—What-If (`POST /api/v1/disruptions/{id}/simulate`) always solves live without mutating DB state. There is no `X-Demo-Token` auth guard.
- **Stack portability:** Keep SQL queries compatible with both SQLite (`node:sqlite`, default `DATABASE_URL`) and PostgreSQL (`pg`); PDF ingestion supports selectable text (`unpdf`) only; MQTT uses the in-process simulator with `event_id` deduplication and offline-buffering replay.

## 4. 4-Lane Collaboration (`main` branch + `agent-bridge`)
- **Work directly on `main`** (no feature branches). Run `git pull --rebase` before starting work and before pushing.
- **4-Lane Path Ownership** (edit **only** your lane's `Owned Paths`; verify with `git diff --name-only` before pushing):
  1. `backend-infra` — `flake.nix`, `flake.lock`, `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `justfile`, `.env.example`, `backend/src/server.ts`, `backend/src/routes/`, `backend/src/db/`, `backend/src/schemas/`, `backend/src/services/analyticsService.ts`
  2. `ai-solver` — `backend/src/services/llmExtractor.ts`, `backend/src/services/explainer.ts`, `backend/src/services/impactEngine.ts`, `backend/src/services/solver.ts`, `backend/src/services/forecastService.ts`, `backend/src/services/shortagePredictor.ts`, `backend/src/services/restockRecommender.ts`, `backend/src/services/customerDrafts.ts`
  3. `networks-qa` — `backend/src/services/mqttSimulator.ts`, `backend/src/services/trackingService.ts`, `backend/tests/`, `scripts/demoRunner.ts`
  4. `frontend` — `frontend/` (`frontend/src/**`, `frontend/package.json`, `frontend/vite.config.ts`, etc.)
- **Shared Lock (`spec/` & `AGENTS.md`):** Coordinate via `agent-bridge` and obtain human approval before changing `spec/CONTRACTS.md`, `spec/ARCHITECTURE.md`, or `spec/USER_FLOWS.md`.
- **`agent-bridge` Live Board (`context="rvce-exceptions"`):**
  - **Session start:** Call `identify(agent_name="<harness>", session_label="<role>", context="rvce-exceptions")` (create context if missing), then `agent_status()`, `list_tasks()`, `get_memory()`, and `read_messages()`.
  - **Claiming work:** Pick only unblocked tasks for your lane with free `Owned Paths`; call `update_task(id="<task_id>", status="in_progress", notes="Claimed by <role>")` and `broadcast(...)`.
  - **Mandatory 3-Min Sync:** Every **3 minutes** (and before editing shared boundaries), check `read_messages()`, `get_events()`, and `list_tasks()`; run `git pull --rebase` if a teammate pushed to `main`.
  - **Handoffs:** Broadcast contract updates, blockers, and task completions via `broadcast(...)`; store shared volatile state (`demo_mode`, `api_url`) via `set_memory(key, value)`.

## 5. Cross-OS Safety & Done Gate
- Keep commands, scripts, and `justfile` recipes Windows + Linux safe (no bash-only `rm -rf`, `export`, `.sh`), match exact import casing, and preserve `LF` line endings.
- **Backend Done Gate:** Run `npm run verify` (`tsc --noEmit` + `vitest run backend/tests`) and `npm run demo` inside `nix develop` (or `npm` on Windows) and observe them pass.
- **Frontend Done Gate:** Run `npm --prefix frontend run typecheck`, `npm --prefix frontend test`, and `npm --prefix frontend run build` and observe them pass.
- **Commit & Publish:** Commit with `git commit -S -sm "<message>"` (signed + `Signed-off-by`), `git pull --rebase` & push to `main`, then call `update_task(id="<task_id>", status="done", notes="...")` and `broadcast(...)`.
