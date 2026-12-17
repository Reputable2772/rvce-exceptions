import { z } from "zod";

export const DisruptionSourceTypeSchema = z.enum(["EMAIL", "PDF", "MQTT", "MANUAL"]);
export const DisruptionStatusSchema = z.enum([
  "INGESTED",
  "NEEDS_CONFIRMATION",
  "ANALYZED",
  "PLANNED",
  "RESOLVED",
]);
export const OrderPrioritySchema = z.enum(["CRITICAL", "HIGH", "MEDIUM", "LOW"]);
export const OrderRiskStatusSchema = z.enum(["AT_RISK", "SAFE", "PROTECTED", "PARTIAL", "DELAYED"]);

export const IngestDisruptionRequestSchema = z.object({
  source_type: DisruptionSourceTypeSchema.default("EMAIL"),
  raw_text: z.string().nullable().optional(),
  preset_key: z.string().nullable().optional(),
});

export type IngestDisruptionRequest = z.infer<typeof IngestDisruptionRequestSchema>;

export const ConfirmDisruptionRequestSchema = z.object({
  supplier_id: z.string().min(1),
  po_number: z.string().min(1),
  sku: z.string().min(1),
  affected_qty: z.number().int().positive(),
  original_delivery: z.string().min(1),
  revised_delivery: z.string().min(1),
  confirmed_by: z.string().min(1).default("Michael Scott"),
});

export type ConfirmDisruptionRequest = z.infer<typeof ConfirmDisruptionRequestSchema>;

export const DisruptionRecordSchema = z.object({
  id: z.string(),
  source_type: DisruptionSourceTypeSchema,
  extraction_mode: z.enum(["LLM", "REGEX_FALLBACK", "HUMAN_CONFIRMED", "MQTT"]),
  raw_payload: z.string(),
  supplier_id: z.string().nullable(),
  supplier_name: z.string().nullable(),
  po_number: z.string().nullable(),
  sku: z.string().nullable(),
  warehouse_code: z.string().nullable(),
  affected_qty: z.number().int().nullable(),
  original_delivery: z.string().nullable(),
  revised_delivery: z.string().nullable(),
  delay_days: z.number().int().nullable(),
  reason: z.string().nullable(),
  requires_confirmation: z.boolean(),
  field_confidences: z.record(z.number()),
  validation_errors: z.array(z.string()),
  confirmed_by: z.string().nullable().optional(),
  confirmed_at: z.string().nullable().optional(),
  parent_disruption_id: z.string().nullable().optional(),
  status: DisruptionStatusSchema,
});

export type DisruptionRecord = z.infer<typeof DisruptionRecordSchema>;

export const ImpactSummarySchema = z.object({
  warehouse_code: z.string(),
  physical_stock: z.number().int(),
  reserved_stock: z.number().int(),
  safety_buffer_qty: z.number().int(),
  available_to_promise: z.number().int(),
  last_verified_at: z.string(),
  stock_source: z.string(),
  is_stale: z.boolean(),
  total_demand_before_revised_eta: z.number().int(),
  net_shortfall_boxes: z.number().int(),
  affected_orders_count: z.number().int(),
  safe_orders_count: z.number().int(),
});

export type ImpactSummary = z.infer<typeof ImpactSummarySchema>;

export const AffectedOrderSchema = z.object({
  order_number: z.string(),
  customer_name: z.string(),
  sku: z.string(),
  quantity: z.number().int(),
  delivery_deadline: z.string(),
  priority: OrderPrioritySchema,
  risk_status: OrderRiskStatusSchema,
  shortfall_boxes: z.number().int(),
});

export type AffectedOrder = z.infer<typeof AffectedOrderSchema>;

export const BlastRadiusNodeSchema = z.object({
  id: z.string(),
  type: z.enum(["SUPPLIER", "PURCHASE_ORDER", "PRODUCT", "WAREHOUSE", "CUSTOMER_ORDER"]),
  label: z.string(),
  status: z.string(),
});

export const BlastRadiusEdgeSchema = z.object({
  source: z.string(),
  target: z.string(),
  label: z.string(),
});

export const BlastRadiusGraphSchema = z.object({
  nodes: z.array(BlastRadiusNodeSchema),
  edges: z.array(BlastRadiusEdgeSchema),
});

export type BlastRadiusGraph = z.infer<typeof BlastRadiusGraphSchema>;

export const NetworkInventoryItemSchema = z.object({
  warehouse_code: z.string(),
  warehouse_name: z.string().optional(),
  sku: z.string(),
  physical: z.number().int(),
  reserved: z.number().int(),
  safety_buffer_qty: z.number().int(),
  available_to_promise: z.number().int(),
  last_verified_at: z.string(),
  stock_source: z.string(),
  is_stale: z.boolean(),
});

export type NetworkInventoryItem = z.infer<typeof NetworkInventoryItemSchema>;

export const IngestDisruptionResponseSchema = z.object({
  disruption: DisruptionRecordSchema,
  impact_summary: ImpactSummarySchema.nullable(),
  affected_orders: z.array(AffectedOrderSchema),
  blast_radius: BlastRadiusGraphSchema.nullable(),
});

export type IngestDisruptionResponse = z.infer<typeof IngestDisruptionResponseSchema>;

export const BlastRadiusResponseSchema = z.object({
  impact_summary: ImpactSummarySchema,
  affected_orders: z.array(AffectedOrderSchema),
  blast_radius: BlastRadiusGraphSchema,
  network_inventory: z.array(NetworkInventoryItemSchema),
});

export type BlastRadiusResponse = z.infer<typeof BlastRadiusResponseSchema>;
