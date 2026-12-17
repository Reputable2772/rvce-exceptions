import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance, InjectOptions } from "fastify";
import { buildApp } from "../src/server.js";
import { createDb, type DbAdapter } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("T-11 forecasting, shortage prediction, restock & tracking", () => {
  let db: DbAdapter | null = null;
  let app: FastifyInstance | null = null;

  async function start(): Promise<void> {
    process.env.DEMO_MODE = "true";
    db = await createDb(":memory:");
    await seedDatabase(db, { reset: true });
    app = await buildApp({ db });
  }

  async function inject(options: InjectOptions) {
    if (!app) throw new Error("Test app has not been initialized");
    return app.inject(options);
  }

  afterEach(async () => {
    if (app) await app.close();
    if (db) await db.close();
    app = null;
    db = null;
  });

  it("tracks SHP-104 and appends MQTT delay telemetry to the timeline", async () => {
    await start();

    const before = await inject({ method: "GET", url: "/api/v1/tracking/shipments" });
    expect(before.statusCode).toBe(200);
    const beforeBody = before.json();
    expect(beforeBody.summary.total).toBe(5);
    const shp104 = beforeBody.shipments.find(
      (s: { shipment_code: string }) => s.shipment_code === "SHP-104",
    );
    expect(shp104).toMatchObject({
      shipment_code: "SHP-104",
      po_number: "PO-2026-104",
      origin_label: "Hammermill Millworks (Erie, PA)",
      destination_label: "Scranton Hub (Scranton, PA)",
      sku: "SKU-A4-WHT",
      quantity: 1000,
      health: "AT_RISK",
      revised_arrival: null,
      active_delay_alerts: 0,
    });

    const mqtt = await inject({
      method: "POST",
      url: "/api/v1/mqtt/simulate",
      payload: {
        event_id: "mqtt-shp104-20261217-001",
        topic: "dunder-mifflin/shipments/SHP-104/telemetry",
        shipment_code: "SHP-104",
        po_number: "PO-2026-104",
        event_type: "DELAY_ALERT",
        event_source: "SIMULATED",
        event_timestamp: "2026-12-17T12:45:00Z",
        delay_days: 5,
        buffered_offline: true,
        reason: "Erie rail siding delay - buffered 42m during carrier dead-zone",
        trigger_ingest: false,
      },
    });
    expect(mqtt.statusCode).toBe(201);

    const detail = await inject({
      method: "GET",
      url: "/api/v1/tracking/shipments/SHP-104",
    });
    expect(detail.statusCode).toBe(200);
    const detailBody = detail.json();
    expect(detailBody.shipment.health).toBe("DELAYED");
    expect(detailBody.shipment.delay_days).toBe(5);
    expect(detailBody.shipment.revised_arrival).toBe("2026-12-25");
    expect(detailBody.shipment.active_delay_alerts).toBe(1);
    expect(detailBody.shipment.latest_delay_reason).toContain("Erie rail siding delay");
    expect(detailBody.shipment.telemetry_mode_note).toContain("Simulated MQTT");
    expect(detailBody.timeline).toHaveLength(1);
    expect(detailBody.timeline[0]).toMatchObject({
      event_id: "mqtt-shp104-20261217-001",
      processing_status: "PROCESSED",
      buffered_offline: true,
    });

    const missing = await inject({
      method: "GET",
      url: "/api/v1/tracking/shipments/SHP-UNKNOWN",
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json().error.code).toBe("NOT_FOUND");
  });

  it("forecasts weekly demand with trend, bounds, and confidence", async () => {
    await start();
    const response = await inject({
      method: "GET",
      url: "/api/v1/forecasts/demand?sku=SKU-A4-WHT&warehouse_code=WH-SCR&horizon_days=28",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({
      sku: "SKU-A4-WHT",
      warehouse_code: "WH-SCR",
      horizon_days: 28,
      granularity: "WEEK",
      method: "WEIGHTED_TREND_ENSEMBLE_V1",
      history_weeks: 12,
      trend: { direction: "RISING" },
    });
    expect(body.points).toHaveLength(4);
    expect(body.points[0].predicted_units).toBeGreaterThan(0);
    expect(body.points[0].upper_bound_units).toBeGreaterThanOrEqual(
      body.points[0].predicted_units,
    );
    expect(body.confidence).toBeGreaterThan(0.5);
    expect(body.summary.forecast_total_units).toBeGreaterThan(0);

    const unknown = await inject({
      method: "GET",
      url: "/api/v1/forecasts/demand?sku=SKU-NOPE&warehouse_code=WH-SCR",
    });
    expect(unknown.statusCode).toBe(404);
  });

  it("predicts the Scranton stockout from ATP, inbound POs, and forecast demand", async () => {
    await start();
    const response = await inject({
      method: "GET",
      url: "/api/v1/shortage-predictions?warehouse_code=WH-SCR&sku=SKU-A4-WHT&horizon_days=28",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.risk_counts.critical).toBe(1);

    const prediction = body.predictions[0];
    expect(prediction).toMatchObject({
      warehouse_code: "WH-SCR",
      sku: "SKU-A4-WHT",
      risk_level: "CRITICAL",
      available_to_promise: 100,
      expected_inbound_units: 1000,
    });
    expect(prediction.projected_shortage_units).toBeGreaterThan(0);
    expect(prediction.projected_stockout_date).not.toBeNull();
    expect(prediction.drivers.length).toBeGreaterThan(0);
    expect(prediction.reorder_point_units).toBeGreaterThan(0);
  });

  it("recommends a costed, lower-emission transfer ranked ahead of expedite", async () => {
    await start();
    const response = await inject({
      method: "GET",
      url: "/api/v1/restock-recommendations?warehouse_code=WH-SCR&sku=SKU-A4-WHT&horizon_days=28&budget_cap_usd=2500",
    });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.summary.recommendation_count).toBeGreaterThan(0);
    expect(body.summary.within_budget).toBe(true);

    const recommendation = body.recommendations[0];
    expect(recommendation.warehouse_code).toBe("WH-SCR");
    expect(recommendation.forecast_horizon_days).toBe(28);
    expect(recommendation.recommended_order_qty).toBeGreaterThan(0);
    expect(recommendation.expected_shortage_reduction_units).toBeGreaterThan(0);
    expect(recommendation.remaining_shortage_after_restock_units).toBeGreaterThanOrEqual(0);
    expect(recommendation.estimated_cost_usd).toBeGreaterThan(0);
    expect(recommendation.expected_delivery_date).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(recommendation.strategy).toBe("INTER_WAREHOUSE_TRANSFER");
    expect(recommendation.source_warehouse_code).toBe("WH-STM");
    expect(recommendation.estimated_co2_kg).toBeGreaterThan(0);
    expect(recommendation.sdg).toMatchObject({
      sdg_9_api_integrable: true,
    });
    expect(recommendation.sdg.sdg_12_waste_avoided_units).toBeGreaterThan(0);
  });
});
