import { afterEach, describe, expect, it } from "vitest";
import type { FastifyInstance, InjectOptions } from "fastify";
import { createDb, type DbAdapter } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { buildApp } from "../src/server.js";

describe("Delivery Route Optimizer & Tracking Filters", () => {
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

  it("optimizes multi-stop VRP route across balanced, fastest, and cheapest modes", async () => {
    await start();

    const balanced = await inject({
      method: "GET",
      url: "/api/v1/routes/optimize?warehouse_code=WH-SCR&mode=balanced",
    });
    expect(balanced.statusCode).toBe(200);
    const balancedBody = balanced.json();
    expect(balancedBody.route_id).toBe("VRP-SCR-01");
    expect(balancedBody.stops.length).toBeGreaterThan(0);
    expect(balancedBody.upstream_lanes.length).toBeGreaterThan(0);
    expect(balancedBody.kpis.all_sla_windows_met).toBe(true);

    const fastest = await inject({
      method: "GET",
      url: "/api/v1/routes/optimize?warehouse_code=WH-SCR&mode=fastest",
    });
    expect(fastest.statusCode).toBe(200);
    const fastestBody = fastest.json();
    expect(fastestBody.kpis.estimated_transit_minutes).toBeLessThan(
      balancedBody.kpis.estimated_transit_minutes,
    );

    const cheapest = await inject({
      method: "GET",
      url: "/api/v1/routes/optimize?warehouse_code=WH-SCR&mode=cheapest",
    });
    expect(cheapest.statusCode).toBe(200);
    const cheapestBody = cheapest.json();
    expect(cheapestBody.kpis.route_cost_usd).toBeLessThan(balancedBody.kpis.route_cost_usd);
  });

  it("returns 404 for unknown warehouse in route optimizer", async () => {
    await start();

    const res = await inject({
      method: "GET",
      url: "/api/v1/routes/optimize?warehouse_code=WH-UNKNOWN&mode=balanced",
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().error.code).toBe("NOT_FOUND");
  });

  it("dispatches route idempotently and records audit log", async () => {
    await start();

    const first = await inject({
      method: "POST",
      url: "/api/v1/routes/dispatch",
      payload: {
        route_id: "VRP-SCR-01",
        warehouse_code: "WH-SCR",
        mode: "balanced",
        idempotency_key: "route-key-1",
      },
    });
    expect(first.statusCode).toBe(200);
    const firstBody = first.json();
    expect(firstBody.status).toBe("DISPATCHED");
    expect(firstBody.audit_log_id).toBeTruthy();

    // Idempotent replay
    const replay = await inject({
      method: "POST",
      url: "/api/v1/routes/dispatch",
      payload: {
        route_id: "VRP-SCR-01",
        warehouse_code: "WH-SCR",
        mode: "balanced",
        idempotency_key: "route-key-1",
      },
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json().audit_log_id).toBe(firstBody.audit_log_id);

    // Mismatched route_id with same idempotency_key -> 409
    const conflict = await inject({
      method: "POST",
      url: "/api/v1/routes/dispatch",
      payload: {
        route_id: "VRP-SCR-99",
        warehouse_code: "WH-SCR",
        mode: "balanced",
        idempotency_key: "route-key-1",
      },
    });
    expect(conflict.statusCode).toBe(409);
    expect(conflict.json().error.code).toBe("DUPLICATE_IDEMPOTENCY_KEY");

    // Verify audit log persisted
    const auditRes = await inject({ method: "GET", url: "/api/v1/audit-logs" });
    expect(auditRes.statusCode).toBe(200);
    const logs = auditRes.json().audit_logs as Array<{ action: string; entity_id: string }>;
    expect(logs.some((l) => l.action === "ROUTE_DISPATCHED" && l.entity_id === "VRP-SCR-01")).toBe(
      true,
    );
  });

  it("filters shipments by delayed_only and revised_eta_only", async () => {
    await start();

    const res = await inject({
      method: "GET",
      url: "/api/v1/tracking/shipments?delayed_only=true&revised_eta_only=true",
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    for (const shp of body.shipments as Array<{ delay_days: number; health: string }>) {
      expect(shp.delay_days > 0 || shp.health === "DELAYED").toBe(true);
    }
  });
});
