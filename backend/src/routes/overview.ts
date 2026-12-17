import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import {
  computeAvailableToPromise,
  computeInventoryStale,
  type DbAdapter,
} from "../db/client.js";
import { seedDatabase } from "../db/seed.js";
import { ApiError } from "../schemas/common.js";
import {
  AuditLogsResponseSchema,
  DemoResetResponseSchema,
  OverviewResponseSchema,
} from "../schemas/overview.js";
import { isDemoMode } from "./authGuard.js";

interface GeoPoint {
  city: string;
  lat: number;
  lng: number;
}

const CITY_GEO: Record<string, GeoPoint> = {
  "Scranton, PA": { city: "Scranton, PA", lat: 41.409, lng: -75.6624 },
  "Stamford, CT": { city: "Stamford, CT", lat: 41.0534, lng: -73.5387 },
  "Nashua, NH": { city: "Nashua, NH", lat: 42.7654, lng: -71.4676 },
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
  "ORD-8801": { city: "Scranton, PA", lat: 41.418, lng: -75.642 },
  "ORD-8802": { city: "Dunmore, PA", lat: 41.4198, lng: -75.6324 },
  "ORD-8803": { city: "Clarks Summit, PA", lat: 41.4884, lng: -75.7085 },
  "ORD-8804": { city: "Dunmore, PA", lat: 41.411, lng: -75.619 },
};

function resolveGeoLocation(code: string, fallbackCity?: string | null): Partial<GeoPoint> {
  if (fallbackCity && CITY_GEO[fallbackCity]) {
    return CITY_GEO[fallbackCity];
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
        reliability_score: number;
        expedite_lead_hours: number | null;
        expedite_surcharge_usd: number | null;
        expedite_moq: number | null;
        expedite_max_qty: number | null;
      }>("SELECT * FROM suppliers ORDER BY code ASC");

      const disRows = await db.all<Record<string, unknown>>(
        "SELECT * FROM disruption_events ORDER BY created_at DESC LIMIT 25",
      );

      const orderRows = await db.all<{
        id: string;
        order_number: string;
        customer_name: string;
        warehouse_id: string;
        sku: string;
        quantity: number;
        allocated_qty: number;
        delivery_deadline: string;
        priority: string;
        status: string;
      }>(
        `SELECT co.id, co.order_number, co.customer_name, co.warehouse_id, p.sku,
                coi.quantity, coi.allocated_qty, co.delivery_deadline, co.priority, co.status
         FROM customer_orders co
         JOIN customer_order_items coi ON coi.order_id = co.id
         JOIN products p ON p.id = coi.product_id
         ORDER BY co.order_number ASC`,
      );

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
          const geo = resolveGeoLocation(s.code);
          return {
            ...s,
            city: geo.city ?? null,
            lat: geo.lat ?? null,
            lng: geo.lng ?? null,
          };
        }),
        active_disruptions: disRows.map((row) => ({
          id: String(row.id),
          source_type: String(row.source_type) as "EMAIL" | "PDF" | "MQTT" | "MANUAL",
          extraction_mode: String(row.extraction_mode) as
            | "LLM"
            | "REGEX_FALLBACK"
            | "HUMAN_CONFIRMED"
            | "MQTT",
          raw_payload: String(row.raw_payload),
          supplier_id: row.supplier_id ? String(row.supplier_id) : null,
          supplier_name: null,
          po_number: row.po_id ? String(row.po_id) : null,
          sku: row.product_id ? String(row.product_id) : null,
          warehouse_code: null,
          affected_qty: row.affected_qty !== null ? Number(row.affected_qty) : null,
          original_delivery: row.original_delivery ? String(row.original_delivery) : null,
          revised_delivery: row.revised_delivery ? String(row.revised_delivery) : null,
          delay_days: row.delay_days !== null ? Number(row.delay_days) : null,
          reason: row.reason ? String(row.reason) : null,
          requires_confirmation: String(row.status) === "NEEDS_CONFIRMATION",
          field_confidences: JSON.parse(String(row.field_confidences ?? "{}")) as Record<
            string,
            number
          >,
          validation_errors: JSON.parse(String(row.validation_errors ?? "[]")) as string[],
          confirmed_by: row.confirmed_by ? String(row.confirmed_by) : null,
          confirmed_at: row.confirmed_at ? String(row.confirmed_at) : null,
          parent_disruption_id: row.parent_disruption_id
            ? String(row.parent_disruption_id)
            : null,
          status: String(row.status) as
            | "INGESTED"
            | "NEEDS_CONFIRMATION"
            | "ANALYZED"
            | "PLANNED"
            | "RESOLVED",
        })),
        customer_orders: orderRows.map((o) => {
          const geo = resolveGeoLocation(o.order_number);
          return {
            id: o.id,
            order_number: o.order_number,
            customer_name: o.customer_name,
            warehouse_code: o.warehouse_id,
            sku: o.sku,
            quantity: o.quantity,
            allocated_qty: o.allocated_qty,
            delivery_deadline: o.delivery_deadline,
            priority: o.priority,
            status: o.status,
            city: geo.city ?? null,
            lat: geo.lat ?? null,
            lng: geo.lng ?? null,
          };
        }),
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
      if (!isDemoMode()) {
        throw new ApiError(
          403,
          "UNAUTHORIZED_NON_DEMO",
          "Demo reset is disabled when DEMO_MODE=false.",
        );
      }
      const seeded = await seedDatabase(db, { reset: true });
      return {
        status: "reset" as const,
        ...seeded,
      };
    },
  );
}
