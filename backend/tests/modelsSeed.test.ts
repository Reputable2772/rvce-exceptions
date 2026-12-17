import { afterEach, describe, expect, it } from "vitest";
import {
  computeAvailableToPromise,
  computeInventoryStale,
  createDb,
  lockClause,
  toPostgresParams,
  type DbAdapter,
  type DbExecutor,
} from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";

describe("T-06 DB schema, ATP/freshness invariants & seed --reset", () => {
  let db: DbAdapter | null = null;

  afterEach(async () => {
    if (db) {
      await db.close();
      db = null;
    }
  });

  it("seeds Dunder Mifflin twin idempotently and enforces ATP/freshness invariants", async () => {
    db = await createDb(":memory:");
    const first = await seedDatabase(db);
    expect(first).toEqual({
      warehouses_seeded: 3,
      suppliers_seeded: 5,
      purchase_orders_seeded: 12,
      shipments_seeded: 5,
      orders_seeded: 14,
      demand_history_seeded: 108,
      historical_recoveries_seeded: 4,
    });

    // Second seed without reset stays idempotent
    const second = await seedDatabase(db);
    expect(second).toEqual(first);

    const inv = await db.get<{
      physical_quantity: number;
      reserved_quantity: number;
      safety_buffer_qty: number;
      last_verified_at: string;
      stock_source: string;
      is_stale: number;
    }>(
      "SELECT physical_quantity, reserved_quantity, safety_buffer_qty, last_verified_at, stock_source, is_stale FROM inventory WHERE warehouse_id = 'WH-SCR' AND product_id = 'SKU-A4-WHT'",
    );
    expect(inv).toBeDefined();
    expect(computeAvailableToPromise(inv!)).toBe(100);
    expect(computeInventoryStale(inv!)).toBe(false);

    // Safety buffer reduces ATP
    expect(
      computeAvailableToPromise({
        ...inv!,
        safety_buffer_qty: 25,
      }),
    ).toBe(75);

    // Stale (>24h) or UNVERIFIED stock flagged
    const oldTs = new Date(Date.now() - 48 * 3_600_000).toISOString();
    expect(
      computeInventoryStale({
        last_verified_at: oldTs,
        stock_source: "ERP_SYNC",
        is_stale: 0,
      }),
    ).toBe(true);
    expect(
      computeInventoryStale({
        last_verified_at: new Date().toISOString(),
        stock_source: "UNVERIFIED",
        is_stale: 0,
      }),
    ).toBe(true);

    // CHECK constraint prevents reserved > physical
    await expect(
      db.run("UPDATE inventory SET reserved_quantity = 9999 WHERE warehouse_id = 'WH-SCR'"),
    ).rejects.toThrow();

    // Reset restores clean counts
    await db.run("UPDATE inventory SET reserved_quantity = 250 WHERE warehouse_id = 'WH-SCR' AND product_id = 'SKU-A4-WHT'");
    await seedDatabase(db, { reset: true });
    const resetInv = await db.get<{ reserved_quantity: number }>(
      "SELECT reserved_quantity FROM inventory WHERE warehouse_id = 'WH-SCR' AND product_id = 'SKU-A4-WHT'",
    );
    expect(resetInv?.reserved_quantity).toBe(200);

    // Postgres SQL helper portability checks
    expect(
      toPostgresParams("SELECT * FROM inventory WHERE warehouse_id = ? AND product_id = ?"),
    ).toBe("SELECT * FROM inventory WHERE warehouse_id = $1 AND product_id = $2");
    expect(lockClause({ dialect: "sqlite" } as DbExecutor)).toBe("");
    expect(lockClause({ dialect: "postgres" } as DbExecutor)).toBe(" FOR UPDATE");
    expect(lockClause({ dialect: "postgres" } as DbExecutor, "i")).toBe(" FOR UPDATE OF i");
  });
});
