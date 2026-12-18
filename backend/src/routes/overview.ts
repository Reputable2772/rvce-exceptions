import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  computeAvailableToPromise,
  computeInventoryStale,
  type DbAdapter,
} from "../db/client.js";
import { seedDemoScenarios } from "../db/seed.js";
import {
  AuditLogsResponseSchema,
  DemoResetResponseSchema,
  OverviewResponseSchema,
} from "../schemas/overview.js";
import { mapDisruptionRow } from "./disruptions.js";
import { analyzeImpact } from "../services/impactEngine.js";
import { solveRecoveryPlans } from "../services/solver.js";

interface GeoPoint {
  city: string;
  lat: number;
  lng: number;
}

const CITY_GEO: Record<string, GeoPoint> = {
  "Scranton, PA": { city: "Scranton, PA", lat: 41.409, lng: -75.6624 },
  "Stamford, CT": { city: "Stamford, CT", lat: 41.0534, lng: -73.5387 },
  "Nashua, NH": { city: "Nashua, NH", lat: 42.7654, lng: -71.4676 },
  "Erie, PA": { city: "Erie, PA", lat: 42.1292, lng: -80.0851 },
  "Atlanta, GA": { city: "Atlanta, GA", lat: 33.749, lng: -84.388 },
  "Boise, ID": { city: "Boise, ID", lat: 43.615, lng: -116.2023 },
  "Cohoes, NY": { city: "Cohoes, NY", lat: 42.7742, lng: -73.7001 },
  "Fort Mill, SC": { city: "Fort Mill, SC", lat: 35.0074, lng: -80.9451 },
  "Allentown, PA": { city: "Allentown, PA", lat: 40.6084, lng: -75.4902 },
  "Philadelphia, PA": { city: "Philadelphia, PA", lat: 39.9526, lng: -75.1652 },
  "Pittsburgh, PA": { city: "Pittsburgh, PA", lat: 40.4406, lng: -79.9959 },
  "Newark, NJ": { city: "Newark, NJ", lat: 40.7357, lng: -74.1724 },
  "New York, NY": { city: "New York, NY", lat: 40.7128, lng: -74.006 },
  "Boston, MA": { city: "Boston, MA", lat: 42.3601, lng: -71.0589 },
  "Buffalo, NY": { city: "Buffalo, NY", lat: 42.8864, lng: -78.8784 },
  "Syracuse, NY": { city: "Syracuse, NY", lat: 43.0481, lng: -76.1474 },
  "Chicago, IL": { city: "Chicago, IL", lat: 41.8781, lng: -87.6298 },
  "Baltimore, MD": { city: "Baltimore, MD", lat: 39.2904, lng: -76.6122 },
  "Wilkes-Barre, PA": { city: "Wilkes-Barre, PA", lat: 41.2459, lng: -75.8813 },
  "Dunmore, PA": { city: "Dunmore, PA", lat: 41.4198, lng: -75.6324 },
};

const SEED_ENTITY_GEO: Record<string, GeoPoint> = {
  "WH-SCR": { city: "Scranton, PA", lat: 41.409, lng: -75.6624 },
  "WH-STM": { city: "Stamford, CT", lat: 41.0534, lng: -73.5387 },
  "WH-NSH": { city: "Nashua, NH", lat: 42.7654, lng: -71.4676 },
  "SUP-01": { city: "Erie, PA", lat: 42.1292, lng: -80.0851 },
  "SUP-02": { city: "Atlanta, GA", lat: 33.749, lng: -84.388 },
  "SUP-03": { city: "Boise, ID", lat: 43.615, lng: -116.2023 },
  "SUP-04": { city: "Cohoes, NY", lat: 42.7742, lng: -73.7001 },
  "SUP-05": { city: "Fort Mill, SC", lat: 35.0074, lng: -80.9451 },
  "ORD-8701": { city: "Scranton, PA", lat: 41.4089, lng: -75.6624 },
  "ORD-8702": { city: "Scranton, PA", lat: 41.412, lng: -75.658 },
  "ORD-8703": { city: "Fairfield, CT", lat: 41.1408, lng: -73.2613 },
  "ORD-8704": { city: "Greenwich, CT", lat: 41.0262, lng: -73.6282 },
  "ORD-8705": { city: "Merrimack, NH", lat: 42.8651, lng: -71.4934 },
  "ORD-8706": { city: "Manchester, NH", lat: 42.9956, lng: -71.4548 },
  "ORD-8801": { city: "Scranton, PA", lat: 41.418, lng: -75.642 },
  "ORD-8802": { city: "Dunmore, PA", lat: 41.4198, lng: -75.6324 },
  "ORD-8803": { city: "Clarks Summit, PA", lat: 41.4884, lng: -75.7085 },
  "ORD-8804": { city: "Dunmore, PA", lat: 41.411, lng: -75.619 },
  "ORD-8805": { city: "Stamford, CT", lat: 41.045, lng: -73.541 },
  "ORD-8806": { city: "Norwalk, CT", lat: 41.1177, lng: -73.4082 },
  "ORD-8807": { city: "Concord, NH", lat: 43.2081, lng: -71.5376 },
  "ORD-8808": { city: "Portsmouth, NH", lat: 43.0718, lng: -70.7626 },
};

export function resolveGeoLocation(code: string, fallbackCity?: string | null): Partial<GeoPoint> {
  if (fallbackCity) {
    const trimmed = fallbackCity.trim();
    if (CITY_GEO[trimmed]) {
      return CITY_GEO[trimmed];
    }
    const lower = trimmed.toLowerCase();
    const matched = Object.values(CITY_GEO).find(
      (g) => g.city.toLowerCase() === lower || g.city.toLowerCase().startsWith(lower.split(",")[0]),
    );
    if (matched) {
      return { city: trimmed, lat: matched.lat, lng: matched.lng };
    }
  }
  const match = SEED_ENTITY_GEO[code];
  if (match) {
    return match;
  }
  return fallbackCity ? { city: fallbackCity } : {};
}

export function registerOverviewRoutes(app: FastifyInstance, db: DbAdapter): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/v1/overview",
    {
      schema: {
        tags: ["overview"],
        response: { 200: OverviewResponseSchema },
      },
    },
    async () => {
      const invRows = await db.all<{
        warehouse_code: string;
        warehouse_name: string;
        warehouse_location: string;
        sku: string;
        physical_quantity: number;
        reserved_quantity: number;
        safety_buffer_qty: number;
        last_verified_at: string;
        stock_source: string;
        is_stale: number;
      }>(
        `SELECT w.code AS warehouse_code, w.name AS warehouse_name, w.location AS warehouse_location, p.sku,
                i.physical_quantity, i.reserved_quantity, i.safety_buffer_qty,
                i.last_verified_at, i.stock_source, i.is_stale
         FROM inventory i
         JOIN warehouses w ON w.id = i.warehouse_id
         JOIN products p ON p.id = i.product_id
         ORDER BY w.code ASC, p.sku ASC`,
      );

      const supRows = await db.all<{
        id: string;
        code: string;
        name: string;
        location: string | null;
        reliability_score: number;
        expedite_lead_hours: number | null;
        expedite_surcharge_usd: number | null;
        expedite_moq: number | null;
        expedite_max_qty: number | null;
      }>("SELECT * FROM suppliers ORDER BY code ASC");

      const disRows = await db.all<Record<string, unknown>>(
        `SELECT d.*,
                s.code AS joined_supplier_code,
                s.name AS joined_supplier_name,
                po.po_number AS joined_po_number,
                p.sku AS joined_sku,
                w.code AS joined_warehouse_code
         FROM disruption_events d
         LEFT JOIN suppliers s ON s.id = d.supplier_id
         LEFT JOIN purchase_orders po ON po.id = d.po_id
         LEFT JOIN products p ON p.id = d.product_id
         LEFT JOIN warehouses w ON w.id = po.dest_warehouse_id
         ORDER BY d.created_at DESC LIMIT 25`,
      );

      const orderRows = await db.all<{
        id: string;
        order_number: string;
        customer_name: string;
        delivery_location: string | null;
        warehouse_code: string;
        sku: string;
        quantity: number;
        allocated_qty: number;
        delivery_deadline: string;
        priority: string;
        penalty_usd: number;
        status: string;
      }>(
        `SELECT co.id, co.order_number, co.customer_name, co.delivery_location, w.code AS warehouse_code, p.sku,
                coi.quantity, coi.allocated_qty, co.delivery_deadline, co.priority, co.penalty_usd, co.status
         FROM customer_orders co
         JOIN warehouses w ON w.id = co.warehouse_id
         JOIN customer_order_items coi ON coi.order_id = co.id
         JOIN products p ON p.id = coi.product_id
         ORDER BY co.order_number ASC`,
      );

      let baselineComparison: {
        manual_naive_expedite_cost_usd: number;
        manual_orders_protected_count: number;
        manual_completion_hours: number;
        manual_additional_actions_count: number;
        recommended_plan_cost_usd: number;
        recommended_orders_protected_count: number;
        recommended_completion_hours: number;
        recommended_additional_actions_count: number;
        estimated_savings_usd: number;
        sla_penalties_avoided_usd: number;
      } | null = null;

      try {
        const activeDis = disRows.find(
          (d) =>
            (d.status === "ANALYZED" || d.status === "PLANNED") &&
            d.joined_po_number &&
            d.joined_sku,
        );

        if (activeDis && activeDis.joined_po_number && activeDis.joined_sku) {
          const impact = await analyzeImpact(db, {
            poNumber: String(activeDis.joined_po_number),
            sku: String(activeDis.joined_sku),
            delayDays: Number(activeDis.delay_days ?? 5),
          });
          if (impact.impact_summary.net_shortfall_boxes > 0) {
            const solved = await solveRecoveryPlans(impact);
            baselineComparison = solved.baseline_comparison;
          }
        }
      } catch {
        baselineComparison = null;
      }

      return {
        warehouses: invRows.map((row) => {
          const geo = resolveGeoLocation(row.warehouse_code, row.warehouse_location);
          return {
            warehouse_code: row.warehouse_code,
            warehouse_name: row.warehouse_name,
            sku: row.sku,
            physical: row.physical_quantity,
            reserved: row.reserved_quantity,
            safety_buffer_qty: row.safety_buffer_qty,
            available_to_promise: computeAvailableToPromise(row),
            last_verified_at: row.last_verified_at,
            stock_source: row.stock_source,
            is_stale: computeInventoryStale(row),
            city: geo.city ?? null,
            lat: geo.lat ?? null,
            lng: geo.lng ?? null,
          };
        }),
        suppliers: supRows.map((s) => {
          const geo = resolveGeoLocation(s.code, s.location);
          return {
            ...s,
            location: s.location ?? geo.city ?? null,
            city: geo.city ?? null,
            lat: geo.lat ?? null,
            lng: geo.lng ?? null,
          };
        }),
        active_disruptions: disRows.map((row) =>
          mapDisruptionRow(
            {
              ...row,
              supplier_id: row.joined_supplier_code ?? row.supplier_id,
              po_id: row.joined_po_number ?? row.po_id,
              product_id: row.joined_sku ?? row.product_id,
            },
            row.joined_supplier_name ? String(row.joined_supplier_name) : null,
            row.joined_warehouse_code ? String(row.joined_warehouse_code) : null,
          ),
        ),
        customer_orders: orderRows.map((o) => {
          const geo = resolveGeoLocation(o.order_number, o.delivery_location);
          return {
            id: o.id,
            order_number: o.order_number,
            customer_name: o.customer_name,
            delivery_location: o.delivery_location ?? geo.city ?? null,
            warehouse_code: o.warehouse_code,
            sku: o.sku,
            quantity: o.quantity,
            allocated_qty: o.allocated_qty,
            delivery_deadline: o.delivery_deadline,
            priority: o.priority,
            penalty_usd: Number(o.penalty_usd ?? 0),
            status: o.status,
            city: geo.city ?? null,
            lat: geo.lat ?? null,
            lng: geo.lng ?? null,
          };
        }),
        baseline_comparison: baselineComparison,
      };
    },
  );

  r.get(
    "/api/v1/audit-logs",
    {
      schema: {
        tags: ["overview"],
        response: { 200: AuditLogsResponseSchema },
      },
    },
    async () => {
      const rows = await db.all<Record<string, unknown>>(
        "SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100",
      );
      return {
        audit_logs: rows.map((row) => ({
          id: String(row.id),
          actor: String(row.actor),
          entity_type: String(row.entity_type),
          entity_id: String(row.entity_id),
          action: String(row.action),
          previous_state: row.previous_state
            ? (JSON.parse(String(row.previous_state)) as Record<string, unknown>)
            : null,
          new_state: JSON.parse(String(row.new_state)) as Record<string, unknown>,
          created_at: String(row.created_at),
        })),
        total: rows.length,
      };
    },
  );

  r.post(
    "/api/v1/demo/reset",
    {
      schema: {
        tags: ["system"],
        response: { 200: DemoResetResponseSchema },
      },
    },
    async () => {
      const seeded = await seedDemoScenarios(db, { reset: true });
      return {
        status: "reset" as const,
        ...seeded,
      };
    },
  );
}
