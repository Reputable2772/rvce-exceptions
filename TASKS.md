# TASKS.md — Path-Locked Pull Queue

## Team / Worker Topology

- **Mode & Scale:** `team` (`N = 3` concurrent agents / sessions on `main`)
- **Integrator / Merge Owner:** `backend-infra` *(Owns `main` integration, `flake.nix`, `package.json`, `justfile`, `backend/src/schemas/`, `backend/src/db/`, and `/api/v1/` route wiring)*
- **Active Workers:**
  - `backend-infra` — Node.js 22 / TypeScript infra, SQLite (`node:sqlite`) + PostgreSQL (`pg`) repository, Zod/OpenAPI contracts, Fastify routes, confirmation gate, `$2,500` & stale-stock overrides, snapshot revalidation, idempotency, separate execute/verify
  - `ai-solver` — `unpdf` + Gemini 2.5 Flash extractor (`field_confidences` + `DEMO_MODE=true` fallback), *"Why This Plan?"* explainer, deterministic Blast-Radius impact engine (freshness/safety buffers), `highs` MILP 3-objective solver (`0..3` feasible plans, `blocking_constraints`, `allow_relaxed`), stateless What-If `diff_from_baseline`, dynamic 4-metric baseline comparison
  - `networks-qa` — In-process MQTT simulator (`event_id` dedup, `OUT_OF_ORDER`, `MALFORMED_EVENT`, `event_source`, offline buffering), contract/seed/acceptance test suite (`§5 #1–12`), repeatable `scripts/demoRunner.ts`
- **Deferred Track (Out of Active Queue):** `frontend/` *(intentionally deferred to a separate task split after backend stabilization)*

---

## Claiming Rules

1. Never edit `TASKS.md` during active multi-agent implementation — use `agent-bridge` (`context="rvce-exceptions"`) as the live board.
2. Only claim a task if all `Depends On` tasks are `done` and `Owned Paths` do **not** overlap any task currently `in_progress`.
3. Work strictly inside your task's `Owned Paths` (`git diff --name-only` before pushing to `main`).
4. Run `Verify Cmd` + `npm run verify` inside `nix develop` (or directly with `npm` on Windows) and observe them pass before committing (`git commit -S -sm`), pushing, and marking `done` on `agent-bridge`.

---

## Task Queue

| ID | Wave | Task | Role | Depends On | Owned Paths | Mock / Contract | Verify Cmd | Claimed By | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `T-01` | `W0` | Bootstrap Node.js 22 + TypeScript (`flake.nix`, `package.json`, `package-lock.json`, `tsconfig.json`, `justfile`, `.env.example`, `TASKS.md`, git `main`), `/api/v1/health` skeleton & `highs` MILP smoke test | `backend-infra` | — | `flake.nix`, `package.json`, `package-lock.json`, `tsconfig.json`, `justfile`, `.env.example`, `.gitignore`, `TASKS.md`, `backend/src/server.ts`, `backend/tests/health.test.ts` | `spec/CONTRACTS.md` (`GET /api/v1/health`) | `npm run smoke-spike && npm run verify` | `backend-infra` | `done` |
| `T-02` | `W0` | Implement SQLite (`node:sqlite`)/Postgres (`pg`) schema (16 tables incl. `safety_buffer_qty`, `last_verified_at`, `stock_source`, `field_confidences`, `snapshot_hash`, `idempotency_key`, `event_id`), Zod contracts & error enums, and idempotent `seed.ts --reset` Dunder Mifflin fixtures | `backend-infra` | `T-01` | `backend/src/db/`, `backend/src/schemas/` | `spec/ARCHITECTURE.md` §4–5 & `spec/CONTRACTS.md` §1, §3 | `npm run seed && npm run typecheck` | `unclaimed` | `todo` |
| `T-03` | `W1` | Implement `unpdf` + `@google/genai` extractor (`field_confidences`, DB cross-check routing `NEEDS_CONFIRMATION`, `10s`/1-retry, `DEMO_MODE=true` regex + `dunder_mifflin_ambiguous` preset) & *"Why This Plan?"* explainer | `ai-solver` | `T-01` | `backend/src/services/llmExtractor.ts`, `backend/src/services/explainer.ts`, `backend/tests/aiServices.test.ts` | `spec/CONTRACTS.md` (`ingest`, `why_explanation`) & `§5 A` | `npx vitest run backend/tests/aiServices.test.ts` | `unclaimed` | `todo` |
| `T-04` | `W1` | Implement Blast-Radius impact engine (freshness/staleness + `safety_buffer_qty`), `highs` MILP 3-objective solver (`0..3` non-fabricated plans, `blocking_constraints`, `allow_relaxed`, `snapshot_hash`), stateless What-If (`diff_from_baseline`), and dynamic 4-metric `baseline_comparison` | `ai-solver` | `T-01` | `backend/src/services/impactEngine.ts`, `backend/src/services/solver.ts`, `backend/tests/solver.test.ts` | `spec/CONTRACTS.md` (`blast-radius`, `plans/generate`, `simulate`) & `§5 B,D,E,H` | `npx vitest run backend/tests/solver.test.ts` | `unclaimed` | `todo` |
| `T-05` | `W1` | Implement in-process MQTT shipment telemetry simulator (`event_id` deduplication, `event_timestamp` `OUT_OF_ORDER` detection, `MALFORMED_EVENT` quarantine, `event_source`, `buffered_offline` replay) | `networks-qa` | `T-01` | `backend/src/services/mqttSimulator.ts`, `backend/tests/mqtt.test.ts` | `spec/CONTRACTS.md` (`POST /api/v1/mqtt/simulate`, `GET /api/v1/mqtt/events`) & `§5 F` | `npx vitest run backend/tests/mqtt.test.ts` | `unclaimed` | `todo` |
| `T-06` | `W1` | Add DB/seed ATP, freshness, and idempotent `--reset` invariant tests (`backend/tests/modelsSeed.test.ts`) and scaffold repeatable `scripts/demoRunner.ts` | `networks-qa` | `T-02` | `backend/tests/modelsSeed.test.ts`, `scripts/demoRunner.ts` | `spec/CONTRACTS.md` §3 Dunder Mifflin fixtures | `npx vitest run backend/tests/modelsSeed.test.ts` | `unclaimed` | `todo` |
| `T-07` | `W2` | Wire Fastify `/api/v1/disruptions/*` (`ingest`, `confirm` gate blocking `NEEDS_CONFIRMATION`, `blast-radius`, `plans/generate`, `simulate`), `/api/v1/mqtt/*`, and `DEMO_MODE=false` `X-Demo-Token` auth guard (`§5 A,I`) | `backend-infra` | `T-02`, `T-03`, `T-04`, `T-05` | `backend/src/routes/disruptions.ts`, `backend/src/routes/mqtt.ts`, `backend/src/routes/authGuard.ts`, `backend/src/server.ts` | `spec/CONTRACTS.md` §2 (`disruptions/*`, `mqtt/*`) | `npm run typecheck` | `unclaimed` | `todo` |
| `T-08` | `W2` | Wire `/api/v1/plans/{id}/decision` (`idempotency_key`, `409 STALE_PLAN` snapshot revalidation, `$2,500`/relaxed/`confirm_stale_stock` overrides), `/execute` (`EXECUTING`/`PARTIALLY_EXECUTED`/`FAILED` + secondary-failure `replan_disruption_id`), `/verify` (separate closed-loop check), `/overview`, `/audit-logs`, and `/demo/reset` (`§5 B,C,G,I`) | `backend-infra` | `T-02`, `T-04`, `T-07` | `backend/src/routes/plans.ts`, `backend/src/routes/overview.ts` | `spec/CONTRACTS.md` §2 (`plans/*`, `overview`, `audit-logs`, `demo/reset`) | `npm run typecheck` | `unclaimed` | `todo` |
| `T-09` | `W2` | Implement full 12-criterion E2E acceptance test suite (`§5 #1–12`: confirmation gate, infeasibility, What-If isolation/diff, stale plan `409`, idempotent retry, separate execute/verify, secondary-failure replan, baseline calculation) & finalize repeatable `scripts/demoRunner.ts` | `networks-qa` | `T-06`, `T-07`, `T-08` | `backend/tests/e2eApi.test.ts`, `scripts/demoRunner.ts` | `spec/USER_FLOWS.md` §2 & Acceptance Criteria `§5 #1–12` | `npm run verify` | `unclaimed` | `todo` |
| `T-10` | `S` | Stretch 1: Customer Communication Draft Generator (`POST /api/v1/plans/{plan_id}/customer-drafts`, `DRAFT` state only) | `ai-solver` | `T-08`, `T-09` | `backend/src/services/customerDrafts.ts`, `backend/src/routes/drafts.ts`, `backend/tests/customerDrafts.test.ts` | `spec/USER_FLOWS.md` §3 Stretch 1 | `npx vitest run backend/tests/customerDrafts.test.ts` | `unclaimed` | `todo` |
