# Shared Contracts & Mock Fixtures

> **Contract-Lock Rule:** Never silently alter any route, payload field, status code, or schema below. Update this file + Zod schemas (`backend/src/schemas/`) first and notify the team (including the future Frontend split) before implementing changes.

## 1. Executable Schema Location
- **Shared API Schemas:** `backend/src/schemas/` (Zod schemas; Fastify + `fastify-type-provider-zod` + `@fastify/swagger` exposes live OpenAPI 3.1 at `/openapi.json` and Swagger UI at `/docs`).
- **Database Schema:** `backend/src/db/` (PostgreSQL-compatible SQLite via `node:sqlite` locally, swappable to `pg` via `DATABASE_URL`).
- **Seed Fixtures:** `backend/src/db/seed.ts` (idempotent Dunder Mifflin dataset shared by unit tests, `/docs`, and `scripts/demoRunner.ts`).

### Unified Error Response (`4xx` / `5xx`)
All API errors return this envelope:
```json
{
  "error": {
    "code": "SOLVER_INFEASIBLE",
    "message": "No strict recovery plan satisfies budget_cap=$1,000.00 with full deadline compliance.",
    "details": {
      "disruption_id": "dis_01JFX9K2M4",
      "budget_cap_usd": 1000.0,
      "blocking_constraints": ["min_transfer_plus_expedite_cost=1855.00 > budget_cap=1000.00"]
    }
  }
}
```
Standard error `code` enum: `VALIDATION_ERROR`, `NOT_FOUND`, `EXTRACTION_FAILED`, `CONFIRMATION_REQUIRED`, `STALE_INVENTORY_CONFIRMATION_REQUIRED`, `STALE_PLAN`, `DUPLICATE_IDEMPOTENCY_KEY`, `SOLVER_INFEASIBLE`, `APPROVAL_OVERRIDE_REQUIRED`, `INVALID_STATE_TRANSITION`, `MALFORMED_EVENT`, `INTERNAL_ERROR`.

---

## 2. API / Event Contracts

### `GET /api/v1/health`
- **Owner:** `backend-infra` | **Consumer:** Monitoring, CLI Demo Runner, Future Frontend
- **Response (`200`):**
```json
{
  "status": "ok",
  "demo_mode": true,
  "components": {
    "database": "up",
    "milp_solver": "up",
    "llm_provider": "gemini-2.5-flash",
    "mqtt_simulator": "ready"
  }
}
```
*(Never exposes `GEMINI_API_KEY`, `DATABASE_URL`, or secrets.)*

### `POST /api/v1/disruptions/ingest`
- **Owner:** `backend-infra` + `ai-solver` | **Consumer:** Swagger `/docs`, CLI Demo Runner, Future Frontend `/`
- **Request (`application/json` or `multipart/form-data` with optional `file` `.pdf`):**
```json
{
  "source_type": "EMAIL",
  "raw_text": "From: dispatch@hammermill-millworks.com\nSubject: URGENT Delay Notice - PO-2026-104\nHi Dunder Mifflin Scranton team,\nDue to rail freight congestion in Erie, Purchase Order PO-2026-104 for 1,000 boxes of SKU-A4-WHT (8.5x11 Copy Paper) originally scheduled for 2026-12-20 will now arrive on 2026-12-25 (5 days late).",
  "preset_key": null
}
```
*(When `preset_key: "dunder_mifflin_5d"` is passed, backend loads the canonical seeded email fixture. Passing `preset_key: "dunder_mifflin_ambiguous"` loads an ambiguous message lacking PO/quantity to exercise the confirmation gate.)*
- **Response (`201`):**
```json
{
  "disruption": {
    "id": "dis_01JFX9K2M4",
    "source_type": "EMAIL",
    "extraction_mode": "LLM",
    "raw_payload": "From: dispatch@hammermill-millworks.com...",
    "supplier_id": "SUP-01",
    "supplier_name": "Hammermill Millworks",
    "po_number": "PO-2026-104",
    "sku": "SKU-A4-WHT",
    "warehouse_code": "WH-SCR",
    "affected_qty": 1000,
    "original_delivery": "2026-12-20",
    "revised_delivery": "2026-12-25",
    "delay_days": 5,
    "reason": "Rail freight congestion in Erie",
    "requires_confirmation": false,
    "field_confidences": {
      "supplier_id": 0.99,
      "po_number": 0.99,
      "sku": 0.98,
      "affected_qty": 0.97,
      "original_delivery": 0.96,
      "revised_delivery": 0.96
    },
    "validation_errors": [],
    "status": "ANALYZED"
  },
  "impact_summary": {
    "warehouse_code": "WH-SCR",
    "physical_stock": 300,
    "reserved_stock": 200,
    "safety_buffer_qty": 0,
    "available_to_promise": 100,
    "last_verified_at": "2026-12-17T12:00:00Z",
    "stock_source": "ERP_SYNC",
    "is_stale": false,
    "total_demand_before_revised_eta": 900,
    "net_shortfall_boxes": 800,
    "affected_orders_count": 3,
    "safe_orders_count": 1
  },
  "affected_orders": [
    {"order_number": "ORD-8801", "customer_name": "Lackawanna County Schools", "sku": "SKU-A4-WHT", "quantity": 350, "delivery_deadline": "2026-12-22", "priority": "CRITICAL", "risk_status": "AT_RISK", "shortfall_boxes": 250},
    {"order_number": "ORD-8802", "customer_name": "Prince Family Printing", "sku": "SKU-A4-WHT", "quantity": 300, "delivery_deadline": "2026-12-23", "priority": "HIGH", "risk_status": "AT_RISK", "shortfall_boxes": 300},
    {"order_number": "ORD-8803", "customer_name": "Apex Legal Partners", "sku": "SKU-A4-WHT", "quantity": 250, "delivery_deadline": "2026-12-24", "priority": "HIGH", "risk_status": "AT_RISK", "shortfall_boxes": 250},
    {"order_number": "ORD-8804", "customer_name": "Dunmore Municipal Office", "sku": "SKU-A4-WHT", "quantity": 200, "delivery_deadline": "2026-12-27", "priority": "MEDIUM", "risk_status": "SAFE", "shortfall_boxes": 0}
  ],
  "blast_radius": {
    "nodes": [
      {"id": "SUP-01", "type": "SUPPLIER", "label": "Hammermill Millworks", "status": "DISRUPTED"},
      {"id": "PO-2026-104", "type": "PURCHASE_ORDER", "label": "PO-2026-104 (1,000 boxes)", "status": "DELAYED"},
      {"id": "SKU-A4-WHT", "type": "PRODUCT", "label": "8.5x11 Copy Paper", "status": "AT_RISK"},
      {"id": "WH-SCR", "type": "WAREHOUSE", "label": "Scranton Hub (ATP: 100)", "status": "SHORTAGE"},
      {"id": "ORD-8801", "type": "CUSTOMER_ORDER", "label": "Lackawanna County Schools (350)", "status": "AT_RISK"},
      {"id": "ORD-8802", "type": "CUSTOMER_ORDER", "label": "Prince Family Printing (300)", "status": "AT_RISK"},
      {"id": "ORD-8803", "type": "CUSTOMER_ORDER", "label": "Apex Legal Partners (250)", "status": "AT_RISK"},
      {"id": "ORD-8804", "type": "CUSTOMER_ORDER", "label": "Dunmore Municipal Office (200)", "status": "SAFE"}
    ],
    "edges": [
      {"source": "SUP-01", "target": "PO-2026-104", "label": "+5d delay"},
      {"source": "PO-2026-104", "target": "SKU-A4-WHT", "label": "1,000 boxes"},
      {"source": "SKU-A4-WHT", "target": "WH-SCR", "label": "Shortfall: 800"},
      {"source": "WH-SCR", "target": "ORD-8801", "label": "Due Dec 22 (CRITICAL)"},
      {"source": "WH-SCR", "target": "ORD-8802", "label": "Due Dec 23 (HIGH)"},
      {"source": "WH-SCR", "target": "ORD-8803", "label": "Due Dec 24 (HIGH)"},
      {"source": "WH-SCR", "target": "ORD-8804", "label": "Due Dec 27 (MEDIUM)"}
    ]
  }
}
```
*(If any critical field has confidence `< 0.80` or fails DB lookup, `status` is `"NEEDS_CONFIRMATION"`, `requires_confirmation` is `true`, `impact_summary`/`blast_radius` are `null`, and planning is blocked until confirmed.)*

### `POST /api/v1/disruptions/{disruption_id}/confirm`
- **Owner:** `backend-infra` | **Consumer:** Confirmation Gate UI, CLI Demo Runner
- **Request:**
```json
{
  "supplier_id": "SUP-01",
  "po_number": "PO-2026-104",
  "sku": "SKU-A4-WHT",
  "affected_qty": 1000,
  "original_delivery": "2026-12-20",
  "revised_delivery": "2026-12-25",
  "confirmed_by": "Michael Scott"
}
```
- **Response (`200`):** Validates fields against DB, sets `status: "ANALYZED"`, and returns full `disruption` + `impact_summary` + `affected_orders` + `blast_radius`.

### `GET /api/v1/disruptions/{disruption_id}/blast-radius`
- **Owner:** `backend-infra` | **Consumer:** Future Frontend React Flow Canvas, CLI Demo Runner
- **Response (`200`):** Returns `impact_summary`, `affected_orders`, `blast_radius` (`nodes`, `edges`), plus `network_inventory` array (`warehouse_code`, `physical`, `reserved`, `safety_buffer_qty`, `available_to_promise`, `last_verified_at`, `stock_source`, `is_stale`) across `WH-SCR`, `WH-STM`, `WH-NSH`.

### `POST /api/v1/disruptions/{disruption_id}/plans/generate`
- **Owner:** `ai-solver` + `backend-infra` | **Consumer:** CLI Demo Runner, Future Frontend `/`
- **Request (`application/json`, optional):**
```json
{
  "budget_cap_usd": null,
  "allow_relaxed": false,
  "include_baseline_comparison": true
}
```
- **Response (`200`):**
```json
{
  "disruption_id": "dis_01JFX9K2M4",
  "delay_days": 5,
  "snapshot_hash": "sha256:9b7c4d21e8...",
  "feasible_count": 3,
  "blocking_constraints": [],
  "approval_threshold_usd": 2500.0,
  "plans": [
    {
      "id": "pln_cheap_01",
      "objective": "CHEAPEST",
      "estimated_cost_usd": 1855.0,
      "completion_hours": 28,
      "orders_protected_count": 3,
      "orders_at_risk_count": 1,
      "protected_order_numbers": ["ORD-8801", "ORD-8802", "ORD-8804"],
      "at_risk_order_numbers": ["ORD-8803"],
      "constraint_status": "VALIDATED",
      "is_relaxed": false,
      "relaxed_constraints": [],
      "requires_manager_override": false,
      "status": "PROPOSED",
      "actions": [
        {"action_type": "WAREHOUSE_TRANSFER", "sku": "SKU-A4-WHT", "quantity": 450, "source": "WH-STM", "dest": "WH-SCR", "cost_usd": 1080.0, "eta_hours": 18},
        {"action_type": "WAREHOUSE_TRANSFER", "sku": "SKU-A4-WHT", "quantity": 250, "source": "WH-NSH", "dest": "WH-SCR", "cost_usd": 775.0, "eta_hours": 28}
      ],
      "why_explanation": "Transfers 450 ATP boxes from Stamford (WH-STM, $1,080, 18h) and 250 ATP boxes from Nashua (WH-NSH, $775, 28h) plus 100 local ATP boxes at Scranton (800 total). Protects ORD-8801, ORD-8802, and ORD-8804; ORD-8803 remains 100 boxes short."
    },
    {
      "id": "pln_fast_02",
      "objective": "FASTEST",
      "estimated_cost_usd": 4055.0,
      "completion_hours": 20,
      "orders_protected_count": 4,
      "orders_at_risk_count": 0,
      "protected_order_numbers": ["ORD-8801", "ORD-8802", "ORD-8803", "ORD-8804"],
      "at_risk_order_numbers": [],
      "constraint_status": "VALIDATED",
      "is_relaxed": false,
      "relaxed_constraints": [],
      "requires_manager_override": true,
      "status": "PENDING_OVERRIDE",
      "actions": [
        {"action_type": "WAREHOUSE_TRANSFER", "sku": "SKU-A4-WHT", "quantity": 450, "source": "WH-STM", "dest": "WH-SCR", "cost_usd": 1080.0, "eta_hours": 18},
        {"action_type": "ALT_SUPPLIER_PO", "sku": "SKU-A4-WHT", "quantity": 350, "source": "SUP-02", "dest": "WH-SCR", "cost_usd": 2975.0, "eta_hours": 20}
      ],
      "why_explanation": "Completes 800-box recovery in 20h by pairing 450 boxes from WH-STM (18h, $1,080) with 350 hotshot boxes from Georgia-Pacific Direct (SUP-02, 20h, $2,975). Protects 4/4 orders; exceeds $2,500 approval limit."
    },
    {
      "id": "pln_protect_03",
      "objective": "CUSTOMER_PROTECTION",
      "estimated_cost_usd": 2705.0,
      "completion_hours": 28,
      "orders_protected_count": 4,
      "orders_at_risk_count": 0,
      "protected_order_numbers": ["ORD-8801", "ORD-8802", "ORD-8803", "ORD-8804"],
      "at_risk_order_numbers": [],
      "constraint_status": "VALIDATED",
      "is_relaxed": false,
      "relaxed_constraints": [],
      "requires_manager_override": true,
      "status": "PENDING_OVERRIDE",
      "actions": [
        {"action_type": "WAREHOUSE_TRANSFER", "sku": "SKU-A4-WHT", "quantity": 450, "source": "WH-STM", "dest": "WH-SCR", "cost_usd": 1080.0, "eta_hours": 18},
        {"action_type": "WAREHOUSE_TRANSFER", "sku": "SKU-A4-WHT", "quantity": 250, "source": "WH-NSH", "dest": "WH-SCR", "cost_usd": 775.0, "eta_hours": 28},
        {"action_type": "ALT_SUPPLIER_PO", "sku": "SKU-A4-WHT", "quantity": 100, "source": "SUP-02", "dest": "WH-SCR", "cost_usd": 850.0, "eta_hours": 20}
      ],
      "why_explanation": "Protects 4/4 orders (avoiding $3,550 in SLA penalties) at $2,705 by exhausting 700 network ATP boxes first and expediting only the 100-box MOQ from SUP-02. Requires manager override ($2,705 > $2,500)."
    }
  ],
  "baseline_comparison": {
    "manual_naive_expedite_cost_usd": 6800.0,
    "manual_orders_protected_count": 3,
    "manual_completion_hours": 48,
    "manual_additional_actions_count": 5,
    "recommended_plan_cost_usd": 2705.0,
    "recommended_orders_protected_count": 4,
    "recommended_completion_hours": 28,
    "recommended_additional_actions_count": 3,
    "estimated_savings_usd": 4095.0,
    "sla_penalties_avoided_usd": 3550.0
  }
}
```
*(Never fabricates 3 plans: returns `0..3` actual feasible plans. Returns `422 CONFIRMATION_REQUIRED` if disruption is unconfirmed, or `422 SOLVER_INFEASIBLE` with `blocking_constraints` if `feasible_count == 0`.)*

### `POST /api/v1/disruptions/{disruption_id}/simulate` (Stateless What-If Simulator)
- **Owner:** `ai-solver` | **Consumer:** Live Demo Slider, Future Frontend `/`
- **Request:**
```json
{
  "delay_days": 7,
  "budget_cap_usd": null,
  "allow_relaxed": false
}
```
- **Response (`200`):** Same structure as `impact_summary` + `affected_orders` + `plans` + `baseline_comparison` computed statelessly without DB mutation, plus:
```json
{
  "diff_from_baseline": {
    "original_delay_days": 5,
    "simulated_delay_days": 7,
    "newly_at_risk_orders": ["ORD-8804"],
    "shortfall_delta_boxes": 200,
    "min_feasible_cost_delta_usd": 1700.0,
    "protected_count_delta": 0
  }
}
```

### `POST /api/v1/plans/{plan_id}/decision`
- **Owner:** `backend-infra` | **Consumer:** Manager Approval Bar
- **Request:**
```json
{
  "idempotency_key": "dec-pln_protect_03-001",
  "decision": "APPROVE",
  "approver_name": "Michael Scott",
  "override_confirmed": true,
  "confirm_stale_stock": false,
  "notes": "Approve $2,705 Customer Protection plan to save Lackawanna Schools & Apex Legal."
}
```
- **Response (`200`):**
```json
{
  "plan_id": "pln_protect_03",
  "plan_status": "APPROVED",
  "revalidation_status": "VALIDATED",
  "idempotent_replay": false,
  "approval": {
    "id": "apr_01JFX9M8Q1",
    "approver_name": "Michael Scott",
    "decision": "APPROVE",
    "override_applied": true,
    "auth_mode": "DEMO_SIMULATED",
    "decided_at": "2026-12-17T13:05:12Z"
  }
}
```
*(Revalidates `snapshot_hash` & hard constraints against live DB: returns `409 STALE_PLAN` if inventory/orders mutated; `422 APPROVAL_OVERRIDE_REQUIRED` if override needed; `422 STALE_INVENTORY_CONFIRMATION_REQUIRED` if stale stock used without `confirm_stale_stock: true`.)*

### `POST /api/v1/plans/{plan_id}/execute`
- **Owner:** `backend-infra` | **Consumer:** Execution Step
- **Request:**
```json
{
  "idempotency_key": "exec-pln_protect_03-001",
  "simulate_execution": true,
  "simulate_failure_action_index": null
}
```
- **Response (`200`):**
```json
{
  "plan_id": "pln_protect_03",
  "plan_status": "EXECUTING",
  "is_simulated": true,
  "idempotent_replay": false,
  "executed_actions": 3,
  "failed_actions": 0,
  "replan_disruption_id": null,
  "updated_inventory": [
    {"warehouse_code": "WH-SCR", "sku": "SKU-A4-WHT", "physical": 1100, "reserved": 1100, "available_to_promise": 0},
    {"warehouse_code": "WH-STM", "sku": "SKU-A4-WHT", "physical": 100, "reserved": 100, "available_to_promise": 0},
    {"warehouse_code": "WH-NSH", "sku": "SKU-A4-WHT", "physical": 150, "reserved": 150, "available_to_promise": 0}
  ],
  "audit_log_id": "aud_01JFX9N2R9"
}
```
*(When `simulate_failure_action_index` is set, transitions to `PARTIALLY_EXECUTED` or `FAILED`, spawns a child `DisruptionEvent` in `replan_disruption_id`, and runs fresh impact analysis.)*

### `POST /api/v1/plans/{plan_id}/verify`
- **Owner:** `backend-infra` | **Consumer:** Closed-Loop Recovery Verification Step
- **Request:** `{"simulate_delivery_confirmation": true, "secondary_disruption": false}`
- **Response (`200`):**
```json
{
  "plan_id": "pln_protect_03",
  "plan_status": "VERIFIED",
  "recovery_status": "VERIFIED",
  "is_simulated": true,
  "protected_orders": ["ORD-8801", "ORD-8802", "ORD-8803", "ORD-8804"],
  "still_at_risk_orders": [],
  "replan_disruption_id": null,
  "audit_log_id": "aud_01JFX9P5T2"
}
```
*(Requires plan in `EXECUTING` or `PARTIALLY_EXECUTED`. If `secondary_disruption: true` or carrier check fails, returns `plan_status: "FAILED"` and triggers `replan_disruption_id`.)*

### `POST /api/v1/mqtt/simulate` & `GET /api/v1/mqtt/events`
- **Owner:** `networks-qa` + `backend-infra` | **Consumer:** Networks Domain Demo, Future Frontend MQTT Ticker
- **Request (`POST /api/v1/mqtt/simulate`):**
```json
{
  "event_id": "mqtt-shp104-20261217-001",
  "topic": "dunder-mifflin/shipments/SHP-104/telemetry",
  "shipment_code": "SHP-104",
  "po_number": "PO-2026-104",
  "event_type": "DELAY_ALERT",
  "event_source": "SIMULATED",
  "event_timestamp": "2026-12-17T12:45:00Z",
  "delay_days": 5,
  "buffered_offline": true,
  "reason": "Erie rail siding delay - buffered 42m during carrier dead-zone",
  "trigger_ingest": true
}
```
- **Response (`201` on new, `200` on `DUPLICATE`):** Returns `mqtt_event` (`event_id`, `processing_status`: `"PROCESSED" | "DUPLICATE" | "OUT_OF_ORDER"`, `event_source`, `buffered_offline`) + optional `disruption` payload. `GET /api/v1/mqtt/events` returns recent telemetry ordered descending by `event_timestamp`.

### `GET /api/v1/tracking/shipments` & `GET /api/v1/tracking/shipments/{shipment_code}`
- **Owner:** `networks-qa` + `backend-infra` | **Consumer:** Live Shipment Tracking Panel, Frontend Ticker & Timeline Drawer
- **`GET /api/v1/tracking/shipments`** optional query: `status`, `carrier`, `delayed_only` (`boolean`), `revised_eta_only` (`boolean`), `limit` (`1–100`, default `50`).
  - **Response (`200`):** `generated_at`, `summary` (`total`, `dispatched`, `in_transit`, `delayed`, `arrived`, `at_risk`), and `shipments[]` (`shipment_code`, `po_number`, `supplier_code`, `supplier_name`, `origin_label`, `destination_label`, `carrier`, `warehouse_code`, `sku`, `quantity`, `status`, `health`: `"ON_TRACK" | "AT_RISK" | "DELAYED" | "ARRIVED"`, `expected_arrival`, `revised_arrival`, `last_event_at`, `delay_days`, `active_delay_alerts`, `latest_delay_reason`, `event_source`, `telemetry_mode_note`, `buffered_offline`, `progress_pct`, `telemetry_events_count`, `latest_event`).
- **`GET /api/v1/tracking/shipments/{shipment_code}`**
  - **Response (`200`):** `{ shipment, timeline[] }` where `timeline` is ordered ascending by `event_timestamp` and includes `event_id`, `event_type`, `event_source`, `event_timestamp`, `received_at`, `processing_status`, `delay_days`, `buffered_offline`, `reason`.
  - **`404 NOT_FOUND`** if the shipment code does not exist.
- *(Simulated telemetry note: MQTT events with `event_source: "SIMULATED"` demonstrate incoming real-time-style events from the in-process simulator; external carrier API integration is a separate enhancement.)*

### `GET /api/v1/routes/optimize` & `POST /api/v1/routes/dispatch`
- **Owner:** `ai-solver` + `backend-infra` | **Consumer:** Delivery Route Optimizer (`#topology` tab on `/shipments`)
- **`GET /api/v1/routes/optimize`** query: `warehouse_code` (default `WH-SCR`), `mode` (`"balanced" | "fastest" | "cheapest"`, default `"balanced"`), `disruption_id?` (optional).
  - **Response (`200`):**
    - `route_id` (e.g. `"VRP-SCR-01"`), `warehouse_code`, `mode`, `generated_at`
    - `kpis`: `{ total_distance_miles, distance_saved_miles, stops_sequenced, total_stops, total_load_boxes, estimated_transit_minutes, estimated_transit_label, route_cost_usd, fuel_savings_pct, co2_saved_tonnes, all_sla_windows_met }`
    - `stops[]`: `{ stop_number, order_number, customer_name, priority, load_boxes, leg_distance_miles, eta_window, on_time }`
    - `upstream_lanes[]`: `{ action_id, lane_label, mode, quantity_label, eta_hours, eta_tone, solver_cost_usd }`
- **`POST /api/v1/routes/dispatch`** body: `{ route_id, warehouse_code, mode, idempotency_key }`.
  - **Response (`200`):** `{ route_id, status: "DISPATCHED", dispatched_at, audit_log_id }`. Enforces `idempotency_key` (`409 DUPLICATE_IDEMPOTENCY_KEY` on mismatch).

### `GET /api/v1/forecasts/demand`
- **Owner:** `ai-solver` + `backend-infra` | **Consumer:** Demand Forecast Panel, Restock Planner
- **Query:** `sku` (required), `warehouse_code` (required), `horizon_days` (`7–56`, default `28`).
- **Response (`200`):**
```json
{
  "generated_at": "2026-12-17T13:30:00.000Z",
  "sku": "SKU-A4-WHT",
  "product_name": "Dunder Mifflin 8.5x11 Copy Paper 20lb Case",
  "warehouse_code": "WH-SCR",
  "warehouse_name": "Scranton Hub",
  "horizon_days": 28,
  "granularity": "WEEK",
  "method": "WEIGHTED_TREND_ENSEMBLE_V1",
  "confidence": 0.86,
  "history_weeks": 12,
  "trend": { "direction": "RISING", "slope_units_per_week": 13.2, "change_pct": 18.4 },
  "summary": {
    "forecast_total_units": 1490,
    "avg_weekly_units": 372.5,
    "committed_orders_units": 1100,
    "forecast_vs_committed_delta": 390
  },
  "points": [
    { "week_start": "2026-12-14", "predicted_units": 360, "lower_bound_units": 300, "upper_bound_units": 420 }
  ],
  "drivers": ["12 weeks of observed demand history"]
}
```
  - `method`: `"WEIGHTED_TREND_ENSEMBLE_V1" | "ORDER_BACKLOG_FALLBACK_V1"`.
  - **`404 NOT_FOUND`** for unknown SKU or warehouse code.

### `GET /api/v1/shortage-predictions`
- **Owner:** `ai-solver` + `backend-infra` | **Consumer:** Shortage Risk Panel, Restock Planner
- **Query:** `warehouse_code?`, `sku?`, `horizon_days?` (`7–56`, default `28`), `min_risk?` (`LOW | MEDIUM | HIGH | CRITICAL`).
- **Response (`200`):**
```json
{
  "generated_at": "2026-12-17T13:30:00.000Z",
  "horizon_days": 28,
  "risk_counts": { "critical": 1, "high": 0, "medium": 0, "low": 1, "none": 3 },
  "predictions": [
    {
      "sku": "SKU-A4-WHT",
      "product_name": "Dunder Mifflin 8.5x11 Copy Paper 20lb Case",
      "warehouse_code": "WH-SCR",
      "warehouse_name": "Scranton Hub",
      "risk_level": "CRITICAL",
      "available_to_promise": 100,
      "safety_buffer_qty": 0,
      "expected_inbound_units": 1000,
      "forecast_demand_units": 1490,
      "committed_demand_units": 1100,
      "projected_shortage_units": 390,
      "projected_stockout_date": "2026-12-19",
      "days_of_supply": 2.1,
      "reorder_point_units": 250,
      "confidence": 0.86,
      "is_stale": false,
      "drivers": ["ATP 100 plus 1000 inbound below 1490 projected demand + 0 safety buffer"]
    }
  ]
}
```

### `GET /api/v1/restock-recommendations`
- **Owner:** `ai-solver` + `backend-infra` | **Consumer:** Restock Action Panel, SDG Impact Summary
- **Query:** `warehouse_code?`, `sku?`, `horizon_days?` (`7–56`, default `28`), `budget_cap_usd?`, `include_no_risk?`, `limit?` (`1–50`, default `10`).
- **Response (`200`):**
```json
{
  "generated_at": "2026-12-17T13:30:00.000Z",
  "horizon_days": 28,
  "budget_cap_usd": 2500,
  "summary": {
    "recommendation_count": 1,
    "total_estimated_cost_usd": 1080,
    "total_shortage_units": 390,
    "at_risk_skus": ["SKU-A4-WHT"],
    "within_budget": true,
    "estimated_waste_avoided_units": 390,
    "estimated_co2_kg": 31.2
  },
  "recommendations": [
    {
      "id": "rec_wh_scr_sku_a4_wht_1",
      "warehouse_code": "WH-SCR",
      "warehouse_name": "Scranton Hub",
      "sku": "SKU-A4-WHT",
      "product_name": "Dunder Mifflin 8.5x11 Copy Paper 20lb Case",
      "forecast_horizon_days": 28,
      "risk_level": "CRITICAL",
      "days_of_supply": 2.1,
      "projected_stockout_date": "2026-12-19",
      "projected_shortage_units": 390,
      "expected_shortage_reduction_units": 390,
      "remaining_shortage_after_restock_units": 0,
      "recommended_order_qty": 450,
      "reorder_point_units": 250,
      "strategy": "INTER_WAREHOUSE_TRANSFER",
      "source_warehouse_code": "WH-STM",
      "supplier_code": null,
      "supplier_name": null,
      "unit_cost_usd": 2.4,
      "estimated_cost_usd": 1080,
      "expected_lead_hours": 18,
      "expected_delivery_date": "2026-12-18",
      "transport_mode": "TRUCK_TRANSFER",
      "estimated_co2_kg": 31.2,
      "lowest_co2_option": true,
      "rationale": "Transfer 450 units from WH-STM (450 ATP) in 18h for $1,080; arrives before the 2026-12-19 stockout.",
      "sdg": {
        "sdg_12_waste_avoided_units": 390,
        "sdg_13_co2_kg_estimate": 31.2,
        "sdg_9_api_integrable": true
      }
    }
  ]
}
```
  - `strategy`: `"INTER_WAREHOUSE_TRANSFER" | "EXPEDITE_SUPPLIER" | "STANDARD_REORDER"`.
  - Recommendations are advisory and never mutate inventory.

### `GET /api/v1/analytics/distributor-efficiency`
- **Owner:** `backend-infra` | **Consumer:** Frontend `/audit` Distributor Efficiency Intelligence Panel
- **Response (`200`):** Computes warehouse-wise fulfilment, fill rate, delayed orders, measured vs. projected fulfilment & delivery times, distribution cost per order, stock utilisation, transfer vs. expedite efficiency, and orders protected by optimisation directly from `warehouses`, `inventory`, `customer_orders`, `recovery_plans`, `recovery_actions`, and `transfer_lanes`.
```json
{
  "generated_at": "2026-12-17T23:00:00.000Z",
  "summary": {
    "total_orders": 14,
    "protected_orders": 6,
    "on_track_orders": 7,
    "delayed_or_at_risk_orders": 1,
    "overall_fill_rate_pct": 96.4,
    "avg_fulfilment_hours_measured": 17.0,
    "avg_fulfilment_hours_projected": 17.0,
    "avg_delivery_lead_hours": 16.9,
    "distribution_cost_per_order_measured_usd": 586.0,
    "distribution_cost_per_order_projected_usd": null,
    "warehouse_utilisation_pct": 31.7,
    "total_physical_units": 1990,
    "total_reserved_units": 550,
    "total_safety_buffer_units": 105,
    "total_available_to_promise": 1335,
    "total_transfer_boxes": 920,
    "total_expedite_boxes": 100,
    "transfer_share_pct": 90.2,
    "avg_transfer_cost_per_box_usd": 2.23,
    "avg_expedite_cost_per_box_usd": 8.5,
    "action_execution_success_rate_pct": 100.0,
    "orders_protected_verified": 5,
    "orders_protected_executing_or_approved": 0,
    "orders_protected_projected": 0,
    "sla_penalties_avoided_usd": 4840.0
  },
  "warehouses": [
    {
      "warehouse_code": "WH-SCR",
      "warehouse_name": "Scranton Hub",
      "location": "Scranton, PA",
      "physical_units": 510,
      "reserved_units": 230,
      "safety_buffer_units": 35,
      "available_to_promise": 245,
      "utilisation_pct": 52.0,
      "atp_share_pct": 48.0,
      "total_orders": 6,
      "protected_orders": 2,
      "on_track_orders": 4,
      "delayed_or_at_risk_orders": 0,
      "total_ordered_units": 1700,
      "covered_units": 1700,
      "fill_rate_pct": 100.0,
      "inbound_transfer_units": 600,
      "outbound_transfer_units": 0,
      "avg_recovery_completion_hours": 18.0,
      "distribution_cost_per_order_usd": 720.0
    }
  ],
  "lane_benchmarks": [
    {
      "lane_id": "LANE-STM-NSH",
      "source_warehouse_code": "WH-STM",
      "dest_warehouse_code": "WH-NSH",
      "cost_per_unit_usd": 1.9,
      "transit_hours": 12
    }
  ]
}
```
*(Fields representing ratios over zero observations—e.g., `avg_fulfilment_hours_measured` when 0 plans are `VERIFIED`, or `fill_rate_pct` when a warehouse has 0 orders—return `null` rather than placeholder numbers.)*

### `GET /api/v1/analytics/supplier-reliability`
- **Owner:** `backend-infra` | **Consumer:** Frontend `/audit` Supplier Reliability Intelligence Panel
- **Response (`200`):** Aggregates **strictly observed** supplier performance from `purchase_orders`, `disruption_events`, `mqtt_events`, and `recovery_actions` alongside `configured_reliability_score`. Never manufactures historical records from `reliability_score`.
```json
{
  "generated_at": "2026-12-17T23:00:00.000Z",
  "summary": {
    "total_suppliers": 5,
    "total_observed_pos": 12,
    "total_observed_delay_events": 4,
    "avg_configured_reliability_pct": 88.6,
    "observed_network_on_time_rate_pct": 58.3,
    "observed_avg_delay_days": 3.3,
    "trend_available": true,
    "data_note": "Historical trend points reflect observed timestamped delay events in the operational database."
  },
  "suppliers": [
    {
      "code": "SUP-01",
      "name": "Hammermill Millworks",
      "configured_reliability_score": 0.86,
      "total_purchase_orders": 3,
      "delayed_purchase_orders": 2,
      "observed_on_time_delivery_rate_pct": 33.3,
      "observed_delay_frequency": 2,
      "delay_rate_per_po_pct": 66.7,
      "avg_delay_duration_days": 3.5,
      "recovery_pos_executed": 0,
      "recovery_pos_failed": 0,
      "expedite_lead_hours": null,
      "expedite_surcharge_usd": null,
      "expedite_moq": null,
      "expedite_max_qty": null
    }
  ],
  "trend_points": [
    {
      "date": "2026-10",
      "supplier_code": "SUP-01",
      "observed_on_time_rate_pct": 0.0,
      "delay_events": 1,
      "avg_delay_days": 3.0
    }
  ]
}
```
*(When fewer than 2 distinct dated observation periods exist, `trend_available` is `false` and `trend_points` is `[]`.)*

### `GET /api/v1/analytics/sdg-alignment`
- **Owner:** `backend-infra` + `ai-solver` | **Consumer:** Frontend `/audit` SDG Alignment Panel & `/` Restock & SDG Tab
- **Query:** `horizon_days?` (`7–56`, default `28`).
- **Response (`200`):** Explicitly separates **`measured_outcomes`** (DB-verified plans, executed actions, inventory freshness) from **`estimates`** (comparative CO₂ emission factors `0.08 / 0.12 / 0.35 kg CO₂/box` and projected waste avoided).
```json
{
  "generated_at": "2026-12-17T23:00:00.000Z",
  "sdg_9": {
    "title": "Industry, Innovation & Infrastructure",
    "measured_outcomes": {
      "verified_recovery_plans_count": 4,
      "executed_actions_count": 5,
      "failed_actions_count": 0,
      "action_success_rate_pct": 100.0,
      "human_confirmed_disruptions_count": 4,
      "api_integrable": true,
      "openapi_spec_path": "/openapi.json"
    },
    "estimates": {
      "active_proposed_plans_count": 0,
      "advisory_restock_recommendations_count": 2
    }
  },
  "sdg_12": {
    "title": "Responsible Consumption & Production",
    "measured_outcomes": {
      "orders_protected_verified_count": 5,
      "boxes_recovered_executed": 1020,
      "fresh_inventory_rows_count": 9,
      "total_inventory_rows_count": 9,
      "inventory_freshness_pct": 100.0,
      "total_safety_buffer_units": 105
    },
    "estimates": {
      "restock_waste_avoided_units_estimate": 265,
      "proposed_plan_shortfall_covered_units": 1020,
      "methodology_note": "Waste avoided is estimated from right-sized shortfall coverage vs. unbuffered emergency over-ordering."
    }
  },
  "sdg_13": {
    "title": "Climate Action — Logistics Emissions Efficiency",
    "measured_outcomes": {
      "executed_transfer_boxes": 920,
      "executed_expedite_boxes": 100,
      "executed_transfer_share_pct": 90.2
    },
    "estimates": {
      "restock_estimated_co2_kg": 21.2,
      "restock_lowest_co2_options_count": 2,
      "recovery_plan_estimated_co2_kg": 108.6,
      "naive_hotshot_baseline_co2_kg": 357.0,
      "estimated_co2_avoided_kg": 248.4,
      "methodology_note": "Comparative emission estimates using 0.08 kg CO2/box (inter-warehouse transfer), 0.12 kg CO2/box (standard reorder), and 0.35 kg CO2/box (expedite freight) — not audited LCA measurements."
    }
  }
}
```

### `GET /api/v1/overview`, `GET /api/v1/audit-logs` & `POST /api/v1/demo/reset`
- **Owner:** `backend-infra` | **Consumer:** Frontend `/audit`, Command Center Header, CLI Demo Runner
- **`GET /api/v1/overview` (`200`):** Returns `warehouses` ATP inventory matrix (with `last_verified_at`, `stock_source`, `safety_buffer_qty`, `is_stale`), `suppliers` with `reliability_score`, `active_disruptions`, and `customer_orders`.
- **`GET /api/v1/audit-logs` (`200`):** Returns append-only `audit_logs` list (`actor`, `entity_type`, `entity_id`, `action`, `previous_state`, `new_state`, `created_at`).
- **`POST /api/v1/demo/reset` (`200`):** Resets seeded Dunder Mifflin state idempotently (no `X-Demo-Token` required) and returns `{ status: "reset", warehouses_seeded, suppliers_seeded, purchase_orders_seeded, shipments_seeded, orders_seeded, demand_history_seeded, historical_recoveries_seeded }`.

---

## 3. Realistic Demo Seed & Mock Fixtures (`backend/src/db/seed.ts`)

> Shared across database seeding, unit/integration tests, `DEMO_MODE=true`, and future frontend MSW mocks.

- **Warehouses (3) & Transfer Lanes (4):**
  - `WH-SCR` — Scranton Hub (Scranton, PA)
  - `WH-STM` — Stamford Annex (Stamford, CT) — transfer lane to `WH-SCR` (`$2.40/box`, `18h`) and `WH-NSH` (`$1.90/box`, `12h`)
  - `WH-NSH` — Nashua Depot (Nashua, NH) — transfer lane to `WH-SCR` (`$3.10/box`, `28h`) and `WH-STM` (`$1.90/box`, `12h`)
- **Suppliers (5):**
  - `SUP-01` — Hammermill Millworks (`reliability_score: 0.86`, primary PO supplier)
  - `SUP-02` — Georgia-Pacific Direct (`reliability_score: 0.95`, expedite lead `20h`, surcharge `$8.50/box`, MOQ `100`, max `600`)
  - `SUP-03` — Boise Cascade Paper (`reliability_score: 0.91`, expedite lead `48h`, surcharge `$6.00/box`, MOQ `200`, max `800`)
  - `SUP-04` — Mohawk Fine Papers (`reliability_score: 0.89`, specialty stock)
  - `SUP-05` — Domtar Bulk (`reliability_score: 0.82`, bulk reserve)
- **Products (3):**
  - `SKU-A4-WHT` — Dunder Mifflin 8.5x11 Copy Paper 20lb Case (`$42.00/box`)
  - `SKU-LTR-GLS` — Glossy Brochure Stock Case (`$68.00/box`)
  - `SKU-LGL-CRM` — Legal Cream Bond Case (`$54.00/box`)
- **Initial Inventory (`9` rows: 3 warehouses × 3 SKUs, `stock_source: "ERP_SYNC"` / `"CYCLE_COUNT"`, `is_stale: false`):**
  - `SKU-A4-WHT` (canonical MILP fixture): `WH-SCR` `300/200/0 -> ATP=100`, `WH-STM` `550/100/0 -> ATP=450`, `WH-NSH` `400/150/0 -> ATP=250`
  - `SKU-LTR-GLS` & `SKU-LGL-CRM`: seeded across all 3 hubs with non-zero safety buffers (`15–20` boxes) and regional surplus/deficit imbalances (`WH-NSH` `SKU-LTR-GLS` ATP=15, `WH-STM` `SKU-LGL-CRM` ATP=10) so restock recommendations activate across multiple SKUs.
- **Purchase Orders (`12`) & Shipments (`5` + MQTT events):**
  - `9` historical `RECEIVED` POs (`PO-2026-091..099`, Oct–Dec 2026) across all 5 suppliers (mix of on-time and delayed deliveries) + `3` active POs (`PO-2026-104` canonical `SUP-01 -> WH-SCR`, `PO-2026-105`, `PO-2026-106`).
  - `5` shipments (`SHP-098`, `SHP-099` `ARRIVED`; `SHP-104` `DISPATCHED`; `SHP-105` `IN_TRANSIT`; `SHP-106` `DELAYED`) with `SIMULATED` MQTT timelines.
- **Customer Orders (`14`):**
  - `ORD-8801..8804` (`WH-SCR`, `SKU-A4-WHT`, `ON_TRACK`, `1,100` boxes total): canonical disruption impact fixture.
  - `ORD-8701..8706` (`PROTECTED`, historical fulfilled across `WH-SCR`, `WH-STM`, `WH-NSH`) + `ORD-8805..8808` (open orders at `WH-STM` and `WH-NSH`).
- **Historical Recoveries (`4`):** `dis_hist_oct_01`, `dis_hist_nov_02`, `dis_hist_nov_03`, `dis_hist_dec_04` (`RESOLVED`) with linked `VERIFIED` recovery plans (`pln_hist_01..04`), `EXECUTED` actions, approvals, and audit logs.
- **Demand History (`demand_history`, `108` rows):** 12 weekly observations (`2026-09-28` → `2026-12-14`) for all 3 SKUs across `WH-SCR`, `WH-STM`, and `WH-NSH` (`source: "SEED_DEMO"`). Cleared/restored by `POST /api/v1/demo/reset`.
