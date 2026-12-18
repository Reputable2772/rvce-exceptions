import { z } from "zod";
import { DisruptionRecordSchema, NetworkInventoryItemSchema } from "./disruptions.js";
import { BaselineComparisonSchema } from "./plans.js";

export const SupplierOverviewSchema = z.object({
  id: z.string(),
  code: z.string(),
  name: z.string(),
  location: z.string().nullable().optional(),
  reliability_score: z.number(),
  expedite_lead_hours: z.number().int().nullable(),
  expedite_surcharge_usd: z.number().nullable(),
  expedite_moq: z.number().int().nullable(),
  expedite_max_qty: z.number().int().nullable(),
  city: z.string().nullable().optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});

export const CustomerOrderOverviewSchema = z.object({
  id: z.string(),
  order_number: z.string(),
  customer_name: z.string(),
  delivery_location: z.string().nullable().optional(),
  warehouse_code: z.string(),
  sku: z.string(),
  quantity: z.number().int(),
  allocated_qty: z.number().int(),
  delivery_deadline: z.string(),
  priority: z.string(),
  penalty_usd: z.number().optional(),
  status: z.string(),
  city: z.string().nullable().optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});

export const OverviewWarehouseItemSchema = NetworkInventoryItemSchema.extend({
  city: z.string().nullable().optional(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});

export const OverviewResponseSchema = z.object({
  warehouses: z.array(OverviewWarehouseItemSchema),
  suppliers: z.array(SupplierOverviewSchema),
  active_disruptions: z.array(DisruptionRecordSchema),
  customer_orders: z.array(CustomerOrderOverviewSchema),
  baseline_comparison: BaselineComparisonSchema.nullable().optional(),
});

export const AuditLogItemSchema = z.object({
  id: z.string(),
  actor: z.string(),
  entity_type: z.string(),
  entity_id: z.string(),
  action: z.string(),
  previous_state: z.record(z.unknown()).nullable(),
  new_state: z.record(z.unknown()),
  created_at: z.string(),
});

export const AuditLogsResponseSchema = z.object({
  audit_logs: z.array(AuditLogItemSchema),
  total: z.number().int(),
});

export const DemoResetResponseSchema = z.object({
  status: z.literal("reset"),
  warehouses_seeded: z.number().int(),
  suppliers_seeded: z.number().int(),
  purchase_orders_seeded: z.number().int(),
  shipments_seeded: z.number().int(),
  orders_seeded: z.number().int(),
  demand_history_seeded: z.number().int(),
  historical_recoveries_seeded: z.number().int(),
});
