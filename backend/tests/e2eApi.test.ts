import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server.js";
import { createDb, type DbAdapter } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import type { FastifyInstance, InjectOptions } from "fastify";

const canonical = { source_type: "EMAIL", preset_key: "dunder_mifflin_5d" };
const ambiguous = { source_type: "EMAIL", preset_key: "dunder_mifflin_ambiguous" };
const confirmed = {
  supplier_id: "SUP-01", po_number: "PO-2026-104", sku: "SKU-A4-WHT", affected_qty: 1000,
  original_delivery: "2026-12-20", revised_delivery: "2026-12-25", confirmed_by: "Michael Scott",
};

describe("T-09 full API acceptance flow", () => {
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

  async function ingestCanonical(): Promise<string> {
    const response = await inject({ method: "POST", url: "/api/v1/disruptions/ingest", payload: canonical });
    expect(response.statusCode).toBe(201);
    return response.json().disruption.id as string;
  }

  async function generatePlan(disruptionId: string, payload: object = {}) {
    const response = await inject({ method: "POST", url: `/api/v1/disruptions/${disruptionId}/plans/generate`, payload });
    return response;
  }

  afterEach(async () => {
    if (app) await app.close();
    if (db) await db.close();
    app = null;
    db = null;
  });

  it("1. resets to the canonical seed through the API", async () => {
    await start();
    const response = await inject({ method: "POST", url: "/api/v1/demo/reset" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toMatchObject({ status: "reset", warehouses_seeded: 3, suppliers_seeded: 5, orders_seeded: 14 });
  });

  it("2. ingests the canonical delay as analyzed and returns impact", async () => {
    await start();
    const response = await inject({ method: "POST", url: "/api/v1/disruptions/ingest", payload: canonical });
    expect(response.statusCode).toBe(201);
    expect(response.json()).toMatchObject({ disruption: { po_number: "PO-2026-104", sku: "SKU-A4-WHT", delay_days: 5, status: "ANALYZED" } });
    expect(response.json().affected_orders).toHaveLength(4);
  });

  it("3. blocks planning for an ambiguous extraction", async () => {
    await start();
    const response = await inject({ method: "POST", url: "/api/v1/disruptions/ingest", payload: ambiguous });
    const id = response.json().disruption.id as string;
    const planning = await generatePlan(id);
    expect(response.json().disruption.status).toBe("NEEDS_CONFIRMATION");
    expect(planning.statusCode).toBe(422);
    expect(planning.json().error.code).toBe("CONFIRMATION_REQUIRED");
  });

  it("4. confirms ambiguous fields and unlocks planning", async () => {
    await start();
    const ingested = await inject({ method: "POST", url: "/api/v1/disruptions/ingest", payload: ambiguous });
    const id = ingested.json().disruption.id as string;
    const confirmation = await inject({ method: "POST", url: `/api/v1/disruptions/${id}/confirm`, payload: confirmed });
    expect(confirmation.statusCode).toBe(200);
    expect(confirmation.json().disruption).toMatchObject({ status: "ANALYZED", extraction_mode: "HUMAN_CONFIRMED", requires_confirmation: false });
    expect((await generatePlan(id)).statusCode).toBe(200);
  });

  it("5. exposes deterministic blast radius and inventory freshness", async () => {
    await start();
    const id = await ingestCanonical();
    const response = await inject({ method: "GET", url: `/api/v1/disruptions/${id}/blast-radius` });
    expect(response.statusCode).toBe(200);
    expect(response.json().network_inventory).toHaveLength(3);
    expect(response.json().network_inventory.find((item: { warehouse_code: string }) => item.warehouse_code === "WH-SCR")).toHaveProperty("safety_buffer_qty");
  });

  it("6. returns solver infeasibility and blocking constraints under an impossible budget", async () => {
    await start();
    const id = await ingestCanonical();
    const response = await generatePlan(id, { budget_cap_usd: 1, allow_relaxed: false });
    expect(response.statusCode).toBe(422);
    expect(response.json().error).toMatchObject({ code: "SOLVER_INFEASIBLE" });
    expect(response.json().error.details.blocking_constraints.length).toBeGreaterThan(0);
  });

  it("7. returns only actual feasible plans and calculated baseline metrics", async () => {
    await start();
    const id = await ingestCanonical();
    const response = await generatePlan(id);
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body.feasible_count).toBe(body.plans.length);
    expect(body.feasible_count).toBeGreaterThanOrEqual(0);
    expect(body.feasible_count).toBeLessThanOrEqual(3);
    expect(body.baseline_comparison).toMatchObject({ manual_naive_expedite_cost_usd: expect.any(Number), recommended_plan_cost_usd: expect.any(Number), estimated_savings_usd: expect.any(Number), sla_penalties_avoided_usd: expect.any(Number) });
  });

  it("8. simulates What-If statelessly and returns explicit baseline deltas", async () => {
    await start();
    const id = await ingestCanonical();
    const before = await db!.get<{ physical_quantity: number; reserved_quantity: number; status: string }>("SELECT i.physical_quantity, i.reserved_quantity, o.status FROM inventory i JOIN warehouses w ON w.id=i.warehouse_id JOIN customer_orders o ON o.warehouse_id=w.id WHERE w.code='WH-SCR' LIMIT 1");
    const beforePlanCount = await db!.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM recovery_plans");
    const response = await inject({ method: "POST", url: `/api/v1/disruptions/${id}/simulate`, payload: { delay_days: 7 } });
    expect(response.statusCode).toBe(200);
    expect(response.json().diff_from_baseline).toMatchObject({ original_delay_days: 5, simulated_delay_days: 7 });
    expect(response.json().diff_from_baseline).toHaveProperty("newly_at_risk_orders");
    const after = await db!.get<{ physical_quantity: number; reserved_quantity: number; status: string }>("SELECT i.physical_quantity, i.reserved_quantity, o.status FROM inventory i JOIN warehouses w ON w.id=i.warehouse_id JOIN customer_orders o ON o.warehouse_id=w.id WHERE w.code='WH-SCR' LIMIT 1");
    expect(after).toEqual(before);
    const afterPlanCount = await db!.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM recovery_plans");
    expect(afterPlanCount).toEqual(beforePlanCount);
  });

  it("9. rejects approval with STALE_PLAN after snapshot data changes", async () => {
    await start();
    const id = await ingestCanonical();
    const generated = await generatePlan(id);
    const planId = generated.json().plans[0].id as string;
    await db!.run("UPDATE inventory SET physical_quantity = physical_quantity + 1 WHERE warehouse_id='WH-SCR' AND product_id='SKU-A4-WHT'");
    const response = await inject({ method: "POST", url: `/api/v1/plans/${planId}/decision`, payload: { idempotency_key: "stale-once", decision: "APPROVE", approver_name: "Michael Scott", override_confirmed: true, confirm_stale_stock: true } });
    expect(response.statusCode).toBe(409);
    expect(response.json().error.code).toBe("STALE_PLAN");
    expect((await db!.get<{ status: string }>("SELECT status FROM recovery_plans WHERE id=?", [planId]))?.status).toBe("STALE");
  });

  it("10. makes approval retries idempotent", async () => {
    await start();
    const id = await ingestCanonical();
    const generated = await generatePlan(id);
    const planId = generated.json().plans[0].id as string;
    const payload = { idempotency_key: "approve-once", decision: "APPROVE", approver_name: "Michael Scott", override_confirmed: true, confirm_stale_stock: true };
    const first = await inject({ method: "POST", url: `/api/v1/plans/${planId}/decision`, payload });
    const retry = await inject({ method: "POST", url: `/api/v1/plans/${planId}/decision`, payload });
    expect(first.statusCode).toBe(200);
    expect(first.json().idempotent_replay).toBe(false);
    expect(retry.json().idempotent_replay).toBe(true);
    expect(await db!.get<{ count: number }>("SELECT COUNT(*) AS count FROM approvals WHERE idempotency_key='approve-once'")).toMatchObject({ count: 1 });
  });

  it("11. keeps approval, execution and verification as separate states and retries execution safely", async () => {
    await start();
    const id = await ingestCanonical();
    const generated = await generatePlan(id);
    const planId = generated.json().plans[0].id as string;
    await inject({ method: "POST", url: `/api/v1/plans/${planId}/decision`, payload: { idempotency_key: "approve-exec-flow", decision: "APPROVE", approver_name: "Michael Scott", override_confirmed: true, confirm_stale_stock: true } });
    expect((await db!.get<{ status: string }>("SELECT status FROM recovery_plans WHERE id=?", [planId]))?.status).toBe("APPROVED");
    const earlyVerify = await inject({ method: "POST", url: `/api/v1/plans/${planId}/verify`, payload: {} });
    expect(earlyVerify.statusCode).toBe(422);
    const executePayload = { idempotency_key: "execute-once", simulate_execution: true };
    const execute = await inject({ method: "POST", url: `/api/v1/plans/${planId}/execute`, payload: executePayload });
    const retry = await inject({ method: "POST", url: `/api/v1/plans/${planId}/execute`, payload: executePayload });
    expect(execute.statusCode).toBe(200);
    expect(execute.json().plan_status).toBe("EXECUTING");
    expect(retry.json().idempotent_replay).toBe(true);
    expect((await db!.get<{ status: string }>("SELECT status FROM customer_orders WHERE order_number='ORD-8801'"))?.status).not.toBe("VERIFIED");
    const verified = await inject({ method: "POST", url: `/api/v1/plans/${planId}/verify`, payload: { simulate_delivery_confirmation: true } });
    expect(verified.statusCode).toBe(200);
    expect(verified.json().plan_status).toBe("VERIFIED");
    expect((await db!.get<{ status: string }>("SELECT status FROM recovery_plans WHERE id=?", [planId]))?.status).toBe("VERIFIED");
  });

  it("12. creates a linked replan disruption after a secondary failure", async () => {
    await start();
    const id = await ingestCanonical();
    const generated = await generatePlan(id);
    const planId = generated.json().plans[0].id as string;
    await inject({ method: "POST", url: `/api/v1/plans/${planId}/decision`, payload: { idempotency_key: "approve-failure", decision: "APPROVE", approver_name: "Michael Scott", override_confirmed: true, confirm_stale_stock: true } });
    const executed = await inject({ method: "POST", url: `/api/v1/plans/${planId}/execute`, payload: { idempotency_key: "execute-failure", simulate_execution: true, simulate_failure_action_index: 0 } });
    expect(executed.statusCode).toBe(200);
    expect(executed.json().plan_status).toMatch(/PARTIALLY_EXECUTED|FAILED/);
    expect(executed.json().replan_disruption_id).toBeTruthy();
    const child = await db!.get<{ parent_disruption_id: string }>("SELECT parent_disruption_id FROM disruption_events WHERE id=?", [executed.json().replan_disruption_id]);
    expect(child?.parent_disruption_id).toBe(id);
  });
});
