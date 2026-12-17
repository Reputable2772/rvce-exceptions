/** Repeatable, in-process walkthrough of the Dunder Mifflin recovery API. */

import type { InjectOptions } from "fastify";
import { buildApp } from "../backend/src/server.js";
import { createDb } from "../backend/src/db/client.js";
import { CANONICAL_5D_EMAIL } from "../backend/src/db/seed.js";

async function main(): Promise<void> {
  process.env.DEMO_MODE = process.env.DEMO_MODE ?? "true";
  const db = await createDb();
  const app = await buildApp({ db });
  const call = async (options: InjectOptions, expectedStatus: number) => {
    const response = await app.inject(options);
    if (response.statusCode !== expectedStatus) {
      throw new Error(`${options.method} ${options.url} returned ${response.statusCode}: ${response.body}`);
    }
    return response.json() as Record<string, any>;
  };

  try {
    await call({ method: "POST", url: "/api/v1/demo/reset" }, 200);
    const ambiguous = await call({
      method: "POST", url: "/api/v1/disruptions/ingest",
      payload: { source_type: "EMAIL", raw_text: "Our copy paper delivery may be delayed by snow next week." },
    }, 201);
    if (ambiguous.disruption.status !== "NEEDS_CONFIRMATION") {
      throw new Error("Expected the ambiguous demo email to require confirmation.");
    }
    const confirmed = await call({
      method: "POST", url: `/api/v1/disruptions/${ambiguous.disruption.id}/confirm`,
      payload: {
        supplier_id: "SUP-01", po_number: "PO-2026-104", sku: "SKU-A4-WHT", affected_qty: 1000,
        original_delivery: "2026-12-20", revised_delivery: "2026-12-25", confirmed_by: "Michael Scott",
      },
    }, 200);

    const canonical = await call({
      method: "POST", url: "/api/v1/disruptions/ingest",
      payload: { source_type: "EMAIL", raw_text: CANONICAL_5D_EMAIL },
    }, 201);
    const disruptionId = canonical.disruption.id as string;
    const whatIf = await call({
      method: "POST", url: `/api/v1/disruptions/${disruptionId}/simulate`, payload: { delay_days: 7 },
    }, 200);
    const plans = await call({
      method: "POST", url: `/api/v1/disruptions/${disruptionId}/plans/generate`,
      payload: { budget_cap_usd: null, allow_relaxed: false, include_baseline_comparison: true },
    }, 200);
    const selected = (plans.plans as Array<Record<string, any>>).slice().sort(
      (a, b) => Number(a.estimated_cost_usd) - Number(b.estimated_cost_usd),
    )[0];
    if (!selected) throw new Error("The seeded disruption produced no feasible recovery plan.");

    const decision = {
      idempotency_key: "demo-approval-001", decision: "APPROVE", approver_name: "Michael Scott",
      override_confirmed: true, confirm_stale_stock: true, notes: "Approved in repeatable demo.",
    };
    await call({ method: "POST", url: `/api/v1/plans/${selected.id}/decision`, payload: decision }, 200);
    const execution = {
      idempotency_key: "demo-execution-001", simulate_execution: true,
    };
    const executed = await call({ method: "POST", url: `/api/v1/plans/${selected.id}/execute`, payload: execution }, 200);
    const verified = await call({
      method: "POST", url: `/api/v1/plans/${selected.id}/verify`,
      payload: { simulate_delivery_confirmation: true, secondary_disruption: false },
    }, 200);

    console.log(JSON.stringify({
      status: "demo_complete",
      confirmation_gate: confirmed.disruption.status,
      disruption_id: disruptionId,
      what_if: whatIf.diff_from_baseline,
      feasible_count: plans.feasible_count,
      baseline_comparison: plans.baseline_comparison,
      selected_plan_id: selected.id,
      execution_status: executed.plan_status,
      verification_status: verified.plan_status,
    }, null, 2));
  } finally {
    await app.close();
    await db.close();
  }
}

main().catch((error: unknown) => {
  console.error("Demo failed:", error);
  process.exitCode = 1;
});
