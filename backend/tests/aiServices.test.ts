import { afterEach, describe, expect, it } from "vitest";
import { createDb, type DbAdapter } from "../src/db/client.js";
import {
  AMBIGUOUS_EMAIL_FIXTURE,
  CANONICAL_5D_EMAIL,
  seedDatabase,
} from "../src/db/seed.js";
import { explainRecoveryPlan } from "../src/services/explainer.js";
import { extractAndValidateDisruption } from "../src/services/llmExtractor.js";

describe("T-03 AI extraction confirmation gate & explainer", () => {
  let db: DbAdapter | null = null;

  afterEach(async () => {
    if (db) {
      await db.close();
      db = null;
    }
  });

  it("extracts canonical 5d email cleanly in DEMO_MODE and marks ANALYZED", async () => {
    process.env.DEMO_MODE = "true";
    db = await createDb(":memory:");
    await seedDatabase(db, { reset: true });

    const res = await extractAndValidateDisruption(db, CANONICAL_5D_EMAIL);
    expect(res.extraction_mode).toBe("REGEX_FALLBACK");
    expect(res.status).toBe("ANALYZED");
    expect(res.requires_confirmation).toBe(false);
    expect(res.supplier_id).toBe("SUP-01");
    expect(res.po_number).toBe("PO-2026-104");
    expect(res.sku).toBe("SKU-A4-WHT");
    expect(res.affected_qty).toBe(1000);
    expect(res.delay_days).toBe(5);
    expect(res.validation_errors).toEqual([]);
  });

  it("routes ambiguous email without PO/SKU/qty to NEEDS_CONFIRMATION", async () => {
    process.env.DEMO_MODE = "true";
    db = await createDb(":memory:");
    await seedDatabase(db, { reset: true });

    const res = await extractAndValidateDisruption(db, AMBIGUOUS_EMAIL_FIXTURE);
    expect(res.status).toBe("NEEDS_CONFIRMATION");
    expect(res.requires_confirmation).toBe(true);
    expect(res.validation_errors.length).toBeGreaterThan(0);
    expect(res.field_confidences.po_number).toBeLessThan(0.8);
  });

  it("generates grounded numerical Why-This-Plan explanation", async () => {
    process.env.DEMO_MODE = "true";
    const text = await explainRecoveryPlan(
      {
        id: "pln_protect_03",
        objective: "CUSTOMER_PROTECTION",
        estimated_cost_usd: 2705,
        completion_hours: 28,
        orders_protected_count: 4,
        orders_at_risk_count: 0,
        protected_order_numbers: ["ORD-8801", "ORD-8802", "ORD-8803", "ORD-8804"],
        at_risk_order_numbers: [],
        constraint_status: "VALIDATED",
        is_relaxed: false,
        relaxed_constraints: [],
        requires_manager_override: true,
        status: "PENDING_OVERRIDE",
        actions: [
          {
            action_type: "WAREHOUSE_TRANSFER",
            sku: "SKU-A4-WHT",
            quantity: 450,
            source: "WH-STM",
            dest: "WH-SCR",
            cost_usd: 1080,
            eta_hours: 18,
          },
          {
            action_type: "WAREHOUSE_TRANSFER",
            sku: "SKU-A4-WHT",
            quantity: 250,
            source: "WH-NSH",
            dest: "WH-SCR",
            cost_usd: 775,
            eta_hours: 28,
          },
          {
            action_type: "ALT_SUPPLIER_PO",
            sku: "SKU-A4-WHT",
            quantity: 100,
            source: "SUP-02",
            dest: "WH-SCR",
            cost_usd: 850,
            eta_hours: 20,
          },
        ],
      },
      100,
      "WH-SCR",
      2500,
    );

    expect(text).toContain("450");
    expect(text).toContain("WH-STM");
    expect(text).toContain("2,705");
    expect(text).toContain("28h");
  });
});
