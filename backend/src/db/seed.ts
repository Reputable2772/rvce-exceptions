import { randomUUID } from "node:crypto";
import { analyzeImpact } from "../services/impactEngine.js";
import { solveRecoveryPlans } from "../services/solver.js";
import { createDb, type DbAdapter, type DbExecutor } from "./client.js";
import { ALL_TABLE_NAMES_DELETE_ORDER } from "./schema.js";

export interface SeedResult {
  warehouses_seeded: number;
  suppliers_seeded: number;
  purchase_orders_seeded: number;
  shipments_seeded: number;
  orders_seeded: number;
  demand_history_seeded: number;
  historical_recoveries_seeded: number;
}

export interface DemoScenariosSeedResult extends SeedResult {
  scenarios_seeded: number;
  active_plans_seeded: number;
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
        const po = await tx.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM purchase_orders");
        const shp = await tx.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM shipments");
        const ord = await tx.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM customer_orders");
        const hist = await tx.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM demand_history");
        const rec = await tx.get<{ cnt: number }>("SELECT COUNT(*) AS cnt FROM recovery_plans");
        return {
          warehouses_seeded: Number(existing?.cnt ?? 0),
          suppliers_seeded: Number(sup?.cnt ?? 0),
          purchase_orders_seeded: Number(po?.cnt ?? 0),
          shipments_seeded: Number(shp?.cnt ?? 0),
          orders_seeded: Number(ord?.cnt ?? 0),
          demand_history_seeded: Number(hist?.cnt ?? 0),
          historical_recoveries_seeded: Number(rec?.cnt ?? 0),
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
      ["LANE-STM-NSH", "WH-STM", "WH-NSH", 1.9, 12],
      ["LANE-NSH-STM", "WH-NSH", "WH-STM", 1.9, 12],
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

    // Canonical SKU-A4-WHT ATPs preserved exactly: WH-SCR=100, WH-STM=450, WH-NSH=250
    const inventoryRows = [
      ["INV-SCR-A4", "WH-SCR", "SKU-A4-WHT", 300, 200, 0, verifiedAt, "ERP_SYNC", 0],
      ["INV-STM-A4", "WH-STM", "SKU-A4-WHT", 550, 100, 0, verifiedAt, "ERP_SYNC", 0],
      ["INV-NSH-A4", "WH-NSH", "SKU-A4-WHT", 400, 150, 0, verifiedAt, "ERP_SYNC", 0],
      ["INV-SCR-GLS", "WH-SCR", "SKU-LTR-GLS", 120, 20, 20, verifiedAt, "ERP_SYNC", 0],
      ["INV-STM-GLS", "WH-STM", "SKU-LTR-GLS", 240, 40, 20, verifiedAt, "CYCLE_COUNT", 0],
      ["INV-NSH-GLS", "WH-NSH", "SKU-LTR-GLS", 45, 15, 15, verifiedAt, "ERP_SYNC", 0],
      ["INV-SCR-CRM", "WH-SCR", "SKU-LGL-CRM", 90, 10, 15, verifiedAt, "ERP_SYNC", 0],
      ["INV-STM-CRM", "WH-STM", "SKU-LGL-CRM", 55, 30, 15, verifiedAt, "ERP_SYNC", 0],
      ["INV-NSH-CRM", "WH-NSH", "SKU-LGL-CRM", 190, 25, 20, verifiedAt, "CYCLE_COUNT", 0],
    ] as const;

    for (const inv of inventoryRows) {
      await tx.run(
        "INSERT INTO inventory (id, warehouse_id, product_id, physical_quantity, reserved_quantity, safety_buffer_qty, last_verified_at, stock_source, is_stale) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [...inv],
      );
    }

    // 12 weeks of observed demand across all 3 SKUs and all 3 warehouses (108 observations)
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
    const demandSeries: Array<{ warehouse: string; sku: string; code: string; values: readonly number[] }> = [
      { warehouse: "WH-SCR", sku: "SKU-A4-WHT", code: "A4", values: [210, 240, 230, 260, 250, 280, 300, 290, 320, 310, 340, 360] },
      { warehouse: "WH-STM", sku: "SKU-A4-WHT", code: "A4", values: [180, 175, 190, 200, 195, 205, 210, 220, 215, 225, 230, 240] },
      { warehouse: "WH-NSH", sku: "SKU-A4-WHT", code: "A4", values: [120, 130, 125, 140, 135, 150, 145, 155, 150, 160, 165, 170] },
      { warehouse: "WH-SCR", sku: "SKU-LTR-GLS", code: "GLS", values: [35, 38, 40, 42, 40, 44, 46, 45, 48, 50, 52, 54] },
      { warehouse: "WH-STM", sku: "SKU-LTR-GLS", code: "GLS", values: [40, 42, 44, 45, 46, 48, 47, 50, 52, 51, 53, 55] },
      { warehouse: "WH-NSH", sku: "SKU-LTR-GLS", code: "GLS", values: [45, 48, 50, 52, 55, 58, 60, 62, 64, 66, 68, 72] },
      { warehouse: "WH-SCR", sku: "SKU-LGL-CRM", code: "CRM", values: [28, 30, 32, 31, 34, 35, 36, 38, 39, 40, 41, 42] },
      { warehouse: "WH-STM", sku: "SKU-LGL-CRM", code: "CRM", values: [42, 45, 44, 48, 50, 52, 54, 56, 58, 60, 62, 65] },
      { warehouse: "WH-NSH", sku: "SKU-LGL-CRM", code: "CRM", values: [30, 32, 31, 33, 35, 34, 36, 37, 38, 40, 41, 42] },
    ];

    let demandHistorySeeded = 0;
    for (const series of demandSeries) {
      for (let i = 0; i < historyWeeks.length; i += 1) {
        await tx.run(
          "INSERT INTO demand_history (id, warehouse_id, product_id, week_start, quantity, source) VALUES (?, ?, ?, ?, ?, ?)",
          [
            `DH-${series.warehouse}-${series.code}-${i + 1}`,
            series.warehouse,
            series.sku,
            historyWeeks[i],
            series.values[i],
            "SEED_DEMO",
          ],
        );
        demandHistorySeeded += 1;
      }
    }

    // Historical + Active Purchase Orders across all 5 suppliers (Oct-Dec 2026)
    const purchaseOrders = [
      ["PO-2026-091", "PO-2026-091", "SUP-01", "WH-SCR", "RECEIVED", "2026-10-12", "2026-10-15", "SKU-A4-WHT", 800],
      ["PO-2026-092", "PO-2026-092", "SUP-02", "WH-STM", "RECEIVED", "2026-10-18", null, "SKU-LTR-GLS", 300],
      ["PO-2026-093", "PO-2026-093", "SUP-04", "WH-NSH", "RECEIVED", "2026-10-25", null, "SKU-LGL-CRM", 240],
      ["PO-2026-094", "PO-2026-094", "SUP-03", "WH-STM", "RECEIVED", "2026-11-04", "2026-11-06", "SKU-A4-WHT", 600],
      ["PO-2026-095", "PO-2026-095", "SUP-05", "WH-NSH", "RECEIVED", "2026-11-12", "2026-11-16", "SKU-A4-WHT", 500],
      ["PO-2026-096", "PO-2026-096", "SUP-02", "WH-SCR", "RECEIVED", "2026-11-20", null, "SKU-LTR-GLS", 180],
      ["PO-2026-097", "PO-2026-097", "SUP-04", "WH-STM", "RECEIVED", "2026-11-28", null, "SKU-LGL-CRM", 160],
      ["PO-2026-098", "PO-2026-098", "SUP-01", "WH-SCR", "RECEIVED", "2026-12-03", "2026-12-07", "SKU-A4-WHT", 900],
      ["PO-2026-099", "PO-2026-099", "SUP-03", "WH-SCR", "RECEIVED", "2026-12-10", null, "SKU-LGL-CRM", 150],
      ["PO-2026-104", "PO-2026-104", "SUP-01", "WH-SCR", "IN_TRANSIT", "2026-12-20", null, "SKU-A4-WHT", 1000],
      ["PO-2026-105", "PO-2026-105", "SUP-02", "WH-STM", "IN_TRANSIT", "2026-12-21", null, "SKU-LTR-GLS", 200],
      ["PO-2026-106", "PO-2026-106", "SUP-05", "WH-NSH", "DELAYED", "2026-12-19", "2026-12-22", "SKU-A4-WHT", 300],
    ] as const;

    for (const po of purchaseOrders) {
      await tx.run(
        "INSERT INTO purchase_orders (id, po_number, supplier_id, dest_warehouse_id, status, expected_delivery, revised_delivery) VALUES (?, ?, ?, ?, ?, ?, ?)",
        [po[0], po[1], po[2], po[3], po[4], po[5], po[6]],
      );
      await tx.run(
        "INSERT INTO purchase_order_items (id, po_id, product_id, quantity) VALUES (?, ?, ?, ?)",
        [`POI-${po[0].slice(-3)}`, po[0], po[7], po[8]],
      );
    }

    // Shipments across ARRIVED, DISPATCHED, IN_TRANSIT, and DELAYED states
    const shipments = [
      ["SHP-098", "SHP-098", "PO-2026-098", "Keystone Regional Freight", "ARRIVED", "2026-12-07T14:20:00Z", "2026-12-03", 0],
      ["SHP-099", "SHP-099", "PO-2026-099", "Cascade Linehaul", "ARRIVED", "2026-12-10T09:45:00Z", "2026-12-10", 0],
      ["SHP-104", "SHP-104", "PO-2026-104", "Keystone Regional Freight", "DISPATCHED", "2026-12-17T08:00:00Z", "2026-12-20", 0],
      ["SHP-105", "SHP-105", "PO-2026-105", "Atlantic Express Carriers", "IN_TRANSIT", "2026-12-17T10:30:00Z", "2026-12-21", 0],
      ["SHP-106", "SHP-106", "PO-2026-106", "Northeast Bulk Line", "DELAYED", "2026-12-17T11:15:00Z", "2026-12-19", 1],
    ] as const;

    for (const s of shipments) {
      await tx.run(
        "INSERT INTO shipments (id, shipment_code, po_id, carrier, status, last_event_at, expected_arrival, buffered_offline) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [...s],
      );
    }

    const mqttSeedEvents = [
      ["mqt_seed_098_1", "mqtt-shp098-20261202-001", "dunder-mifflin/shipments/SHP-098/telemetry", "SHP-098", "PO-2026-098", "DELAY_ALERT", "SIMULATED", "2026-12-02T16:10:00Z", 4, 0, "PROCESSED", "Port drayage backlog in Erie (+4d)", "2026-12-02T16:10:02Z"],
      ["mqt_seed_098_2", "mqtt-shp098-20261207-002", "dunder-mifflin/shipments/SHP-098/telemetry", "SHP-098", "PO-2026-098", "ARRIVED", "SIMULATED", "2026-12-07T14:20:00Z", 0, 0, "PROCESSED", "Checked in at Scranton Hub dock B", "2026-12-07T14:20:01Z"],
      ["mqt_seed_099_1", "mqtt-shp099-20261210-001", "dunder-mifflin/shipments/SHP-099/telemetry", "SHP-099", "PO-2026-099", "ARRIVED", "SIMULATED", "2026-12-10T09:45:00Z", 0, 0, "PROCESSED", "Delivered on schedule to Scranton Hub", "2026-12-10T09:45:01Z"],
      ["mqt_seed_105_1", "mqtt-shp105-20261217-001", "dunder-mifflin/shipments/SHP-105/telemetry", "SHP-105", "PO-2026-105", "LOCATION_UPDATE", "SIMULATED", "2026-12-17T10:30:00Z", 0, 0, "PROCESSED", "Departed Atlanta sortation facility en route to Stamford", "2026-12-17T10:30:02Z"],
      ["mqt_seed_106_1", "mqtt-shp106-20261217-001", "dunder-mifflin/shipments/SHP-106/telemetry", "SHP-106", "PO-2026-106", "DELAY_ALERT", "SIMULATED", "2026-12-17T11:15:00Z", 3, 1, "PROCESSED", "I-95 winter weather detour - buffered offline replay", "2026-12-17T11:16:10Z"],
    ] as const;

    for (const ev of mqttSeedEvents) {
      await tx.run(
        `INSERT INTO mqtt_events (
          id, event_id, topic, shipment_code, po_number, event_type, event_source,
          event_timestamp, delay_days, buffered_offline, processing_status, reason, received_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...ev],
      );
    }

    // Customer orders:
    // - ORD-8801..8804 remain the exact open WH-SCR SKU-A4-WHT fixture (1,100 boxes)
    // - ORD-8701..8706 are historical PROTECTED fulfilled orders across WH-SCR, WH-STM, WH-NSH
    // - ORD-8805..8808 are active open orders at WH-STM and WH-NSH across SKUs
    const customerOrders = [
      ["ORD-8701", "ORD-8701", "Scranton Times-Tribune", "WH-SCR", "2026-10-16", "HIGH", 70, 900.0, "PROTECTED", "SKU-A4-WHT", 320, 320],
      ["ORD-8702", "ORD-8702", "Steamtown Civic Center", "WH-SCR", "2026-12-06", "CRITICAL", 100, 1500.0, "PROTECTED", "SKU-A4-WHT", 280, 280],
      ["ORD-8703", "ORD-8703", "Fairfield Legal Group", "WH-STM", "2026-11-08", "HIGH", 70, 850.0, "PROTECTED", "SKU-A4-WHT", 220, 220],
      ["ORD-8704", "ORD-8704", "Greenwich Capital Advisors", "WH-STM", "2026-11-26", "MEDIUM", 40, 420.0, "PROTECTED", "SKU-LTR-GLS", 90, 90],
      ["ORD-8705", "ORD-8705", "Merrimack Valley Print", "WH-NSH", "2026-11-15", "HIGH", 70, 780.0, "PROTECTED", "SKU-A4-WHT", 180, 180],
      ["ORD-8706", "ORD-8706", "Manchester Healthcare", "WH-NSH", "2026-12-02", "MEDIUM", 40, 390.0, "PROTECTED", "SKU-LGL-CRM", 110, 110],
      ["ORD-8801", "ORD-8801", "Lackawanna County Schools", "WH-SCR", "2026-12-22", "CRITICAL", 100, 1800.0, "ON_TRACK", "SKU-A4-WHT", 350, 0],
      ["ORD-8802", "ORD-8802", "Prince Family Printing", "WH-SCR", "2026-12-23", "HIGH", 70, 950.0, "ON_TRACK", "SKU-A4-WHT", 300, 0],
      ["ORD-8803", "ORD-8803", "Apex Legal Partners", "WH-SCR", "2026-12-24", "HIGH", 65, 800.0, "ON_TRACK", "SKU-A4-WHT", 250, 0],
      ["ORD-8804", "ORD-8804", "Dunmore Municipal Office", "WH-SCR", "2026-12-27", "MEDIUM", 30, 350.0, "ON_TRACK", "SKU-A4-WHT", 200, 0],
      ["ORD-8805", "ORD-8805", "Harbor Point Media", "WH-STM", "2026-12-23", "HIGH", 70, 750.0, "ON_TRACK", "SKU-LTR-GLS", 80, 40],
      ["ORD-8806", "ORD-8806", "Norwalk Estate Law", "WH-STM", "2026-12-24", "MEDIUM", 40, 460.0, "ON_TRACK", "SKU-LGL-CRM", 45, 30],
      ["ORD-8807", "ORD-8807", "Concord Regional Schools", "WH-NSH", "2026-12-22", "CRITICAL", 100, 1200.0, "DELAYED", "SKU-A4-WHT", 180, 100],
      ["ORD-8808", "ORD-8808", "Portsmouth Marine Supply", "WH-NSH", "2026-12-24", "HIGH", 70, 620.0, "ON_TRACK", "SKU-LTR-GLS", 35, 15],
    ] as const;

    for (const o of customerOrders) {
      await tx.run(
        "INSERT INTO customer_orders (id, order_number, customer_name, warehouse_id, delivery_deadline, priority, priority_weight, penalty_usd, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [o[0], o[1], o[2], o[3], o[4], o[5], o[6], o[7], o[8]],
      );
      await tx.run(
        "INSERT INTO customer_order_items (id, order_id, product_id, quantity, allocated_qty) VALUES (?, ?, ?, ?, ?)",
        [`COI-${o[0]}`, o[0], o[9], o[10], o[11]],
      );
    }

    // Historical RESOLVED disruption events + VERIFIED recovery plans, actions, approvals & audit logs
    const historicalDisruptions = [
      ["dis_hist_oct_01", "EMAIL", "LLM", "Historical Oct delay on PO-2026-091", "SUP-01", "PO-2026-091", "SKU-A4-WHT", 800, "2026-10-12", "2026-10-15", 3, "Appalachian rail maintenance", "Michael Scott", "2026-10-11T09:15:00Z", "RESOLVED", "2026-10-11T09:00:00Z"],
      ["dis_hist_nov_02", "EMAIL", "LLM", "Historical Nov delay on PO-2026-094", "SUP-03", "PO-2026-094", "SKU-A4-WHT", 600, "2026-11-04", "2026-11-06", 2, "Pulp mill line inspection", "Michael Scott", "2026-11-03T10:15:00Z", "RESOLVED", "2026-11-03T10:00:00Z"],
      ["dis_hist_nov_03", "PDF", "LLM", "Historical Nov delay on PO-2026-095", "SUP-05", "PO-2026-095", "SKU-A4-WHT", 500, "2026-11-12", "2026-11-16", 4, "Border customs hold", "Michael Scott", "2026-11-11T14:20:00Z", "RESOLVED", "2026-11-11T14:00:00Z"],
      ["dis_hist_dec_04", "MQTT", "MQTT", "Historical Dec delay on PO-2026-098", "SUP-01", "PO-2026-098", "SKU-A4-WHT", 900, "2026-12-03", "2026-12-07", 4, "Port drayage backlog in Erie", "Michael Scott", "2026-12-02T16:25:00Z", "RESOLVED", "2026-12-02T16:12:00Z"],
    ] as const;

    for (const d of historicalDisruptions) {
      await tx.run(
        `INSERT INTO disruption_events (
          id, source_type, extraction_mode, raw_payload, supplier_id, po_id, product_id,
          affected_qty, original_delivery, revised_delivery, delay_days, reason,
          field_confidences, validation_errors, confirmed_by, confirmed_at, parent_disruption_id, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          d[0], d[1], d[2], d[3], d[4], d[5], d[6], d[7], d[8], d[9], d[10], d[11],
          '{"supplier_id":0.98,"po_number":0.99,"sku":0.98,"affected_qty":0.97}',
          "[]", d[12], d[13], null, d[14], d[15],
        ],
      );
    }

    const historicalPlans = [
      ["pln_hist_01", "dis_hist_oct_01", "CUSTOMER_PROTECTION", 768.0, 18, 1, 0, '["ORD-8701"]', "[]", "VALIDATED", 0, "[]", "[]", "sha256:hist01", "{}", 0, "Transferred 320 boxes WH-STM -> WH-SCR to protect ORD-8701.", 1, "VERIFIED", "2026-10-11T09:20:00Z"],
      ["pln_hist_02", "dis_hist_nov_02", "CHEAPEST", 418.0, 12, 2, 0, '["ORD-8703","ORD-8704"]', "[]", "VALIDATED", 0, "[]", "[]", "sha256:hist02", "{}", 0, "Transferred 220 boxes WH-NSH -> WH-STM in 12h.", 1, "VERIFIED", "2026-11-03T10:25:00Z"],
      ["pln_hist_03", "dis_hist_nov_03", "CUSTOMER_PROTECTION", 1072.0, 20, 1, 0, '["ORD-8705"]', "[]", "VALIDATED", 0, "[]", "[]", "sha256:hist03", "{}", 0, "Combined 100 WH-STM transfer + 100 SUP-02 expedite to protect ORD-8705.", 1, "VERIFIED", "2026-11-11T14:35:00Z"],
      ["pln_hist_04", "dis_hist_dec_04", "CHEAPEST", 672.0, 18, 1, 0, '["ORD-8702"]', "[]", "VALIDATED", 0, "[]", "[]", "sha256:hist04", "{}", 0, "Transferred 280 boxes WH-STM -> WH-SCR to protect ORD-8702.", 1, "VERIFIED", "2026-12-02T16:30:00Z"],
    ] as const;

    for (const p of historicalPlans) {
      await tx.run(
        `INSERT INTO recovery_plans (
          id, disruption_id, objective, estimated_cost_usd, completion_hours,
          orders_protected_count, orders_at_risk_count, protected_order_numbers,
          at_risk_order_numbers, constraint_status, is_relaxed, relaxed_constraints,
          blocking_constraints, snapshot_hash, snapshot_payload, requires_manager_override,
          why_explanation, is_simulated, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...p],
      );
    }

    const historicalActions = [
      ["act_hist_01_1", "pln_hist_01", 0, "WAREHOUSE_TRANSFER", "SKU-A4-WHT", 320, "WH-STM", "WH-SCR", null, "ORD-8701", 768.0, 18, "EXECUTED", null],
      ["act_hist_02_1", "pln_hist_02", 0, "WAREHOUSE_TRANSFER", "SKU-A4-WHT", 220, "WH-NSH", "WH-STM", null, "ORD-8703", 418.0, 12, "EXECUTED", null],
      ["act_hist_03_1", "pln_hist_03", 0, "WAREHOUSE_TRANSFER", "SKU-A4-WHT", 100, "WH-STM", "WH-NSH", null, "ORD-8705", 190.0, 12, "EXECUTED", null],
      ["act_hist_03_2", "pln_hist_03", 1, "ALT_SUPPLIER_PO", "SKU-A4-WHT", 100, null, "WH-NSH", "SUP-02", "ORD-8705", 850.0, 20, "EXECUTED", null],
      ["act_hist_04_1", "pln_hist_04", 0, "WAREHOUSE_TRANSFER", "SKU-A4-WHT", 280, "WH-STM", "WH-SCR", null, "ORD-8702", 672.0, 18, "EXECUTED", null],
    ] as const;

    for (const a of historicalActions) {
      await tx.run(
        `INSERT INTO recovery_actions (
          id, plan_id, action_index, action_type, product_id, quantity,
          source_warehouse_id, dest_warehouse_id, alt_supplier_id,
          target_order_id, cost_usd, eta_hours, status, failure_reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [...a],
      );
    }

    const historicalApprovals = [
      ["apr_hist_01", "pln_hist_01", "seed-apr-hist-01", "Michael Scott", "APPROVE", 0, "DEMO_SIMULATED", "Historical Oct recovery", "2026-10-11T09:25:00Z"],
      ["apr_hist_02", "pln_hist_02", "seed-apr-hist-02", "Michael Scott", "APPROVE", 0, "DEMO_SIMULATED", "Historical Nov recovery", "2026-11-03T10:30:00Z"],
      ["apr_hist_03", "pln_hist_03", "seed-apr-hist-03", "Michael Scott", "APPROVE", 0, "DEMO_SIMULATED", "Historical Nov Nashua recovery", "2026-11-11T14:40:00Z"],
      ["apr_hist_04", "pln_hist_04", "seed-apr-hist-04", "Michael Scott", "APPROVE", 0, "DEMO_SIMULATED", "Historical Dec recovery", "2026-12-02T16:35:00Z"],
    ] as const;

    for (const ap of historicalApprovals) {
      await tx.run(
        "INSERT INTO approvals (id, plan_id, idempotency_key, approver_name, decision, override_applied, auth_mode, notes, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [...ap],
      );
    }

    const historicalAudits = [
      ["aud_hist_01", "Michael Scott", "recovery_plan", "pln_hist_01", "PLAN_VERIFIED", '{"status":"EXECUTING"}', '{"status":"VERIFIED","protected_orders":["ORD-8701"]}', "2026-10-12T03:20:00Z"],
      ["aud_hist_02", "Michael Scott", "recovery_plan", "pln_hist_02", "PLAN_VERIFIED", '{"status":"EXECUTING"}', '{"status":"VERIFIED","protected_orders":["ORD-8703","ORD-8704"]}', "2026-11-03T22:30:00Z"],
      ["aud_hist_03", "Michael Scott", "recovery_plan", "pln_hist_03", "PLAN_VERIFIED", '{"status":"EXECUTING"}', '{"status":"VERIFIED","protected_orders":["ORD-8705"]}', "2026-11-12T10:40:00Z"],
      ["aud_hist_04", "Michael Scott", "recovery_plan", "pln_hist_04", "PLAN_VERIFIED", '{"status":"EXECUTING"}', '{"status":"VERIFIED","protected_orders":["ORD-8702"]}', "2026-12-03T10:30:00Z"],
    ] as const;

    for (const au of historicalAudits) {
      await tx.run(
        "INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [...au],
      );
    }

    return {
      warehouses_seeded: warehouses.length,
      suppliers_seeded: suppliers.length,
      purchase_orders_seeded: purchaseOrders.length,
      shipments_seeded: shipments.length,
      orders_seeded: customerOrders.length,
      demand_history_seeded: demandHistorySeeded,
      historical_recoveries_seeded: historicalPlans.length,
    };
  });
}

export async function seedDemoScenarios(
  db: DbAdapter,
  options: { reset?: boolean; verifiedAt?: string } = {},
): Promise<DemoScenariosSeedResult> {
  const base = await seedDatabase(db, options);

  const existingActive = await db.get<{ cnt: number }>(
    "SELECT COUNT(*) AS cnt FROM disruption_events WHERE id LIKE 'dis_demo_%'",
  );
  if (Number(existingActive?.cnt ?? 0) > 0 && !options.reset) {
    const activePlans = await db.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM recovery_plans WHERE id LIKE 'pln_demo_%'",
    );
    return {
      ...base,
      scenarios_seeded: Number(existingActive?.cnt ?? 0),
      active_plans_seeded: Number(activePlans?.cnt ?? 0),
    };
  }

  // Scenario 1: Primary active Scranton 5-day rail delay on PO-2026-104 (ANALYZED, ready for planning)
  // Scenario 2: Ambiguous Midwest snowstorm email (NEEDS_CONFIRMATION human gate)
  // Scenario 3: Nashua 3-day weather delay on PO-2026-106 (PLANNED with real HiGHS MILP plans awaiting approval)
  // Scenario 4: Stamford 2-day delay on PO-2026-105 (ANALYZED/PLANNED with real HiGHS MILP plans)
  const impactNsh = await analyzeImpact(db, {
    poNumber: "PO-2026-106",
    sku: "SKU-A4-WHT",
    delayDays: 3,
    affectedQty: 300,
    originalDelivery: "2026-12-19",
  });
  const solvedNsh = await solveRecoveryPlans(impactNsh, { allowRelaxed: true });

  const impactStm = await analyzeImpact(db, {
    poNumber: "PO-2026-105",
    sku: "SKU-LTR-GLS",
    delayDays: 2,
    affectedQty: 200,
    originalDelivery: "2026-12-21",
  });
  const solvedStm = await solveRecoveryPlans(impactStm, { allowRelaxed: true });

  let activePlansSeeded = 0;

  await db.transaction(async (tx) => {
    // Update PO-2026-104 and SHP-104 to reflect the active 5-day rail delay
    await tx.run(
      "UPDATE purchase_orders SET status = 'DELAYED', revised_delivery = '2026-12-25' WHERE id = 'PO-2026-104'",
    );
    await tx.run(
      "UPDATE shipments SET status = 'DELAYED', last_event_at = '2026-12-18T06:40:00Z' WHERE id = 'SHP-104'",
    );
    await tx.run(
      `INSERT INTO mqtt_events (
        id, event_id, topic, shipment_code, po_number, event_type, event_source,
        event_timestamp, delay_days, buffered_offline, processing_status, reason, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "mqt_demo_104_1",
        "mqtt-shp104-20261218-001",
        "dunder-mifflin/shipments/SHP-104/telemetry",
        "SHP-104",
        "PO-2026-104",
        "DELAY_ALERT",
        "SIMULATED",
        "2026-12-18T06:40:00Z",
        5,
        0,
        "PROCESSED",
        "Rail freight congestion in Erie (+5d)",
        "2026-12-18T06:40:02Z",
      ],
    );

    // Mark Scranton orders ORD-8801..8803 as AT_RISK so Command Center reflects live exposure
    await tx.run(
      "UPDATE customer_orders SET status = 'AT_RISK' WHERE id IN ('ORD-8801', 'ORD-8802', 'ORD-8803')",
    );

    // Scenario 1: Scranton canonical 5d delay (newest created_at -> primary workspace incident)
    await tx.run(
      `INSERT INTO disruption_events (
        id, source_type, extraction_mode, raw_payload, supplier_id, po_id, product_id,
        affected_qty, original_delivery, revised_delivery, delay_days, reason,
        field_confidences, validation_errors, confirmed_by, confirmed_at, parent_disruption_id, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "dis_demo_scr_01",
        "EMAIL",
        "LLM",
        CANONICAL_5D_EMAIL,
        "SUP-01",
        "PO-2026-104",
        "SKU-A4-WHT",
        1000,
        "2026-12-20",
        "2026-12-25",
        5,
        "Rail freight congestion in Erie",
        '{"supplier_id":0.97,"po_number":0.99,"sku":0.98,"affected_qty":0.96,"delay_days":0.99}',
        "[]",
        "Michael Scott",
        "2026-12-18T06:46:00Z",
        null,
        "ANALYZED",
        "2026-12-18T06:45:00Z",
      ],
    );

    // Scenario 2: Ambiguous email requiring human confirmation
    await tx.run(
      `INSERT INTO disruption_events (
        id, source_type, extraction_mode, raw_payload, supplier_id, po_id, product_id,
        affected_qty, original_delivery, revised_delivery, delay_days, reason,
        field_confidences, validation_errors, confirmed_by, confirmed_at, parent_disruption_id, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "dis_demo_ambig_02",
        "EMAIL",
        "REGEX_FALLBACK",
        AMBIGUOUS_EMAIL_FIXTURE,
        null,
        null,
        "SKU-A4-WHT",
        null,
        null,
        null,
        3,
        "Midwest snowstorm truck slip (unconfirmed PO)",
        '{"supplier_id":0.35,"po_number":0.20,"sku":0.82,"delay_days":0.55}',
        '["Missing confirmed PO number","Unconfirmed supplier_id"]',
        null,
        null,
        null,
        "NEEDS_CONFIRMATION",
        "2026-12-18T06:30:00Z",
      ],
    );

    // Scenario 3: Nashua 3-day delay (PLANNED with real HiGHS MILP plans)
    const nshStatus = solvedNsh.feasible_count > 0 ? "PLANNED" : "ANALYZED";
    await tx.run(
      `INSERT INTO disruption_events (
        id, source_type, extraction_mode, raw_payload, supplier_id, po_id, product_id,
        affected_qty, original_delivery, revised_delivery, delay_days, reason,
        field_confidences, validation_errors, confirmed_by, confirmed_at, parent_disruption_id, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "dis_demo_nsh_03",
        "MQTT",
        "MQTT",
        "MQTT DELAY_ALERT on SHP-106 / PO-2026-106 (+3d I-95 winter weather detour)",
        "SUP-05",
        "PO-2026-106",
        "SKU-A4-WHT",
        300,
        "2026-12-19",
        "2026-12-22",
        3,
        "I-95 winter weather detour",
        '{"supplier_id":0.99,"po_number":0.99,"sku":0.99,"delay_days":0.99}',
        "[]",
        "Michael Scott",
        "2026-12-18T06:10:00Z",
        null,
        nshStatus,
        "2026-12-18T06:15:00Z",
      ],
    );

    for (const p of solvedNsh.plans) {
      const planId = `pln_demo_nsh_${p.objective.toLowerCase().slice(0, 4)}`;
      await tx.run(
        `INSERT INTO recovery_plans (
          id, disruption_id, objective, estimated_cost_usd, completion_hours,
          orders_protected_count, orders_at_risk_count, protected_order_numbers,
          at_risk_order_numbers, constraint_status, is_relaxed, relaxed_constraints,
          blocking_constraints, snapshot_hash, snapshot_payload, requires_manager_override,
          why_explanation, is_simulated, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          planId,
          "dis_demo_nsh_03",
          p.objective,
          p.estimated_cost_usd,
          p.completion_hours,
          p.orders_protected_count,
          p.orders_at_risk_count,
          JSON.stringify(p.protected_order_numbers),
          JSON.stringify(p.at_risk_order_numbers),
          p.constraint_status,
          p.is_relaxed ? 1 : 0,
          JSON.stringify(p.relaxed_constraints),
          JSON.stringify(solvedNsh.blocking_constraints),
          impactNsh.snapshot_hash,
          JSON.stringify(impactNsh.snapshot_payload),
          p.requires_manager_override ? 1 : 0,
          p.why_explanation,
          1,
          p.status,
          "2026-12-18T06:16:00Z",
        ],
      );
      activePlansSeeded += 1;

      for (let idx = 0; idx < p.actions.length; idx += 1) {
        const act = p.actions[idx];
        await tx.run(
          `INSERT INTO recovery_actions (
            id, plan_id, action_index, action_type, product_id, quantity,
            source_warehouse_id, dest_warehouse_id, alt_supplier_id,
            target_order_id, cost_usd, eta_hours, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `act_demo_${randomUUID().slice(0, 8)}`,
            planId,
            idx,
            act.action_type,
            impactNsh.product_id,
            act.quantity,
            act.action_type === "WAREHOUSE_TRANSFER" ? act.source : null,
            act.dest,
            act.action_type === "ALT_SUPPLIER_PO" ? act.source : null,
            null,
            act.cost_usd,
            act.eta_hours,
            "PLANNED",
          ],
        );
      }
    }

    // Scenario 4: Stamford 2-day delay on PO-2026-105
    const stmStatus = solvedStm.feasible_count > 0 ? "PLANNED" : "ANALYZED";
    await tx.run(
      `INSERT INTO disruption_events (
        id, source_type, extraction_mode, raw_payload, supplier_id, po_id, product_id,
        affected_qty, original_delivery, revised_delivery, delay_days, reason,
        field_confidences, validation_errors, confirmed_by, confirmed_at, parent_disruption_id, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        "dis_demo_stm_04",
        "EMAIL",
        "LLM",
        "From: dispatch@gp-direct.example\nSubject: Delay Notice PO-2026-105\nPO-2026-105 for 200 boxes SKU-LTR-GLS to WH-STM delayed 2 days due to Georgia sortation backlog.",
        "SUP-02",
        "PO-2026-105",
        "SKU-LTR-GLS",
        200,
        "2026-12-21",
        "2026-12-23",
        2,
        "Georgia sortation backlog",
        '{"supplier_id":0.95,"po_number":0.98,"sku":0.97,"delay_days":0.96}',
        "[]",
        "Dwight Schrute",
        "2026-12-18T05:55:00Z",
        null,
        stmStatus,
        "2026-12-18T06:00:00Z",
      ],
    );

    if (solvedStm.plans.length > 0) {
      const topPlan = solvedStm.plans[0];
      const stmPlanId = `pln_demo_stm_${topPlan.objective.toLowerCase().slice(0, 4)}`;
      await tx.run(
        `INSERT INTO recovery_plans (
          id, disruption_id, objective, estimated_cost_usd, completion_hours,
          orders_protected_count, orders_at_risk_count, protected_order_numbers,
          at_risk_order_numbers, constraint_status, is_relaxed, relaxed_constraints,
          blocking_constraints, snapshot_hash, snapshot_payload, requires_manager_override,
          why_explanation, is_simulated, status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          stmPlanId,
          "dis_demo_stm_04",
          topPlan.objective,
          topPlan.estimated_cost_usd,
          topPlan.completion_hours,
          topPlan.orders_protected_count,
          topPlan.orders_at_risk_count,
          JSON.stringify(topPlan.protected_order_numbers),
          JSON.stringify(topPlan.at_risk_order_numbers),
          topPlan.constraint_status,
          topPlan.is_relaxed ? 1 : 0,
          JSON.stringify(topPlan.relaxed_constraints),
          JSON.stringify(solvedStm.blocking_constraints),
          impactStm.snapshot_hash,
          JSON.stringify(impactStm.snapshot_payload),
          topPlan.requires_manager_override ? 1 : 0,
          topPlan.why_explanation,
          1,
          "APPROVED",
          "2026-12-18T06:02:00Z",
        ],
      );
      activePlansSeeded += 1;

      await tx.run(
        "INSERT INTO approvals (id, plan_id, idempotency_key, approver_name, decision, override_applied, auth_mode, notes, decided_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
        [
          "apr_demo_stm_01",
          stmPlanId,
          "seed-apr-demo-stm-01",
          "Dwight Schrute",
          "APPROVE",
          topPlan.requires_manager_override ? 1 : 0,
          "DEMO_SIMULATED",
          "Pre-approved Stamford recovery plan ready for execution",
          "2026-12-18T06:04:00Z",
        ],
      );

      for (let idx = 0; idx < topPlan.actions.length; idx += 1) {
        const act = topPlan.actions[idx];
        await tx.run(
          `INSERT INTO recovery_actions (
            id, plan_id, action_index, action_type, product_id, quantity,
            source_warehouse_id, dest_warehouse_id, alt_supplier_id,
            target_order_id, cost_usd, eta_hours, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            `act_demo_${randomUUID().slice(0, 8)}`,
            stmPlanId,
            idx,
            act.action_type,
            impactStm.product_id,
            act.quantity,
            act.action_type === "WAREHOUSE_TRANSFER" ? act.source : null,
            act.dest,
            act.action_type === "ALT_SUPPLIER_PO" ? act.source : null,
            null,
            act.cost_usd,
            act.eta_hours,
            "PLANNED",
          ],
        );
      }
    }

    await tx.run(
      "INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [
        "aud_demo_01",
        "System",
        "disruption_event",
        "dis_demo_scr_01",
        "DISRUPTION_ANALYZED",
        null,
        '{"status":"ANALYZED","po_number":"PO-2026-104","delay_days":5}',
        "2026-12-18T06:45:00Z",
      ],
    );
    await tx.run(
      "INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [
        "aud_demo_02",
        "Michael Scott",
        "disruption_event",
        "dis_demo_nsh_03",
        "PLANS_GENERATED",
        '{"status":"ANALYZED"}',
        JSON.stringify({ status: nshStatus, feasible_plans: solvedNsh.feasible_count }),
        "2026-12-18T06:16:00Z",
      ],
    );
  });

  return {
    ...base,
    scenarios_seeded: 4,
    active_plans_seeded: activePlansSeeded,
  };
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));

if (isMain) {
  const args = new Set(process.argv.slice(2));
  const reset = !args.has("--no-reset");
  const baseOnly = args.has("--base-only");
  const db = await createDb();
  try {
    const result = baseOnly
      ? await seedDatabase(db, { reset })
      : await seedDemoScenarios(db, { reset });
    console.log(
      JSON.stringify(
        {
          status: baseOnly ? "seeded_base_only" : "seeded_with_demo_scenarios",
          reset,
          ...result,
        },
        null,
        2,
      ),
    );
  } finally {
    await db.close();
  }
}
