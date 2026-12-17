import { afterEach, describe, expect, it } from "vitest";
import { buildApp } from "../src/server.js";
import { createDb, type DbAdapter } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import type { FastifyInstance } from "fastify";

describe("T-10 customer communication drafts", () => {
  let db: DbAdapter | null = null;
  let app: FastifyInstance | null = null;

  async function start(): Promise<void> {
    process.env.DEMO_MODE = "true";
    db = await createDb(":memory:");
    await seedDatabase(db, { reset: true });
    app = await buildApp({ db });
  }

  async function verifiedPlan(): Promise<string> {
    const ingest = await app!.inject({ method: "POST", url: "/api/v1/disruptions/ingest", payload: { source_type: "EMAIL", preset_key: "dunder_mifflin_5d" } });
    const disruptionId = ingest.json().disruption.id as string;
    const generate = await app!.inject({ method: "POST", url: `/api/v1/disruptions/${disruptionId}/plans/generate`, payload: {} });
    const planId = generate.json().plans[0].id as string;
    await app!.inject({ method: "POST", url: `/api/v1/plans/${planId}/decision`, payload: { idempotency_key: "draft-approval", decision: "APPROVE", approver_name: "Michael Scott", override_confirmed: true, confirm_stale_stock: true } });
    await app!.inject({ method: "POST", url: `/api/v1/plans/${planId}/execute`, payload: { idempotency_key: "draft-execution", simulate_execution: true } });
    const verify = await app!.inject({ method: "POST", url: `/api/v1/plans/${planId}/verify`, payload: { simulate_delivery_confirmation: true } });
    expect(verify.json().plan_status).toBe("VERIFIED");
    return planId;
  }

  afterEach(async () => {
    if (app) await app.close();
    if (db) await db.close();
    app = null;
    db = null;
  });

  it("blocks generation before plan verification", async () => {
    await start();
    const ingest = await app!.inject({ method: "POST", url: "/api/v1/disruptions/ingest", payload: { source_type: "EMAIL", preset_key: "dunder_mifflin_5d" } });
    const disruptionId = ingest.json().disruption.id as string;
    const generate = await app!.inject({ method: "POST", url: `/api/v1/disruptions/${disruptionId}/plans/generate`, payload: {} });
    const planId = generate.json().plans[0].id as string;
    const response = await app!.inject({ method: "POST", url: `/api/v1/plans/${planId}/customer-drafts` });
    expect(response.statusCode).toBe(422);
    expect(response.json().error.code).toBe("INVALID_STATE_TRANSITION");
  });

  it("creates customer-specific unsent drafts and persists each in DRAFT state", async () => {
    await start();
    const planId = await verifiedPlan();
    const response = await app!.inject({ method: "POST", url: `/api/v1/plans/${planId}/customer-drafts` });
    expect(response.statusCode).toBe(200);
    const body = response.json();
    expect(body).toMatchObject({ plan_id: planId, status: "DRAFT" });
    expect(body.drafts.length).toBeGreaterThan(0);
    for (const draft of body.drafts) {
      expect(draft).toMatchObject({ plan_id: planId, status: "DRAFT" });
      expect(draft.subject).toContain(draft.order_number);
      expect(draft.body).toContain(draft.customer_name);
      expect(draft.body).toContain("verified");
    }
    const stored = await db!.all<{ new_state: string }>("SELECT new_state FROM audit_logs WHERE entity_type='customer_draft' AND action='CUSTOMER_DRAFT_CREATED'");
    expect(stored).toHaveLength(body.drafts.length);
    expect(stored.every((row) => JSON.parse(row.new_state).status === "DRAFT")).toBe(true);
  });
});
