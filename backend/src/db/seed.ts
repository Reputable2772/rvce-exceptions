import { createDb, type DbAdapter, type DbExecutor } from "./client.js";
import { ALL_TABLE_NAMES_DELETE_ORDER } from "./schema.js";

export interface SeedResult {
  warehouses_seeded: number;
  suppliers_seeded: number;
  orders_seeded: number;
  demand_history_seeded: number;
}

export const CANONICAL_5D_EMAIL =
  "From: dispatch@hammermill-millworks.com\n" +
  "Subject: URGENT Delay Notice - PO-2026-104\n" +
  "Hi Dunder Mifflin Scranton team,\n" +
  "Due to rail freight congestion in Erie, Purchase Order PO-2026-104 for 1,000 boxes of SKU-A4-WHT (8.5x11 Copy Paper) originally scheduled for 2026-12-20 will now arrive on 2026-12-25 (5 days late).";

export const AMBIGUOUS_EMAIL_FIXTURE =
  "From: logistics@paper-partner.example\n" +
  "Subject: Heads up on upcoming copy paper truck\n" +
  "Our Midwest truck might slip a few days next week due to snow. Please check your open paper order.";

async function clearAllTables(tx: DbExecutor): Promise<void> {
  for (const table of ALL_TABLE_NAMES_DELETE_ORDER) {
    await tx.run(`DELETE FROM ${table}`);
  }
}

export async function seedDatabase(
  db: DbAdapter,
  options: { reset?: boolean; verifiedAt?: string } = {},
): Promise<SeedResult> {
  const reset = options.reset ?? false;
  const verifiedAt = options.verifiedAt ?? new Date().toISOString();

  return db.transaction(async (tx) => {
    if (reset) {
      await clearAllTables(tx);
    } else {
      const existing = await tx.get<{ cnt: number }>(
        "SELECT COUNT(*) AS cnt FROM warehouses",
      );
      if (Number(existing?.cnt ?? 0) > 0) {
        const sup = await tx.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM suppliers");
        const ord = await tx.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM customer_orders");
        const hist = await tx.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM demand_history");
        return {
          warehouses_seeded: Number(existing?.cnt ?? 0),
          suppliers_seeded: Number(sup?.cnt ?? 0),
          orders_seeded: Number(ord?.cnt ?? 0),
          demand_history_seeded: Number(hist?.cnt ?? 0),
        };
      }
    }

    const warehouses = [
      ["WH-SCR", "WH-SCR", "Scranton Hub", "Scranton, PA"],
      ["WH-STM", "WH-STM", "Stamford Annex", "Stamford, CT"],
      ["WH-NSH", "WH-NSH", "Nashua Depot", "Nashua, NH"],
    ] as const;

    for (const w of warehouses) {
      await tx.run(
        "INSERT INTO warehouses (id, code, name, location) VALUES (?, ?, ?, ?)",
        [...w],
      );
    }

    const lanes = [
      ["LANE-STM-SCR", "WH-STM", "WH-SCR", 2.4, 18],
      ["LANE-NSH-SCR", "WH-NSH", "WH-SCR", 3.1, 28],
    ] as const;

    for (const lane of lanes) {
      await tx.run(
        "INSERT INTO transfer_lanes (id, source_warehouse_id, dest_warehouse_id, cost_per_unit_usd, transit_hours) VALUES (?, ?, ?, ?, ?)",
        [...lane],
      );
    }

    const suppliers = [
      ["SUP-01", "SUP-01", "Hammermill Millworks", 0.86, null, null, null, null],
      ["SUP-02", "SUP-02", "Georgia-Pacific Direct", 0.95, 20, 8.5, 100, 600],
      ["SUP-03", "SUP-03", "Boise Cascade Paper", 0.91, 48, 6.0, 200, 800],
      ["SUP-04", "SUP-04", "Mohawk Fine Papers", 0.89, null, null, null, null],
      ["SUP-05", "SUP-05", "Domtar Bulk", 0.82, null, null, null, null],
    ] as const;

    for (const s of suppliers) {
      await tx.run(
        "INSERT INTO suppliers (id, code, name, reliability_score, expedite_lead_hours, expedite_surcharge_usd, expedite_moq, expedite_max_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [...s],
      );
    }

    const products = [
      ["SKU-A4-WHT", "SKU-A4-WHT", "Dunder Mifflin 8.5x11 Copy Paper 20lb Case", "box", 42.0],
      ["SKU-LTR-GLS", "SKU-LTR-GLS", "Glossy Brochure Stock Case", "box", 68.0],
      ["SKU-LGL-CRM", "SKU-LGL-CRM", "Legal Cream Bond Case", "box", 54.0],
    ] as const;

    for (const p of products) {
      await tx.run(
        "INSERT INTO products (id, sku, name, unit, unit_cost_usd) VALUES (?, ?, ?, ?, ?)",
        [...p],
      );
    }

    const inventoryRows = [
      ["INV-SCR-A4", "WH-SCR", "SKU-A4-WHT", 300, 200, 0, verifiedAt, "ERP_SYNC", 0],
      ["INV-STM-A4", "WH-STM", "SKU-A4-WHT", 550, 100, 0, verifiedAt, "ERP_SYNC", 0],
      ["INV-NSH-A4", "WH-NSH", "SKU-A4-WHT", 400, 150, 0, verifiedAt, "ERP_SYNC", 0],
      ["INV-SCR-GLS", "WH-SCR", "SKU-LTR-GLS", 120, 20, 0, verifiedAt, "ERP_SYNC", 0],
      ["INV-SCR-CRM", "WH-SCR", "SKU-LGL-CRM", 90, 10, 0, verifiedAt, "ERP_SYNC", 0],
    ] as const;

    for (const inv of inventoryRows) {
      await tx.run(
        "INSERT INTO inventory (id, warehouse_id, product_id, physical_quantity, reserved_quantity, safety_buffer_qty, last_verified_at, stock_source, is_stale) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [...inv],
      );
    }

    // 12 weeks of observed demand (week beginning Monday) for the canonical copy-paper SKU.
    // WH-SCR trends up, WH-STM is stable/growing, WH-NSH grows modestly.
    const demandHistory: Record<string, readonly number[]> = {
      "WH-SCR": [210, 240, 230, 260, 250, 280, 300, 290, 320, 310, 340, 360],
      "WH-STM": [180, 175, 190, 200, 195, 205, 210, 220, 215, 225, 230, 240],
      "WH-NSH": [120, 130, 125, 140, 135, 150, 145, 155, 150, 160, 165, 170],
    };
    const historyWeeks = [
      "2026-09-28",
      "2026-10-05",
      "2026-10-12",
      "2026-10-19",
      "2026-10-26",
      "2026-11-02",
      "2026-11-09",
      "2026-11-16",
      "2026-11-23",
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ];
    let demandHistorySeeded = 0;
    for (const [warehouseCode, quantities] of Object.entries(demandHistory)) {
      for (let i = 0; i < historyWeeks.length; i += 1) {
        await tx.run(
          "INSERT INTO demand_history (id, warehouse_id, product_id, week_start, quantity, source) VALUES (?, ?, ?, ?, ?, ?)",
          [
            `DH-${warehouseCode}-A4-${i + 1}`,
            warehouseCode,
            "SKU-A4-WHT",
            historyWeeks[i],
            quantities[i],
            "SEED_DEMO",
          ],
        );
        demandHistorySeeded += 1;
      }
    }

    await tx.run(
      "INSERT INTO purchase_orders (id, po_number, supplier_id, dest_warehouse_id, status, expected_delivery, revised_delivery) VALUES (?, ?, ?, ?, ?, ?, ?)",
      ["PO-2026-104", "PO-2026-104", "SUP-01", "WH-SCR", "IN_TRANSIT", "2026-12-20", null],
    );

    await tx.run(
      "INSERT INTO purchase_order_items (id, po_id, product_id, quantity) VALUES (?, ?, ?, ?)",
      ["POI-104-A4", "PO-2026-104", "SKU-A4-WHT", 1000],
    );

    await tx.run(
      "INSERT INTO shipments (id, shipment_code, po_id, carrier, status, last_event_at, expected_arrival, buffered_offline) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [
        "SHP-104",
        "SHP-104",
        "PO-2026-104",
        "Keystone Regional Freight",
        "DISPATCHED",
        "2026-12-17T08:00:00Z",
        "2026-12-20",
        0,
      ],
    );

    const customerOrders = [
      ["ORD-8801", "ORD-8801", "Lackawanna County Schools", "WH-SCR", "2026-12-22", "CRITICAL", 100, 1800.0, "ON_TRACK", 350],
      ["ORD-8802", "ORD-8802", "Prince Family Printing", "WH-SCR", "2026-12-23", "HIGH", 70, 950.0, "ON_TRACK", 300],
      ["ORD-8803", "ORD-8803", "Apex Legal Partners", "WH-SCR", "2026-12-24", "HIGH", 65, 800.0, "ON_TRACK", 250],
      ["ORD-8804", "ORD-8804", "Dunmore Municipal Office", "WH-SCR", "2026-12-27", "MEDIUM", 30, 350.0, "ON_TRACK", 200],
    ] as const;

    for (const o of customerOrders) {
      await tx.run(
        "INSERT INTO customer_orders (id, order_number, customer_name, warehouse_id, delivery_deadline, priority, priority_weight, penalty_usd, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [o[0], o[1], o[2], o[3], o[4], o[5], o[6], o[7], o[8]],
      );
      await tx.run(
        "INSERT INTO customer_order_items (id, order_id, product_id, quantity, allocated_qty) VALUES (?, ?, ?, ?, ?)",
        [`COI-${o[0]}`, o[0], "SKU-A4-WHT", o[9], 0],
      );
    }

    return {
      warehouses_seeded: warehouses.length,
      suppliers_seeded: suppliers.length,
      orders_seeded: customerOrders.length,
      demand_history_seeded: demandHistorySeeded,
    };
  });
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));

if (isMain) {
  const reset = process.argv.includes("--reset");
  const db = await createDb();
  try {
    const result = await seedDatabase(db, { reset });
    console.log(JSON.stringify({ status: reset ? "reset_and_seeded" : "seeded", ...result }));
  } finally {
    await db.close();
  }
}
