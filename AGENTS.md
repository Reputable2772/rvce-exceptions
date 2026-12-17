# AGENTS.md

Shared rules for **N = 3** concurrent agents (OpenCode / Antigravity, native Windows + Linux).

## 1. Repo State & Setup Prerequisites
- **Runtime:** **Node.js 22 + TypeScript (ESM)** via `package.json` and `flake.nix` (`devShells.default`).
- **Scaffolding first:** `backend-infra` initializes `flake.nix` (`devShells.default`), `package.json`, `tsconfig.json`, `TASKS.md`, `justfile`, and `.git` (`main` branch). Run Node/test commands inside `nix develop` (or directly with `npm` on Windows).
- **Pre-Phase-2 Spikes:** Smoke-test `highs` MILP solver, `@google/genai` structured JSON extraction, `unpdf`, `node:sqlite`, and `mqtt` simulator inside `nix develop`.

## 2. Specs, Contracts & Scope Split
- Read `PLAN.md`, `spec/ARCHITECTURE.md`, `spec/USER_FLOWS.md`, `spec/CONTRACTS.md`, and `TASKS.md` before coding.
- **`PLAN.md` takes precedence:** `PLAN.md` is the authoritative scope document for demand forecasting, shortage prediction, restock recommendations, and real-time shipment tracking. Where `spec/` or this file conflicts with `PLAN.md`, follow `PLAN.md`. Its new read-only endpoints (`/tracking`, `/forecasts`, `/shortage-predictions`, `/restock-recommendations`) and the `demand_history` table are approved additions; existing contracts and safety gates must not regress.
- **Skip Non-Goals:** Follow `spec/ARCHITECTURE.md` §7 and `PLAN.md` §1.2 strictly (no auth/OAuth, no full ERP CRUD, no image OCR/VLM, no live GPS/VRP, no multi-agent LLM loops).
- **Deferred Frontend Split:** `backend/` (`/docs`, `/openapi.json`, `scripts/demoRunner.ts`) is the active 12h target. `frontend/` is deferred to a separate task split—do not scaffold or edit `frontend/` until frontend tasks are created.
- **Contract Lock:** Never modify `spec/CONTRACTS.md`, API routes, payloads, error codes, or DB schemas on your own—stop and ask the human first. Build against `spec/CONTRACTS.md` §3 Dunder Mifflin fixtures immediately (`Mock-First`).

## 3. Architecture, Reliability & Solver Gotchas
- **Neuro-symbolic boundary:** Gemini 2.5 Flash (`@google/genai`) only extracts unstructured email/PDF inputs and writes *"Why This Plan?"* summaries. The `highs` MILP solver + deterministic TypeScript calculate impact and feasible recovery plans (`CHEAPEST`, `FASTEST`, `CUSTOMER_PROTECTION`). Never let an LLM invent quantities or bypass the solver.
- **Safety gates (`spec/ARCHITECTURE.md` §5 A–I):**
  - Block planning while `status === "NEEDS_CONFIRMATION"` until confirmed via `/confirm`.
  - Track `safety_buffer_qty`, `last_verified_at`, `stock_source`, and `is_stale`; enforce `ATP = max(0, physical - reserved - safety_buffer_qty)`.
  - Never fabricate 3 plans (`0..3` feasible only); record `snapshot_hash`, revalidate at approval (`409 STALE_PLAN` if changed), require `idempotency_key` on `decision` & `execute`, and separate `APPROVED` → `EXECUTING`/`PARTIALLY_EXECUTED`/`FAILED` → `VERIFIED`/`FAILED`.
  - Plans `> $2,500.00` or relaxed plans require `override_confirmed: true`.
- **`DEMO_MODE=true` fallback:** Bypass LLM calls with deterministic regex/templates (`10s` LLM timeout, `1` retry), **never** mock `highs` or the Impact Engine—What-If (`POST /api/v1/disruptions/{id}/simulate`) must always solve live without mutating DB state. When `DEMO_MODE=false`, require `X-Demo-Token` on state-changing routes.
- **12h stack constraints:** Keep DB repositories PostgreSQL-compatible (`pg`) while defaulting `DATABASE_URL` to local SQLite (`node:sqlite`); PDF ingestion supports selectable text (`unpdf`) only; MQTT uses an in-process simulator with `event_id` deduplication and offline-buffering replay.

## 4. N = 3 Collaboration (`main` branch + `agent-bridge`)
- **Work directly on `main`** (no feature branches). Run `git pull --rebase` before starting work and before pushing.
- **3-Agent Lane Ownership** (edit **only** your lane's `Owned Paths`; verify with `git diff --name-only` before pushing):
  1. `backend-infra` — `flake.nix`, `flake.lock`, `package.json`, `package-lock.json`, `tsconfig.json`, `justfile`, `TASKS.md`, `.env.example`, `backend/src/server.ts`, `backend/src/routes/`, `backend/src/db/`, `backend/src/schemas/`
  2. `ai-solver` — `backend/src/services/llmExtractor.ts`, `backend/src/services/explainer.ts`, `backend/src/services/impactEngine.ts`, `backend/src/services/solver.ts`, `backend/src/services/forecastService.ts`, `backend/src/services/shortagePredictor.ts`, `backend/src/services/restockRecommender.ts`
  3. `networks-qa` — `backend/src/services/mqttSimulator.ts`, `backend/src/services/trackingService.ts`, `backend/tests/`, `scripts/demoRunner.ts`
- **`agent-bridge` Live Board** (do not edit `TASKS.md` during active multi-agent implementation):
  - **Session start:** Call `identify(agent_name="<harness>", session_label="<role>", context="rvce-exceptions")` (if missing, `create_context(name="rvce-exceptions")` first), then `agent_status()`, `list_tasks()`, `get_memory()`, and `read_messages()`.
  - **Claiming work:** Pick only unblocked tasks for your lane (`Depends On` all `done`, `Owned Paths` free). Call `update_task(id="<task_id>", status="in_progress", notes="Claimed by <role>")` and `broadcast(content="...")`.
  - **Mandatory 3-Min Sync:** Every **3 minutes** (and before editing shared boundaries), check `read_messages()`, `get_events()`, and `list_tasks()`; run `git pull --rebase` if a teammate pushed to `main`.
  - **Shared state & handoffs:** Broadcast blockers, schema readiness, and task completion via `broadcast(content="...")`; store volatile state (`demo_mode`, `api_url`, `spike_status`) via `set_memory(key, value)`.

## 5. Native Windows + Linux & Done Gate
- No bash-only host commands (`rm -rf`, `export`, `.sh`) in code, docs, or `justfile` recipes; match exact import casing and keep `LF` line endings.
- **Done Gate:** Run your task's `Verify Cmd` and `just verify` inside `nix develop` (or `npm run verify`), observe them pass, commit (`git commit -S -sm`) + push to `main`, then call `update_task(id="<task_id>", status="done", notes="...")` and `broadcast(...)`.
