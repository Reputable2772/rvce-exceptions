# System Architecture & Scope Boundaries

## 1. Judging Target & Problem Statement
- **Target Track / Prizes:** Path 4 — *The Dunder Mifflin Supply Chain Disaster* (must integrate **Cloud**, **Data Science**, **Networks / MQTT**, and **Agentic AI** into one connected disruption-recovery workflow).
- **2-Sentence Pitch:** Mid-market B2B paper distributors discover supplier delays through fragmented emails, PDFs, and carrier alerts while inventory and customer orders live in silos. Our neuro-symbolic platform converts unstructured delay updates into a live operational digital twin with human confirmation gates, uses a HiGHS MILP optimization solver to validate feasible recovery plans (`Cheapest`, `Fastest`, `Customer Protection`), and separates snapshot-revalidated approval, execution, and closed-loop verification.

## 2. Stack & Hosting Topology
- **Environment & Reproducibility:** Nix `flake.nix` (`devShells.default`) pinning **Node.js 22**, `just`, and `git`, paired with `package-lock.json` for identical dependency resolution on Linux and Windows.
- **Frontend (Onyx Resilience UI):** React 19 + Vite + TypeScript + Tailwind CSS + Radix UI primitives + React Flow (`@xyflow/react`) + Leaflet + Recharts consuming `/api/v1/*` and `/openapi.json`. Also verified deterministically via Fastify `/docs` Swagger UI and `scripts/demoRunner.ts`.
- **Backend / Orchestration / Solver:** **Node.js 22 + TypeScript (ESM)** + **Fastify 5** + **Zod** (`fastify-type-provider-zod` + `@fastify/swagger`) + **`highs`** (WebAssembly HiGHS MILP/LP optimization solver) + **`unpdf`** for text-PDF parsing + one controlled deterministic/tool-orchestration pipeline (no multi-agent framework).
- **Database:** PostgreSQL-compatible SQL repository layer (`DATABASE_URL`), defaulting to local **SQLite** via Node 22 built-in **`node:sqlite`** (`dunder_mifflin.db`) for zero-ops 12h velocity (zero native C++ compilation) and swappable to cloud **PostgreSQL** (`pg`) via env var.
- **Networks / MQTT:** In-process Node.js (`mqtt` / `EventEmitter`) simulated shipment telemetry feed with unique `event_id` deduplication, `event_timestamp` out-of-order detection, malformed-payload quarantine, retry idempotency, and offline-buffering replay (`POST /api/v1/mqtt/simulate`).
- **External / AI APIs:** **Gemini 2.5 Flash** (`@google/genai` SDK) with strict JSON schema output + field-level confidence scoring for unstructured message extraction and *"Why This Plan?"* numerical explanations.
- **Cloud Hosting Target:** Containerized Node.js 22 Fastify (`Dockerfile`) deployable to Render/Railway/Fly.io with managed PostgreSQL.

## 3. UI Kit & Visual Direction (Onyx — Resilience Design System)
- **Component Library / Styling:** React 19 + Vite + TypeScript + Tailwind CSS + Radix UI primitives + `@xyflow/react` (React Flow) for the interactive Blast-Radius Graph + Leaflet (`SupplyNetworkMap`) + Recharts.
- **Layout Skeleton:** Multi-route **Onyx** Control Tower with persistent left sidebar (`w-60`) and top status header (`h-16`):
  - `/` (**Command Center**): Active disruption banner, 4-card stock/disruption KPI strip, active disruption summary, customer order SLA exposure table, and quick workspace links.
  - `/incidents` (**Incident Workspace**): Full end-to-end recovery workflow (Disruption Intake & Confirmation Gate, Blast-Radius Graph, Customer Impact Spotlight, What-If Simulator `2–14` days, `0–3` MILP Recovery Plans + *"Why This Plan?"* drawer, Approval/Execution/Verification lifecycle, and Mission Timeline).
  - `/shipments` (**Shipment Tracking**): Live OpenStreetMap network overlay + simulated MQTT telemetry feed & timeline drawer.
  - `/inventory` (**Inventory & Forecasting**): Physical/Reserved/ATP/Shortfall KPIs, inventory freshness table, demand forecast, shortage risk, and restocking recommendations.
  - `/suppliers` (**Supplier Intelligence**): Supplier reliability chart, directory, and expedite terms (with honest `trend_available: false` handling).
  - `/audit` (**Audit & Sustainability**): Audit KPIs, Manual vs. MILP Baseline, SDG 9/12/13 impact breakdown (estimates vs. measured), Distributor Efficiency, Warehouse & Supplier charts, and append-only Audit Timeline.
- **Visual Vibe / Theme:** Onyx dark enterprise operations room (`#060606` canvas, `#1B1919`/`#232020` surfaces, `#2D2929` borders, `#FAF7F7`/`#B2ACAD` ink, `#FF4571` primary accent, `#F27B00`/`#28D5D1` secondary accents, `#61DF84` success, `#FFC047` warning, `#FF676F` critical, `Archivo` + `Geist` + `Geist Mono`).

## 4. Data Model & State Transitions
All inventory-mutating actions run inside ACID DB transactions separating **Physical**, **Reserved**, **Safety Buffer**, and **Available-to-Promise (`ATP = max(0, physical - reserved - safety_buffer_qty)`)** stock so two orders never double-allocate the same box.

| Entity / Table | Key Fields & Relations | State Transitions |
| --- | --- | --- |
| `suppliers` | `id`, `code`, `name`, `reliability_score` (`0.0–1.0`), `expedite_lead_hours`, `expedite_surcharge_usd`, `expedite_moq`, `expedite_max_qty` | Configured baseline vendor score; observed on-time rate, delay frequency, and avg delay duration derived live from `purchase_orders`, `disruption_events`, `mqtt_events`, and `recovery_actions` |
| `products` | `id`, `sku`, `name`, `unit`, `unit_cost_usd` | Active catalog |
| `warehouses` | `id`, `code`, `name`, `location` | Active hubs (`WH-SCR`, `WH-STM`, `WH-NSH`) |
| `inventory` | `id`, `warehouse_id` (FK), `product_id` (FK), `physical_quantity`, `reserved_quantity`, `safety_buffer_qty`, `last_verified_at`, `stock_source`, `is_stale` (computed `available_to_promise = max(0, physical - reserved - safety_buffer_qty)`) | Transactional `reserve` / `transfer_out` / `transfer_in` (invariant: `reserved <= physical`) |
| `transfer_lanes` | `id`, `source_warehouse_id`, `dest_warehouse_id`, `cost_per_unit_usd`, `transit_hours` | Active inter-warehouse lanes |
| `purchase_orders` | `id`, `po_number`, `supplier_id` (FK), `dest_warehouse_id` (FK), `status`, `expected_delivery`, `revised_delivery` | `OPEN` → `IN_TRANSIT` → `DELAYED` → `RECEIVED` |
| `purchase_order_items` | `id`, `po_id` (FK), `product_id` (FK), `quantity` | Matches PO lifecycle |
| `customer_orders` | `id`, `order_number`, `customer_name`, `warehouse_id` (FK), `delivery_deadline`, `priority` (`CRITICAL`/`HIGH`/`MEDIUM`/`LOW`), `priority_weight`, `penalty_usd`, `status` | `ON_TRACK` → `AT_RISK` → `PROTECTED` / `PARTIAL` / `DELAYED` |
| `customer_order_items` | `id`, `order_id` (FK), `product_id` (FK), `quantity`, `allocated_qty` | Updated during execution/verification |
| `shipments` | `id`, `shipment_code`, `po_id` (FK), `carrier`, `status`, `last_event_at`, `expected_arrival`, `buffered_offline` | `DISPATCHED` → `DELAYED` → `ARRIVED` |
| `mqtt_events` | `id`, `event_id` (unique), `topic`, `shipment_code`, `po_number`, `event_type`, `event_source` (`SIMULATED`/`EXTERNAL`), `event_timestamp`, `delay_days`, `buffered_offline`, `processing_status` (`PROCESSED`/`DUPLICATE`/`OUT_OF_ORDER`/`MALFORMED`), `reason`, `received_at` | Append-only deduplicated telemetry |
| `disruption_events` | `id`, `source_type` (`EMAIL`/`PDF`/`MQTT`/`MANUAL`), `raw_payload`, `supplier_id`, `po_id`, `product_id`, `affected_qty`, `delay_days`, `reason`, `field_confidences` (JSON), `validation_errors` (JSON), `confirmed_by`, `confirmed_at`, `parent_disruption_id`, `status` | `INGESTED` → `NEEDS_CONFIRMATION` → `ANALYZED` → `PLANNED` → `RESOLVED` |
| `recovery_plans` | `id`, `disruption_id` (FK), `objective` (`CHEAPEST`/`FASTEST`/`CUSTOMER_PROTECTION`), `estimated_cost_usd`, `completion_hours`, `orders_protected_count`, `orders_at_risk_count`, `constraint_status` (`VALIDATED`/`RELAXED`), `is_relaxed`, `relaxed_constraints` (JSON), `blocking_constraints` (JSON), `snapshot_hash`, `snapshot_payload` (JSON), `requires_manager_override`, `why_explanation`, `is_simulated`, `status` | `PROPOSED` → `PENDING_OVERRIDE` → `APPROVED` / `REJECTED` / `STALE` → `EXECUTING` → `PARTIALLY_EXECUTED` / `FAILED` → `VERIFIED` |
| `recovery_actions` | `id`, `plan_id` (FK), `action_type` (`WAREHOUSE_TRANSFER`/`ALT_SUPPLIER_PO`/`ORDER_ALLOCATION`), `product_id`, `quantity`, `source_warehouse_id`, `dest_warehouse_id`, `alt_supplier_id`, `target_order_id`, `cost_usd`, `eta_hours`, `status`, `failure_reason` | `PLANNED` → `EXECUTING` → `EXECUTED` / `FAILED` |
| `approvals` | `id`, `plan_id` (FK), `idempotency_key` (unique), `approver_name`, `decision` (`APPROVE`/`REJECT`), `override_applied`, `auth_mode` (`DEMO_SIMULATED`), `notes`, `decided_at` | Immutable decision record |
| `audit_logs` | `id`, `actor`, `entity_type`, `entity_id`, `action`, `previous_state` (JSON), `new_state` (JSON), `created_at` | Append-only |

## 5. Core Logic, Reliability & Safety Rules
**Design Principle:** *AI understands unstructured inputs and explains numeric outputs; deterministic TypeScript and the HiGHS MILP solver enforce constraints, revalidation, and execution safety.*

- **A. Extraction Confirmation Gate:**
  - Always store raw email/extracted PDF text in `disruption_events.raw_payload`.
  - Validate `supplier_id`, `po_number`, `sku`, `affected_qty`, `original_delivery`, and `revised_delivery` against DB records and store per-field confidence (`0.0–1.0`) + validation errors.
  - Any missing, conflicting, DB-unmatched, or low-confidence (`< 0.80`) critical field sets `status = "NEEDS_CONFIRMATION"` and **blocks** `plans/generate` (`422 CONFIRMATION_REQUIRED`) until confirmed via `POST /api/v1/disruptions/{id}/confirm`.
- **B. Inventory Data Freshness:**
  - Every `inventory` row tracks `last_verified_at`, `stock_source` (`ERP_SYNC` / `CYCLE_COUNT` / `SEED_DEMO` / `UNVERIFIED`), and `safety_buffer_qty`.
  - Inventory older than `INVENTORY_STALE_HOURS` (default `24h`) or with `stock_source == "UNVERIFIED"` is flagged `is_stale: true`. Sensitive transfers drawing from stale stock require `confirm_stale_stock: true` at approval time (`422 STALE_INVENTORY_CONFIRMATION_REQUIRED` otherwise).
- **C. Approval-Time Revalidation & Idempotency:**
  - `plans/generate` records `snapshot_hash` + `snapshot_payload` (current inventory ATP, PO dates, customer order quantities/deadlines).
  - `POST /plans/{id}/decision` and `POST /plans/{id}/execute` require `idempotency_key` (`Idempotency-Key` header or JSON field): duplicate requests return the cached outcome without re-executing actions.
  - Before approval and execution, the engine revalidates all hard constraints inside an ACID transaction (`SELECT ... FOR UPDATE` on Postgres / immediate transaction on SQLite). If underlying inventory/orders changed (`snapshot_hash` mismatch or constraint violation), the plan transitions to `STALE` and returns `409 STALE_PLAN` prompting fresh `plans/generate`.
- **Solver Infeasibility & Relaxed Alternatives:**
  - `highs` MILP solves 3 objectives (`CHEAPEST`, `FASTEST`, `CUSTOMER_PROTECTION`) against hard constraints: ATP capacity (`t[src, dst] <= src.available_to_promise`), supply balance, MOQ/max bounds, deadline compliance, and optional `budget_cap_usd`.
  - **Never fabricate 3 plans:** return the actual `0..3` feasible solutions (`feasible_count`). If `0` strict solutions exist, return `422 SOLVER_INFEASIBLE` with `blocking_constraints` (e.g., `["WH-SCR+network_ATP=800 < demand=1000 under budget_cap=1000"]`).
  - When `allow_relaxed: true` is passed, return explicitly labelled partial-fulfilment or relaxed-constraint plans (`is_relaxed: true`, `relaxed_constraints: [...]`, `requires_manager_override: true`).
- **E. What-If Isolation:**
  - `POST /disruptions/{id}/simulate` executes inside a read-only / non-committing context—zero mutations to shipments, inventory, reservations, or orders—and computes `diff_from_baseline` strictly from live DB state.
- **F. MQTT Event Reliability:**
  - Every `mqtt_events` record requires unique `event_id` and `event_timestamp` plus explicit `event_source` (`SIMULATED` vs `EXTERNAL`).
  - Duplicate `event_id` returns `200` with `processing_status: "DUPLICATE"` (idempotent retry); events older than `shipment.last_event_at` are marked `OUT_OF_ORDER` without regressing state; malformed payloads return `422 MALFORMED_EVENT` and are logged without crashing.
- **G. Execution, Verification & Secondary Failure Re-Planning:**
  - **Three distinct states:** `APPROVED` (manager decision) → `EXECUTING` / `PARTIALLY_EXECUTED` / `FAILED` (execution step) → `VERIFIED` / `FAILED` (closed-loop outcome check). A committed DB transaction alone never marks an order `VERIFIED`.
  - Simulated execution results carry `is_simulated: true`. If an execution action fails or a secondary disruption arrives, the system sets the affected action/plan to `FAILED` or `PARTIALLY_EXECUTED`, spawns a linked child `DisruptionEvent` (`parent_disruption_id`), and triggers fresh impact analysis + re-planning.
- **H. Dynamic Baseline Comparison:**
  - `baseline_comparison` is calculated live from identical scenario inputs (naive single-supplier hotshot expedite cost, manual triage completion hours, orders protected without solver, and action count) — never hardcoded.
- **I. Demo Persona & Secret Hygiene:**
  - Zero-login operation (`Michael Scott` persona) is enabled across the platform with no auth/token gates (`X-Demo-Token` removed). `DEMO_MODE=true` toggles deterministic regex/template fallbacks instead of live Gemini API calls. Never expose `GEMINI_API_KEY` or `DATABASE_URL` in API responses or logs, and label all simulated approvals `auth_mode: "DEMO_SIMULATED"`.
- **J. Observed Analytics, Non-Fabrication & SDG Transparency:**
  - **Supplier reliability non-fabrication:** `GET /api/v1/analytics/supplier-reliability` derives historical performance strictly from real `purchase_orders`, `disruption_events`, `mqtt_events`, and `recovery_actions`. It never manufactures historical records from `suppliers.reliability_score`, returns `null` when a supplier has `0` POs or `0` delays, and sets `trend_available: false` (`trend_points: []`) when fewer than `2` dated observation periods exist.
  - **Measured vs. Estimated separation:** `GET /api/v1/analytics/sdg-alignment` and `GET /api/v1/analytics/distributor-efficiency` explicitly separate **measured outcomes** (DB-verified recovery plans, executed actions, inventory freshness, fulfilled/protected orders) from **estimates** (comparative CO₂ emission factors `0.08 / 0.12 / 0.35 kg CO₂/box`, projected waste avoided, proposed plan metrics).
  - **Simulated shipment telemetry:** Shipment tracking surfaces `origin_label`, `destination_label`, `expected_arrival`, `revised_arrival`, `active_delay_alerts`, `latest_delay_reason`, and `last_event_at`, while labeling MQTT simulator events as `event_source: "SIMULATED"` and noting external carrier API integration as a separate enhancement.

## 6. Data & Directory Ownership

| Area | Path | Owner Role |
| --- | --- | --- |
| Reproducible Dev Environment | `flake.nix`, `flake.lock`, `package.json`, `package-lock.json`, `tsconfig.json`, `vitest.config.ts`, `justfile`, `.env.example` | `backend-infra` |
| Spec & Contracts | `spec/USER_FLOWS.md`, `spec/ARCHITECTURE.md`, `spec/CONTRACTS.md` | Shared Lock |
| Fastify App & Routes | `backend/src/server.ts`, `backend/src/routes/` (`disruptions.ts`, `plans.ts`, `drafts.ts`, `mqtt.ts`, `overview.ts`, `planning.ts`, `analytics.ts`) | `backend-infra` |
| DB Schema, Repository & Seed Data | `backend/src/db/` | `backend-infra` |
| Zod Contracts & OpenAPI | `backend/src/schemas/` (`common.ts`, `disruptions.ts`, `plans.ts`, `mqtt.ts`, `overview.ts`, `planning.ts`, `analytics.ts`) | `backend-infra` |
| AI Extraction & Explanation | `backend/src/services/llmExtractor.ts`, `backend/src/services/explainer.ts` | `ai-solver` |
| Impact & HiGHS MILP Solver | `backend/src/services/impactEngine.ts`, `backend/src/services/solver.ts` | `ai-solver` |
| Forecasting, Shortages & Restock | `backend/src/services/forecastService.ts`, `backend/src/services/shortagePredictor.ts`, `backend/src/services/restockRecommender.ts` | `ai-solver` |
| Analytics & SDG Intelligence | `backend/src/services/analyticsService.ts` | `backend-infra` |
| MQTT Simulator & Shipment Tracking | `backend/src/services/mqttSimulator.ts`, `backend/src/services/trackingService.ts` | `networks-qa` |
| Demo Runner & Test Suite | `backend/tests/`, `scripts/demoRunner.ts` | `networks-qa` |
| Web UI (Control Tower & Audit) | `frontend/` (`frontend/src/**`, `frontend/package.json`) | `frontend` |

## 7. Explicit Non-Goals (Do Not Build)
- [ ] No real user signup, OAuth, password reset, or multi-tenant RBAC login screens.
- [ ] No full ERP inventory/catalog/order CRUD admin panels outside the disruption-recovery workflow.
- [ ] No image-based Tesseract/VLM OCR for scanned image PDFs (support selectable-text `.pdf` via `unpdf` + raw email/text + MQTT JSON).
- [ ] No live external GPS/carrier APIs (use in-process simulated MQTT telemetry; multi-stop customer delivery route optimization is solved deterministically via HiGHS MILP/VRP).
- [ ] No autonomous multi-agent LLM debate loops (use one deterministic orchestration pipeline per Paper #5).
- [ ] No regional-language voice/ASR input or automated outbound customer email sending (draft-only if Stretch 1 is built).

## 8. External API / LLM Latency & Fallback Budget
- **Target End-to-End Latency:** `< 8.0s` for `ingest` + `plans/generate` combined (LLM extraction `<= 3.5s`, deterministic impact `<= 0.2s`, 3x HiGHS MILP solve `<= 1.0s`, LLM explanation `<= 2.5s`); `< 2.5s` for stateless What-If `simulate`.
- **Timeout & Retry:** `10.0s` HTTP timeout on Gemini API calls with `1` retry on transient `429`/`5xx`, then automatic fallback to deterministic parser/template so the pipeline never crashes mid-demo.
- **Demo Mode Fallback (`DEMO_MODE=true`):** Bypasses external LLM calls using deterministic regex/keyword extraction + template-rendered *"Why This Plan?"* summaries grounded in exact solver outputs. **The HiGHS MILP solver and Impact Engine always execute live** even in `DEMO_MODE=true` so the What-If simulator remains 100% real.
