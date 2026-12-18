# Google Stitch Design Prompt — Dunder Mifflin Disruption-Recovery Platform

**Purpose:** This is a design-generation artifact for Google Stitch only. It describes the frontend UI design for the Dunder Mifflin Paper Distribution disruption-recovery platform. Do NOT produce any frontend code changes from this prompt; it is intended to be pasted into Google Stitch to generate UI mockups/screens.

**Grounding:** All features, flows, statuses, API contracts, and data shapes below are locked to `spec/CONTRACTS.md`, `spec/ARCHITECTURE.md`, `spec/USER_FLOWS.md`, and the existing `frontend/src/` codebase (React 19 + Vite + TypeScript + Tailwind + shadcn/ui + @xyflow/react + framer-motion + TanStack Query + lucide-react).

---

## Design Identity & Visual Theme

- **Product name (display):** Dunder Mifflin Recovery Command Center (zero-login "Michael Scott" operations persona; `DEMO_MODE=true` by default).
- **Tone:** Mid-market B2B operational cockpit — clean, enterprise, trustworthy, high-signal/low-noise. Not a consumer app. Judicial/demo-friendly (built for a hackathon judging walkthrough).
- **Color palette (tailwind arbitrary values used in existing frontend):**
  - Ink/dark text: `#172338`
  - Primary blue: `#1769AA` (buttons, active states, selected plan borders, links)
  - Secondary blue: `#12558C`
  - Success green: `#159B72` (verified, on-track, protected)
  - Warning amber: `#E9A23B` (at-risk, relaxed constraints, stale inventory)
  - Critical red: `#E45B6B` (failed, infeasible, blocking errors)
  - Light borders: `#DCE4EE` / `#DCE6F2`
  - Light fill: `#F8FBFF` (comparison table strip), `#E5F2FC` (selected-plan chip), `#EAF2FB` (table header)
  - Muted text: `#8290A3`, `#52627A`, `#5F7390`
  - Micro dot colors on status pills: neutral `#8290A3`, primary `#1769AA`, secondary `#12558C`, success `#159B72`, warning `#E9A23B`, critical `#E45B6B`
- **Typography:** Clean sans-serif (Inter via Tailwind). Data-heavy values use `font-mono tabular-nums` for costs/qty/hours. Captions at `text-[11px]` / `text-xs` in `#8290A3`/`#5F7390`.
- **Decorative motif:** Subtle SVG page-header globe watermark (`pointer-events-none`, `text-[#1769AA]/12`, `absolute right-0 top-0`) behind each page header — abstract globe with circles/ellipses. Use sparingly as a background brand element.
- **Motion:** Framer-motion staggered entrance (`staggerChildren: 0.04`), item fade-in with slight `y: 6` lift, `duration: 0.18` ease `[0.16, 1, 0.3, 1]`. Skeleton placeholders during loading.
- **Components:** shadcn/ui primitives (Card, Button, Input, Textarea, Tabs, Slider, Badge, Tooltip, Toast, Skeleton, Dialog). `cn()` utility + Tailwind `className` compositing.
- **Layout system:** 3-zone layout per `spec/ARCHITECTURE.md` §3:
  1. Left rail: disruption intake + controls (narrow, sticky-ish).
  2. Center: hero operational area (blast-radius graph, KPI strip, plans workspace).
  3. Right rail: what-if simulator + inspection detail.
  Responsive: single-column on mobile, `md:`/`lg:` grid splits on desktop.

---

## Core Features (UI to Generate)

### 1. Recovery Command Center (`/`) — Operational Cockpit

Single-screen cockpit. Header: "Recovery Command Center" (`text-2xl font-bold tracking-tight #172338`) + "Operational" status pill (success green) + one-line subtitle. Globe watermark behind header.

Zones:
- **Left rail — Disruption Intake Panel:**
  - Tabs: Email / PDF / Preset.
  - Email tab: large textarea for raw supplier-delay email text + "Ingest" primary button.
  - PDF tab: drag/drop upload zone (`.pdf` selectable-text only via `unpdf`; no image OCR) + "Ingest" button.
  - Preset tab: two preset chips — "Seeded 5-Day Delay (Clear)" and "Ambiguous Notice (Gate Test)" + load buttons.
  - Confirmation form (shown when `NEEDS_CONFIRMATION`): fields supplier_id, po_number, sku, affected_qty, original_delivery, revised_delivery, confirmed_by (default "Michael Scott") + confirm button.
  - Ingest status pill + error toasts.
- **Center — Hero area:**
  - **Incident hero banner:** active-disruption selector dropdown (`{po_number ?? id} ({status})`) + "Operational" status.
  - **Operational KPI strip:** 4 KPI cards (Active Disruptions, Audit Events / Verified, Orders Protected, Latest Recovery Cost / Time) each with icon + big tabular-num value + status pill + micro-caption citing the API source (e.g., "From GET /api/v1/overview").
  - **Blast-Radius Graph:** `@xyflow/react` directed network diagram. Layout: Supplier → PO → SKU → Warehouse → Customer Orders. Nodes carry physical/reserved/safety_buffer_qty/available_to_promise/last_verified_at/stock_source/is_stale. Node cards on select. Mini-map + controls. Stale inventory nodes flagged with warning tone. Edge highlighting on path traversal.
  - **Inventory Impact Table:** warehouse-level ATP (`max(0, physical - reserved - safety_buffer_qty)`) with staleness warnings.
  - **Customer Impact Spotlight:** at-risk / newly-at-risk orders list.
  - **Recovery Mission Timeline:** chronological execution/verification steps for the selected plan.
- **Right rail — What-If Simulator Panel:**
  - Slider: delay days (baseline → 14), default to disruption's `delay_days`.
  - Budget cap input (optional USD).
  - "Allow relaxed constraints" toggle.
  - "Simulate" primary button + debounced re-simulate as slider moves.
  - History list of simulations (delay days, timestamp, shortfall delta boxes, cost delta USD, newly at risk count).
  - Result: recalculated blast radius + plans + `diff_from_baseline` (newly_at_risk_orders, shortfall_delta_boxes, cost_delta_usd, protected_count_delta) with explicit deltas. Stateless read-only — no DB mutation. `< 2.5s` target.

### 2. Recovery Plans Workspace

- Blocker banner when `status === NEEDS_CONFIRMATION`: amber warning "Plan generation is blocked while disruption ... is in NEEDS_CONFIRMATION. Confirm the extracted fields in the left rail first."
- "Allow relaxed" checkbox + "Generate Plans" primary button (disabled until confirmation cleared).
- 3 skeleton cards while generating.
- **Endpoint unavailable state:** card explaining `POST /api/v1/disruptions/{id}/plans/generate` not yet wired, with retry.
- **Solver infeasible state:** red alert "Solver Infeasible — 0 Strict Plans Available" + message + blocking constraints list (monospace) + "Retry with Relaxed Constraints" button (only when relaxed not already allowed).
- **Recovery Plan Scatter Plot:** x = completion hours, y = estimated cost, bubble size = orders protected, color by strategy (Cheapest/Fastest/Customer Protection). Select a plan to highlight.
- **Plan comparison table** (when >1 plan): Strategy | Est. Cost | Speed | Orders Protected | At Risk | Constraints (StatusPill: success for VALIDATED, warning for relaxed). Click row to select.
- **Plan cards grid** (1→1 col, 2→2 cols, 3→`md:2 2xl:3` cols): each card shows plan id (monospace micro), objective name, status pill, cost, hours, orders protected, at-risk count, `requires_manager_override` flag, approval threshold note (`> $2,500.00`), "Why This Plan?" explainer text, action buttons (Approve / Execute / Verify gated by state). Selected card gets blue border + `#E5F2FC` fill + shadow.
- Approval/override gates: plans over $2,500 or relaxed plans require manager override confirmation; stale-stock transfers require `confirm_stale_stock: true`. Idempotency key required on decision & execute. `409 STALE_PLAN` → prompt to regenerate.

### 3. Execution Lifecycle Bar

Horizontal stepped lifecycle for the selected plan:
`PROPOSED → PENDING_OVERRIDE → APPROVED/REJECTED/STALE → EXECUTING → PARTIALLY_EXECUTED/FAILED → VERIFIED/FAILED`
Current step highlighted. Each step shows icon + label. Failed/secondary-failure branches to re-plan with linked child disruption (`parent_disruption_id`). Execution carries `is_simulated: true` label in demo mode. `auth_mode: "DEMO_SIMULATED"` on approvals.

---

## Side Features (UI to Generate)

### 4. Audit Page (`/audit`) — Governance, Reliability & Baseline

Header: "Audit, Reliability & Baseline" + "Governance & Analytics" pill + subtitle. Globe watermark.

- **Row 1 — 4 KPI cards:** Active Disruptions; Audit Events / Verified (`{generated} / {verified}`); Orders Protected (`{n} / {total}`); Latest Recovery Cost / Time (baseline).
- **Row 2 & 3 — 2×2 grid of panels:**
  - **Manual vs. MILP Chart:** compares naive single-supplier hotshot expedite vs MILP solver (cost, orders protected, hours, action count) — live `baseline_comparison`, never hardcoded.
  - **Warehouse Inventory Chart:** warehouse inventory health (ATP, stale flags).
  - **Supplier Reliability Chart:** observed historical supplier performance from real PO/disruption/MQTT/recovery records. Non-fabricated: `null` when 0 POs or 0 delays; `trend_available: false` / empty trend points when <2 dated observation periods.
  - **Recovery Performance Chart:** plan execution outcomes over time.
- **Audit Timeline Table:** append-only audit logs (actor, entity_type, entity_id, action, previous_state, new_state, created_at).
- **Distributor Efficiency Intelligence:** warehouse-wise fulfilment / utilisation / transfer efficiency.
- **SDG Alignment (9/12/13):** explicit Measured Outcomes vs. Estimates separation (measured: DB-verified recovery plans, executed actions, inventory freshness, fulfilled/protected orders; estimates: comparative CO₂ factors 0.08/0.12/0.35 kg CO₂/box, projected waste avoided, proposed plan metrics).
- Health indicator showing `demo_mode` and component status (database, milp_solver, llm_provider, mqtt_simulator) from `GET /api/v1/health`.

### 5. Shipment Visibility Panel (within Command Center)

- Table of shipments: shipment_code, carrier, status, origin_label, destination_label, expected_arrival vs revised_arrival, delay alerts, latest_delay_reason, last_event_at.
- Chronological MQTT timeline per shipment.
- `event_source: "SIMULATED"` telemetry labeled clearly; external carrier API integration noted as a separate enhancement (non-goal).
- MQTT telemetry ticker (live simulated event stream with event_id deduplication: DUPLICATE / OUT_OF_ORDER / MALFORMED badges).

### 6. Forecasting, Shortages & Restocking (within Command Center)

- Demand forecast (weekly projections).
- Shortage predictions with stockout dates.
- Restocking recommendations table: SKU, warehouse, boxes, supplier/source, cost, expected shortage reduction, rationale, horizon, SDG estimates.

### 7. Customer Communication Drafts

- After a plan is verified: draft customer-specific ETA emails (`DRAFT` state) per affected order. Not auto-sent (draft-only). Explicitly sendable later.

---

## User Flows (UI States to Depict)

### Hero Flow (Email/PDF/MQTT → Verified Recovery)

1. **Ingest:** user pastes email / uploads PDF / loads preset → `POST /api/v1/disruptions/ingest`. Shows extraction with `field_confidences` (0.0–1.0 per field) and validation errors.
2. **Confirmation gate:** if any critical field missing/ambiguous/low-confidence (<0.80) → status `NEEDS_CONFIRMATION`, planning blocked. User reviews/corrects fields → `POST /api/v1/disruptions/{id}/confirm` → `ANALYZED`. Blast-radius graph + affected orders revealed.
3. **Inspect:** blast-radius graph highlights Supplier → PO → SKU → Warehouse → Customer Orders; ATP + staleness warnings shown.
4. **Generate plans:** `POST /api/v1/disruptions/{id}/plans/generate` → 0–3 genuinely feasible plans (never fabricated) with `blocking_constraints` if infeasible, or labelled `is_relaxed` alternatives. `why_explanation` + live `baseline_comparison` per plan.
5. **What-If:** slider 5d → 7d (and up to 14d) → `POST /api/v1/disruptions/{id}/simulate` → recalculated impact + plans + `diff_from_baseline`, read-only, no mutation.
6. **Approve:** `POST /api/v1/plans/{id}/decision` with `idempotency_key`; override gates ($2,500 / relaxed / stale stock); snapshot revalidation → `409 STALE_PLAN` if changed → regenerate. Immutable approval record (`auth_mode: "DEMO_SIMULATED"`) + audit log entry.
7. **Execute:** `POST /api/v1/plans/{id}/execute` with `idempotency_key`; ACID revalidation; `EXECUTING` → `PARTIALLY_EXECUTED` / `FAILED`. Secondary failure → child disruption + re-plan.
8. **Verify:** `POST /api/v1/plans/{id}/verify` → `VERIFIED` or `FAILED` (failure triggers re-plan). `VerificationReport` with protected/still-at-risk orders.

### Proactive Intelligence Flows
- Shipment tracking (`GET /api/v1/tracking/shipments` & `/{code}`).
- Demand forecast / shortage predictions / restock recommendations.
- Distributor efficiency, supplier reliability (non-fabricated), SDG measured-vs-estimated.
- Customer draft ETA emails post-verification.

---

## Error & Empty States (UI to Generate)

Use the unified error envelope `{ error: { code, message, details? } }` with these codes surfaced as toasts/inline alerts:
- `CONFIRMATION_REQUIRED` (amber) — planning blocked until confirm.
- `STALE_INVENTORY_CONFIRMATION_REQUIRED` (amber) — stale-stock transfer needs confirmation.
- `STALE_PLAN` (red) — snapshot changed; regenerate plans.
- `SOLVER_INFEASIBLE` (red) — 0 strict plans; show blocking constraints + relaxed retry.
- `APPROVAL_OVERRIDE_REQUIRED` (red) — plan > $2,500 or relaxed needs override.
- `DUPLICATE_IDEMPOTENCY_KEY` (neutral) — duplicate decision/execute ignored.
- `MALFORMED_EVENT` (red) — MQTT malformed payload logged, no crash.
- `NETWORK_ERROR` / `INTERNAL_ERROR` (red) — generic retry/toast.
- Empty: "Ingest or select an active disruption first to run the HiGHS MILP recovery solver." (centered, muted).
- Skeleton grids during loads (3 × h-52).

---

## Accessibility & Demo Notes

- Zero-login: no signup/login/OAuth/RBAC screens (explicit non-goal). Michael Scott persona always available in demo mode.
- `DEMO_MODE=true`: deterministic fallbacks; never mock the HiGHS solver or Impact Engine; What-If always live. Label simulated approvals/telemetry (`auth_mode: "DEMO_SIMULATED"`, `event_source: "SIMULATED"`, `is_simulated: true`).
- Never expose secrets (`GEMINI_API_KEY`, `DATABASE_URL`) in UI.
- Status pills use semantic tones with colored dot + optional tooltip. Use `aria-hidden` decorative icons; real labels visible.
- Latency targets for UI feedback: ingest+plans `< 8s`; simulate `< 2.5s`; show skeletons/spinners accordingly. 10s Gemini timeout with 1 retry → deterministic fallback so pipeline never crashes mid-demo.

---

**Deliverable for Stitch:** Generate screen mockups for `/` (Recovery Command Center — all zones) and `/audit` (governance panels), including the hero flow states (ingest → confirmation → blast radius → plans → what-if → approve → execute → verify), the shipment visibility panel, forecast/restock table, and customer drafts. Use the color palette, typography, 3-zone layout, decorative globe, shadcn/ui components, and framer-motion motion style described above.
