<<<<<<< HEAD
import { afterEach, describe, expect, it } from "vitest";
import { createDb, type DbAdapter } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { analyzeImpact } from "../src/services/impactEngine.js";
import { simulateWhatIf, solveRecoveryPlans } from "../src/services/solver.js";

describe("T-04 Impact Engine, HiGHS MILP 3-objective solver & What-If isolation", () => {
  let db: DbAdapter | null = null;

  afterEach(async () => {
    if (db) {
      await db.close();
      db = null;
    }
  });

  it("computes exact 5d blast radius and 3 distinct HiGHS MILP recovery plans", async () => {
    process.env.DEMO_MODE = "true";
    db = await createDb(":memory:");
    await seedDatabase(db, { reset: true });

    const impact = await analyzeImpact(db, {
      poNumber: "PO-2026-104",
      sku: "SKU-A4-WHT",
      delayDays: 5,
      affectedQty: 1000,
    });

    expect(impact.impact_summary.available_to_promise).toBe(100);
    expect(impact.impact_summary.net_shortfall_boxes).toBe(800);
    expect(impact.impact_summary.affected_orders_count).toBe(3);
    expect(impact.impact_summary.safe_orders_count).toBe(1);
    expect(impact.impact_summary.is_stale).toBe(false);

    const solved = await solveRecoveryPlans(impact);
    expect(solved.feasible_count).toBe(3);
    expect(solved.plans).toHaveLength(3);

    const cheapest = solved.plans.find((p) => p.objective === "CHEAPEST")!;
    const fastest = solved.plans.find((p) => p.objective === "FASTEST")!;
    const protect = solved.plans.find((p) => p.objective === "CUSTOMER_PROTECTION")!;

    expect(cheapest.estimated_cost_usd).toBe(1855);
    expect(cheapest.orders_protected_count).toBe(3);
    expect(cheapest.requires_manager_override).toBe(false);

    expect(fastest.completion_hours).toBe(20);
    expect(fastest.estimated_cost_usd).toBe(4055);
    expect(fastest.orders_protected_count).toBe(4);
    expect(fastest.requires_manager_override).toBe(true);

    expect(protect.estimated_cost_usd).toBe(2705);
    expect(protect.orders_protected_count).toBe(4);
    expect(protect.requires_manager_override).toBe(true);
    expect(solved.baseline_comparison.estimated_savings_usd).toBeGreaterThan(0);
  });

  it("never fabricates 3 plans under tight budget_cap and supports allow_relaxed", async () => {
    db = await createDb(":memory:");
    await seedDatabase(db, { reset: true });

    const impact = await analyzeImpact(db, {
      poNumber: "PO-2026-104",
      sku: "SKU-A4-WHT",
      delayDays: 5,
    });

    // At $2,200 cap, only CHEAPEST ($1,855) is feasible; FASTEST & CUSTOMER_PROTECTION are blocked
    const partialBudget = await solveRecoveryPlans(impact, { budgetCapUsd: 2200 });
    expect(partialBudget.feasible_count).toBe(1);
    expect(partialBudget.plans[0]?.objective).toBe("CHEAPEST");
    expect(partialBudget.blocking_constraints.length).toBe(2);

    // At $1,000 cap without relaxation, 0 strict plans exist
    const infeasible = await solveRecoveryPlans(impact, { budgetCapUsd: 1000, allowRelaxed: false });
    expect(infeasible.feasible_count).toBe(0);
    expect(infeasible.plans).toHaveLength(0);
    expect(infeasible.blocking_constraints.length).toBe(3);

    // With allow_relaxed: true, returns labelled partial-fulfilment plan requiring override
    const relaxed = await solveRecoveryPlans(impact, { budgetCapUsd: 1000, allowRelaxed: true });
    expect(relaxed.feasible_count).toBe(1);
    expect(relaxed.plans[0]?.is_relaxed).toBe(true);
    expect(relaxed.plans[0]?.constraint_status).toBe("RELAXED");
    expect(relaxed.plans[0]?.requires_manager_override).toBe(true);
  });

  it("runs stateless 5d -> 7d What-If simulation with diff_from_baseline and zero DB mutation", async () => {
    db = await createDb(":memory:");
    await seedDatabase(db, { reset: true });

    const beforeInv = await db.all<{ physical_quantity: number; reserved_quantity: number }>(
      "SELECT physical_quantity, reserved_quantity FROM inventory ORDER BY id",
    );

    const sim = await simulateWhatIf(db, {
      disruptionId: "dis_sim_test",
      poNumber: "PO-2026-104",
      sku: "SKU-A4-WHT",
      originalDelivery: "2026-12-20",
      originalDelayDays: 5,
      affectedQty: 1000,
      simulatedDelayDays: 7,
    });

    expect(sim.impact.impact_summary.net_shortfall_boxes).toBe(1000);
    expect(sim.impact.impact_summary.affected_orders_count).toBe(4);
    expect(sim.diff_from_baseline.newly_at_risk_orders).toEqual(["ORD-8804"]);
    expect(sim.diff_from_baseline.shortfall_delta_boxes).toBe(200);

    const afterInv = await db.all<{ physical_quantity: number; reserved_quantity: number }>(
      "SELECT physical_quantity, reserved_quantity FROM inventory ORDER BY id",
    );
    expect(afterInv).toEqual(beforeInv);
=======
import { describe, expect, it } from "vitest";
import { calculateImpact, createSnapshotHash, type InventoryPosition } from "../src/services/impactEngine.js";
import { generatePlans } from "../src/services/solver.js";

const inventory: InventoryPosition[] = [
  { warehouse_code: "WH-SCR", physical: 300, reserved: 200, safety_buffer_qty: 20, last_verified_at: "2026-12-17T12:00:00Z", stock_source: "ERP_SYNC" },
  { warehouse_code: "WH-STM", physical: 550, reserved: 100, safety_buffer_qty: 0, last_verified_at: "2026-12-17T12:00:00Z", stock_source: "ERP_SYNC" },
  { warehouse_code: "WH-NSH", physical: 400, reserved: 150, safety_buffer_qty: 0, last_verified_at: "2026-12-17T12:00:00Z", stock_source: "ERP_SYNC" },
];
const orders = [
  { order_number: "ORD-1", customer_name: "A", sku: "SKU-A4-WHT", quantity: 350, delivery_deadline: "2026-12-22", priority: "CRITICAL" as const, penalty_usd: 1800 },
  { order_number: "ORD-2", customer_name: "B", sku: "SKU-A4-WHT", quantity: 300, delivery_deadline: "2026-12-23", priority: "HIGH" as const, penalty_usd: 950 },
  { order_number: "ORD-3", customer_name: "C", sku: "SKU-A4-WHT", quantity: 250, delivery_deadline: "2026-12-24", priority: "HIGH" as const, penalty_usd: 800 },
  { order_number: "ORD-4", customer_name: "D", sku: "SKU-A4-WHT", quantity: 200, delivery_deadline: "2026-12-27", priority: "MEDIUM" as const, penalty_usd: 350 },
];

describe("impact and recovery solver", () => {
  it("subtracts reserved and safety buffer stock and flags stale inventory", () => {
    const impact = calculateImpact({ warehouse_code: "WH-SCR", sku: "SKU-A4-WHT", affected_qty: 1000, revised_delivery: "2026-12-25", inventory, orders, now: "2026-12-18T13:00:00Z" });
    expect(impact.impact_summary.available_to_promise).toBe(80);
    expect(impact.impact_summary.net_shortfall_boxes).toBe(820);
    expect(impact.network_inventory[0].is_stale).toBe(true);
  });

  it("returns only solver-backed feasible plans and stable canonical snapshot hashes", async () => {
    const impact = calculateImpact({ warehouse_code: "WH-SCR", sku: "SKU-A4-WHT", affected_qty: 1000, revised_delivery: "2026-12-25", inventory, orders, now: "2026-12-17T12:00:00Z" });
    const generated = await generatePlans({
      disruption_id: "dis-1", delay_days: 5, sku: "SKU-A4-WHT", warehouse_code: "WH-SCR", impact, inventory,
      transfer_lanes: [
        { source: "WH-STM", dest: "WH-SCR", cost_per_unit_usd: 2.4, transit_hours: 18 },
        { source: "WH-NSH", dest: "WH-SCR", cost_per_unit_usd: 3.1, transit_hours: 28 },
      ],
      expedite_suppliers: [{ supplier_id: "SUP-02", expedite_lead_hours: 20, surcharge_per_unit_usd: 8.5, moq: 100, max_qty: 600 }],
    });
    expect(generated.feasible_count).toBeGreaterThan(0);
    expect(generated.feasible_count).toBeLessThanOrEqual(3);
    expect(generated.plans.every((plan) => plan.snapshot_hash === generated.snapshot_hash)).toBe(true);
    expect(generated.plans.every((plan) => plan.actions.reduce((sum, action) => sum + action.quantity, 0) + impact.impact_summary.available_to_promise >= impact.impact_summary.net_shortfall_boxes)).toBe(true);
    expect(generated.baseline_comparison).toHaveProperty("estimated_savings_usd");
    expect(createSnapshotHash({ b: 1, a: 2 })).toBe(createSnapshotHash({ a: 2, b: 1 }));
>>>>>>> 125e16a (checkpoint 1 - T4 and T5)
  });
});
