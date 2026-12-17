import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance, InjectOptions } from "fastify";
import { createDb, type DbAdapter } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { buildApp } from "../src/server.js";

describe("Analytics Intelligence (Distributor Efficiency, Supplier Reliability, Explicit SDG Alignment)", () => {
  let db: DbAdapter | null = null;
  let app: FastifyInstance | null = null;

  async function start(seeded = true): Promise<void> {
    process.env.DEMO_MODE = "true";
    db = await createDb(":memory:");
    if (seeded) {
      await seedDatabase(db, { reset: true });
    }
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

  it("computes warehouse-wise distributor efficiency connected to recovery plans and inventory", async () => {
    await start();
    const res = await inject({ method: "GET", url: "/api/v1/analytics/distributor-efficiency" });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.summary.total_orders).toBe(14);
    expect(body.summary.protected_orders).toBe(6);
    expect(body.summary.overall_fill_rate_pct).toBeGreaterThan(0);
    expect(body.summary.avg_fulfilment_hours_measured).toBeGreaterThan(0);
    expect(body.summary.distribution_cost_per_order_measured_usd).toBeGreaterThan(0);
    expect(body.summary.warehouse_utilisation_pct).toBeGreaterThan(0);
    expect(body.summary.transfer_share_pct).toBeGreaterThan(50);
    expect(body.summary.action_execution_success_rate_pct).toBe(100);
    expect(body.summary.orders_protected_verified).toBe(5);
    expect(body.summary.sla_penalties_avoided_usd).toBeGreaterThan(0);

    expect(body.warehouses).toHaveLength(3);
    for (const wh of body.warehouses) {
      expect(wh.total_orders).toBeGreaterThan(0);
      expect(wh.fill_rate_pct).not.toBeNull();
      expect(wh.utilisation_pct).toBeGreaterThan(0);
    }
    expect(body.lane_benchmarks.length).toBeGreaterThanOrEqual(4);
  });

  it("computes strictly observed supplier reliability and multi-period trends without fabricating history", async () => {
    await start();
    const res = await inject({ method: "GET", url: "/api/v1/analytics/supplier-reliability" });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.summary.total_suppliers).toBe(5);
    expect(body.summary.total_observed_pos).toBe(12);
    expect(body.summary.total_observed_delay_events).toBeGreaterThanOrEqual(4);
    expect(body.summary.trend_available).toBe(true);
    expect(body.trend_points.length).toBeGreaterThanOrEqual(4);

    const sup01 = body.suppliers.find((s: { code: string }) => s.code === "SUP-01");
    const sup02 = body.suppliers.find((s: { code: string }) => s.code === "SUP-02");
    expect(sup01.total_purchase_orders).toBe(3);
    expect(sup01.observed_delay_frequency).toBe(2);
    expect(sup01.avg_delay_duration_days).toBe(3.5);
    expect(sup01.observed_on_time_delivery_rate_pct).toBeCloseTo(33.3, 1);
    expect(sup02.observed_on_time_delivery_rate_pct).toBe(100);
    expect(sup02.recovery_pos_executed).toBe(1);
  });

  it("never manufactures historical trend points when DB has sparse supplier history", async () => {
    await start(false);
    await db!.run(
      "INSERT INTO suppliers (id, code, name, reliability_score) VALUES ('SUP-01', 'SUP-01', 'Hammermill', 0.86)",
    );

    const res = await inject({ method: "GET", url: "/api/v1/analytics/supplier-reliability" });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.summary.trend_available).toBe(false);
    expect(body.trend_points).toEqual([]);
    expect(body.suppliers[0]).toMatchObject({
      code: "SUP-01",
      configured_reliability_score: 0.86,
      total_purchase_orders: 0,
      observed_on_time_delivery_rate_pct: null,
      observed_delay_frequency: 0,
      avg_delay_duration_days: null,
    });
  });

  it("returns explicit SDG 9, 12, and 13 alignment separating measured outcomes from estimates", async () => {
    await start();
    const res = await inject({ method: "GET", url: "/api/v1/analytics/sdg-alignment?horizon_days=28" });
    expect(res.statusCode).toBe(200);
    const body = res.json();

    expect(body.sdg_9.measured_outcomes.verified_recovery_plans_count).toBe(4);
    expect(body.sdg_9.measured_outcomes.action_success_rate_pct).toBe(100);
    expect(body.sdg_9.measured_outcomes.api_integrable).toBe(true);

    expect(body.sdg_12.measured_outcomes.orders_protected_verified_count).toBe(5);
    expect(body.sdg_12.measured_outcomes.inventory_freshness_pct).toBe(100);
    expect(body.sdg_12.estimates.restock_waste_avoided_units_estimate).toBeGreaterThan(0);

    expect(body.sdg_13.measured_outcomes.executed_transfer_boxes).toBe(920);
    expect(body.sdg_13.measured_outcomes.executed_expedite_boxes).toBe(100);
    expect(body.sdg_13.estimates.estimated_co2_avoided_kg).toBeGreaterThan(0);
    expect(body.sdg_13.estimates.methodology_note).toContain("not audited LCA");
  });

  it("allows state-changing endpoints when DEMO_MODE=false without X-Demo-Token", async () => {
    await start();
    process.env.DEMO_MODE = "false";
    const res = await inject({ method: "POST", url: "/api/v1/demo/reset" });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("reset");
  });
});
