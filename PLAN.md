# PLAN.md — Forecasting, Shortage Prediction, Restocking & Real-Time Tracking

> **Scope authority:** This document is the authoritative scope statement for the
> demand-forecasting, shortage-prediction, restocking-recommendation, and
> real-time shipment-tracking capabilities requested by the organizers. Where
> `spec/` or `AGENTS.md` conflicts with this file, **`PLAN.md` wins**. The
> existing disruption-recovery workflow remains in force for everything it
> already defines; this plan is additive and never relaxes an existing safety
> gate (confirmation gate, ATP, snapshot revalidation, idempotency, stale-stock
> confirmation, `$2,500` override).

---

## 1. Executive Summary

The platform already recovers from a disruption **after** it is discovered. This
plan closes the operational loop **before** the disruption becomes a customer
failure:

1. **Real-time shipment tracking** turns carrier/MQTT telemetry into a live
   shipment timeline with a health score and delay detection.
2. **Demand forecasting** projects weekly demand per warehouse × SKU from
   historical demand, trend, and committed customer orders.
3. **Shortage prediction** combines forecast demand, available-to-promise (ATP),
   safety buffers, inbound purchase orders, and active delays to predict stockout
   dates and shortfall quantities.
4. **Restocking recommendations** convert predicted shortages into ranked,
   costed, lead-time-aware replenishment options (expedite supplier PO,
   inter-warehouse transfer, or standard reorder) with an SDG impact estimate.

All calculations are **deterministic TypeScript** over live DB state. No LLM is
allowed to invent a forecast, a shortage, or a quantity. Gemini remains limited
to unstructured extraction and *"Why This Plan?"* narration.

### 1.1 In Scope

- Statistical weekly demand forecasting with confidence intervals and a
  transparent, reproducible method label.
- Warehouse × SKU shortage prediction over a configurable horizon.
- Restock recommendation ranking with quantity, cost, lead time, delivery date,
  rationale, and estimated CO₂ / waste impact.
- Shipment tracking read APIs backed by the existing MQTT simulator and
  `mqtt_events` store.
- SDG 12, SDG 13, and SDG 9 alignment surfaced directly in API payloads and in
  the demo narrative.

### 1.2 Out of Scope (unchanged non-goals)

- No full ERP CRUD admin UI, no automated supplier payment/PO submission.
- No live GPS/carrier API integration; telemetry stays event-based (MQTT
  simulator + external event ingestion).
- No deep-learning forecasting stack, GPU training, or external ML service. The
  baseline is an explainable statistical ensemble designed for 12h delivery.
- No autonomous LLM planning; deterministic rules and the existing HiGHS MILP
  solver retain authority.
- Recommendations are **advisory**; acting on them flows through the existing
  recovery-plan approval/execution gates.

---

## 2. SDG Alignment

### 2.1 SDG 12 — Responsible Consumption and Production

- **What the system does:** Forecast-driven reorder points and safety buffers
  replace panic buying. Restock recommendations right-size quantities to the
  predicted shortfall instead of over-ordering.
- **Measurable artifacts:** `recommended_order_qty`, `waste_avoided_units`,
  `overstock_risk`, and `reorder_point_units` in the restock payload.
- **Narrative:** "We buy only what the next demand window needs, so fewer cases
  expire, get damaged in overflow storage, or are discounted as distress stock."

### 2.2 SDG 13 — Climate Action

- **What the system does:** Recommendations rank inter-warehouse transfers and
  consolidated supplier orders ahead of high-emission hotshot expedites whenever
  the SLA still permits it. Every option carries an estimated `co2_kg`.
- **Measurable artifacts:** `transport_mode`, `estimated_co2_kg`, and a
  `lowest_co2_option` flag in the restock payload; the demo compares emissions of
  the chosen option against the naive hotshot baseline.
- **Narrative:** "Same service level, fewer emergency miles."

### 2.3 SDG 9 — Industry, Innovation and Infrastructure

- **What the system does:** Provides a resilient, API-first digital twin of
  inventory, shipments, and demand that mid-market distributors can adopt
  without replacing their ERP. OpenAPI + typed contracts make the capability
  integrable by third-party logistics and ERP systems.
- **Measurable artifacts:** `/openapi.json` entries for tracking, forecasting,
  shortage, and restock endpoints; deterministic reproducibility of every
  projection.
- **Narrative:** "Upgrade the decision layer, not the whole stack."

---

## 3. Capability Contracts

All routes live under `/api/v1`, use the existing unified error envelope, and
are documented automatically in Swagger (`/docs`) and `/openapi.json`. New read
routes are safe/idempotent and do not require the demo token; any future
state-changing route must use `requireDemoOrToken`.

### 3.1 Real-Time Shipment Tracking

#### `GET /api/v1/tracking/shipments`

Optional query: `status` (`DISPATCHED` | `IN_TRANSIT` | `DELAYED` | `ARRIVED`),
`carrier`, `limit` (1–100, default 50).

Response (`200`):

```json
{
  "generated_at": "2026-12-17T13:30:00.000Z",
  "summary": {
    "total": 1,
    "dispatched": 1,
    "in_transit": 0,
    "delayed": 0,
    "arrived": 0,
    "at_risk": 1
  },
  "shipments": [
    {
      "shipment_code": "SHP-104",
      "po_number": "PO-2026-104",
      "supplier_code": "SUP-01",
      "supplier_name": "Hammermill Millworks",
      "carrier": "Keystone Regional Freight",
      "warehouse_code": "WH-SCR",
      "sku": "SKU-A4-WHT",
      "quantity": 1000,
      "status": "DISPATCHED",
      "health": "AT_RISK",
      "expected_arrival": "2026-12-20",
      "last_event_at": "2026-12-17T08:00:00Z",
      "delay_days": 0,
      "event_source": "SIMULATED",
      "buffered_offline": false,
      "progress_pct": 40,
      "telemetry_events_count": 0,
      "latest_event": null
    }
  ]
}
```

`health` rules:

| Condition | Health |
| --- | --- |
| Shipment `ARRIVED` | `ARRIVED` |
| Any processed `DELAY_ALERT` or `delay_days > 0` | `DELAYED` |
| Expected arrival within 72h and no arrival event | `AT_RISK` |
| Otherwise | `ON_TRACK` |

#### `GET /api/v1/tracking/shipments/{shipment_code}`

Returns the same shipment object plus:

```json
{
  "shipment": { "...": "as above" },
  "timeline": [
    {
      "event_id": "mqtt-shp104-20261217-001",
      "event_type": "DELAY_ALERT",
      "event_source": "SIMULATED",
      "event_timestamp": "2026-12-17T12:45:00Z",
      "received_at": "2026-12-17T12:45:02Z",
      "processing_status": "PROCESSED",
      "delay_days": 5,
      "buffered_offline": true,
      "reason": "Erie rail siding delay - buffered 42m during carrier dead-zone"
    }
  ]
}
```

- `404 NOT_FOUND` when the shipment code does not exist.
- Timeline is ordered ascending by `event_timestamp`.
- `OUT_OF_ORDER`, `DUPLICATE`, and `MALFORMED` events remain visible for audit
  but never change the shipment's effective ETA.

### 3.2 Demand Forecasting

#### `GET /api/v1/forecasts/demand`

Query: `sku` (required), `warehouse_code` (required), `horizon_days` (7–56,
default 28).

Response (`200`):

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
  "trend": {
    "direction": "RISING",
    "slope_units_per_week": 13.2,
    "change_pct": 18.4
  },
  "summary": {
    "forecast_total_units": 1490,
    "avg_weekly_units": 372.5,
    "committed_orders_units": 1100,
    "forecast_vs_committed_delta": 390
  },
  "points": [
    {
      "week_start": "2026-12-14",
      "predicted_units": 360,
      "lower_bound_units": 300,
      "upper_bound_units": 420
    }
  ],
  "drivers": [
    "12 weeks of observed demand history",
    "Positive linear trend (+13.2 units/week)",
    "Committed customer orders contribute 1100 units"
  ]
}
```

Method (deterministic, explainable):

1. Load weekly demand history for the warehouse × SKU.
2. Fit an ordinary least-squares trend line over week index.
3. Blend the regression projection with a recency-weighted average
   (`50%` latest week, `30%` 4-week mean, `20%` regression).
4. Apply a committed-order floor per week (`max(statistical_forecast,
   committed_orders_due)`).
5. Bounds = prediction ± `1.28 × residual_std` (80% interval), floored at 0.
6. `confidence` derives from residual coefficient of variation and history
   length (clamped to `0.30–0.97`).

If fewer than 3 history points exist, the service falls back to open-order
demand spread evenly across the horizon and reports `method:
"ORDER_BACKLOG_FALLBACK_V1"`.

- `404 NOT_FOUND` for unknown SKU or warehouse code.

### 3.3 Shortage Prediction

#### `GET /api/v1/shortage-predictions`

Optional query: `warehouse_code`, `sku`, `horizon_days` (7–56, default 28),
`min_risk` (`LOW` | `MEDIUM` | `HIGH` | `CRITICAL`).

Response (`200`):

```json
{
  "generated_at": "2026-12-17T13:30:00.000Z",
  "horizon_days": 28,
  "risk_counts": {
    "critical": 1,
    "high": 0,
    "medium": 0,
    "low": 1,
    "none": 3
  },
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
      "drivers": [
        "ATP 100 below projected 28-day demand 1490",
        "PO-2026-104 inbound 1000 units on 2026-12-25"
      ]
    }
  ]
}
```

Rules:

- Demand source = forecast service, floored by committed customer orders due in
  the window.
- Inbound = purchase orders with `status != 'RECEIVED'`, using
  `revised_delivery` when present, within the horizon.
- Day-by-day simulation starts from current ATP, adds inbound on arrival dates,
  subtracts forecast demand; a stockout is the first day projected stock reaches
  `safety_buffer_qty`.
- `projected_shortage_units = max(0, safety_buffer + demand − (ATP + inbound))`.
- Risk: `CRITICAL` when stockout within 7 days **or** shortage ≥ 50% of demand;
  `HIGH` ≤ 14 days; `MEDIUM` ≤ 21 days; `LOW` when any shortage exists beyond
  that; otherwise `NONE`.
- Stale inventory can only worsen risk, never improve it.

### 3.4 Restocking Recommendations

#### `GET /api/v1/restock-recommendations`

Optional query: `warehouse_code`, `sku`, `horizon_days` (7–56, default 28),
`budget_cap_usd` (non-negative), `include_no_risk` (default false), `limit`
(1–50, default 10).

Response (`200`):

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
      "risk_level": "CRITICAL",
      "days_of_supply": 2.1,
      "projected_stockout_date": "2026-12-19",
      "projected_shortage_units": 390,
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
      "rationale": "Transfer 450 units from WH-STM (450 ATP) in 18h for $1,080; arrives before the 2026-12-19 stockout. Lower emissions than a hotshot supplier expedite.",
      "sdg": {
        "sdg_12_waste_avoided_units": 390,
        "sdg_13_co2_kg_estimate": 31.2,
        "sdg_9_api_integrable": true
      }
    }
  ]
}
```

Strategy ranking:

1. **INTER_WAREHOUSE_TRANSFER** — nearest/cheapest source lane with sufficient
   ATP and arrival before the stockout date.
2. **EXPEDITE_SUPPLIER** — supplier with `expedite_lead_hours` / MOQ / max,
   cost = qty × (`unit_cost_usd` + `expedite_surcharge_usd`).
3. **STANDARD_REORDER** — the primary supplier with a nominal lead time when no
   expedite lane is feasible.

Quantity = `max(projected_shortage, reorder_point − on_hand)`, clamped to
supplier MOQ/max or available transfer ATP, rounded to whole cases.

Emissions constants (documented, replaceable): inter-warehouse truck
`0.08 kg CO₂/unit`, expedite supplier freight `0.35 kg CO₂/unit`, standard bulk
`0.12 kg CO₂/unit`. These are comparative estimates, not audited LCA values.

`within_budget` is `false` when the sum of the **primary** recommendation per
risk group exceeds `budget_cap_usd`; recommendations are still returned so the
operator can choose.

---

## 4. Data Additions

### 4.1 New table: `demand_history`

```sql
CREATE TABLE IF NOT EXISTS demand_history (
  id TEXT PRIMARY KEY,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  week_start TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  source TEXT NOT NULL DEFAULT 'SEED_DEMO',
  UNIQUE (warehouse_id, product_id, week_start)
);
```

- Seeded with 12 weekly observations for `SKU-A4-WHT` across `WH-SCR`,
  `WH-STM`, and `WH-NSH`.
- `source` values: `ERP_HISTORY`, `CYCLE_COUNT`, `SEED_DEMO`.
- Deleted first during `POST /api/v1/demo/reset` for deterministic demos.

No existing table, route, payload, or error code is changed by this plan.

---

## 5. Service Architecture

```
backend/src/services/
  forecastService.ts        # history -> weekly forecast points
  shortagePredictor.ts      # forecast + ATP + inbound -> stockout risk
  restockRecommender.ts     # risk + lanes + suppliers -> ranked options
  trackingService.ts        # shipments + mqtt_events -> live timeline
backend/src/schemas/planning.ts
backend/src/routes/planning.ts
```

Dependency flow is one-directional:

```
demand_history ─▶ forecastService
                       │
inventory/orders/POS ──┴─▶ shortagePredictor ─▶ restockRecommender
shipments/mqtt_events ─────────▶ trackingService
```

The HiGHS MILP solver is **not** used for forecasting or restocking
recommendations. It remains the authority for disruption recovery plans. A
restock recommendation is decision support; it never mutates inventory.

---

## 6. Demo Narrative (organizer walkthrough)

1. **Open tracking:** `GET /api/v1/tracking/shipments` shows `SHP-104` as
   `AT_RISK` before a delay has been processed.
2. **Inject telemetry:** `POST /api/v1/mqtt/simulate` with a `DELAY_ALERT`;
   re-fetch tracking to show health `DELAYED`, the delay reason, and the timeline
   entry (including offline-buffered replay).
3. **Forecast:** `GET /api/v1/forecasts/demand?sku=SKU-A4-WHT&warehouse_code=WH-SCR`
   shows rising demand, confidence, and 80% bounds.
4. **Predict:** `GET /api/v1/shortage-predictions` flags `WH-SCR` as `CRITICAL`
   with a projected stockout date and shortfall units.
5. **Recommend:** `GET /api/v1/restock-recommendations` proposes a
   lower-emission inter-warehouse transfer with cost, lead time, and CO₂.
6. **Recover:** Continue into the existing `plans/generate` → decision →
   execute → verify flow. The forecast/shortage evidence appears in the
   *"Why This Plan?"* rationale.

---

## 7. Acceptance Criteria

- [ ] `GET /api/v1/tracking/shipments` and `/{shipment_code}` return live,
      timeline-backed data with `404 NOT_FOUND` for unknown shipments.
- [ ] `GET /api/v1/forecasts/demand` returns weekly points, bounds, trend,
      confidence, and method for seeded SKU/warehouse pairs.
- [ ] `GET /api/v1/shortage-predictions` returns deterministic risk levels,
      stockout dates, and shortages with drivers.
- [ ] `GET /api/v1/restock-recommendations` returns ranked, costed options with
      SDG metrics and budget status.
- [ ] All four capabilities appear in `/openapi.json` and `/docs`.
- [ ] `npm run verify` passes; `npm run demo` still completes end-to-end.
- [ ] `POST /api/v1/demo/reset` restores deterministic demand history.
- [ ] No existing endpoint contract or safety gate regresses.
- [ ] SDG 12, 13, and 9 are explicitly represented in payloads and the demo.

---

## 8. Ownership & Delivery Order

| Step | Work | Lane |
| --- | --- | --- |
| 1 | `PLAN.md` + `AGENTS.md` precedence note | shared |
| 2 | `demand_history` DDL + seed fixtures | `backend-infra` |
| 3 | `forecastService` + `shortagePredictor` | `ai-solver` |
| 4 | `restockRecommender` + `trackingService` | `ai-solver` / `networks-qa` |
| 5 | `schemas/planning.ts` + `routes/planning.ts` | `backend-infra` |
| 6 | Contract tests for all four capabilities | `networks-qa` |
| 7 | Verify + demo + commit to `main` | integrator |

This plan is intentionally implementation-ready: every formula, threshold, and
payload field above is locked and testable.
