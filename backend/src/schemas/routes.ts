import { z } from "zod";

export const RouteOptimizationModeSchema = z.enum(["balanced", "fastest", "cheapest"]);
export type RouteOptimizationMode = z.infer<typeof RouteOptimizationModeSchema>;

export const OptimizeRouteQuerySchema = z.object({
  warehouse_code: z.string().min(1).default("WH-SCR"),
  mode: RouteOptimizationModeSchema.default("balanced"),
  disruption_id: z.string().optional(),
});

export const RouteStopSchema = z.object({
  stop_number: z.number().int(),
  order_number: z.string(),
  customer_name: z.string(),
  priority: z.string(),
  load_boxes: z.number().int(),
  leg_distance_miles: z.number().int(),
  eta_window: z.string(),
  on_time: z.boolean(),
  lat: z.number().nullable().optional(),
  lng: z.number().nullable().optional(),
});

export const RouteUpstreamLaneSchema = z.object({
  action_id: z.string(),
  lane_label: z.string(),
  mode: z.string(),
  quantity_label: z.string(),
  eta_hours: z.number().int(),
  eta_tone: z.enum(["success", "warning", "default"]),
  solver_cost_usd: z.number(),
});

export const OptimizeRouteKpisSchema = z.object({
  total_distance_miles: z.number().int(),
  distance_saved_miles: z.number().int(),
  stops_sequenced: z.number().int(),
  total_stops: z.number().int(),
  total_load_boxes: z.number().int(),
  estimated_transit_minutes: z.number().int(),
  estimated_transit_label: z.string(),
  route_cost_usd: z.number(),
  fuel_savings_pct: z.number().int(),
  co2_saved_tonnes: z.number(),
  all_sla_windows_met: z.boolean(),
});

export const OptimizeRouteResponseSchema = z.object({
  route_id: z.string(),
  warehouse_code: z.string(),
  warehouse_name: z.string().optional(),
  origin_lat: z.number().nullable().optional(),
  origin_lng: z.number().nullable().optional(),
  mode: RouteOptimizationModeSchema,
  generated_at: z.string(),
  kpis: OptimizeRouteKpisSchema,
  stops: z.array(RouteStopSchema),
  upstream_lanes: z.array(RouteUpstreamLaneSchema),
});

export const DispatchRouteRequestSchema = z.object({
  route_id: z.string().min(1),
  warehouse_code: z.string().min(1),
  mode: RouteOptimizationModeSchema,
  idempotency_key: z.string().min(1),
});

export const DispatchRouteResponseSchema = z.object({
  route_id: z.string(),
  status: z.literal("DISPATCHED"),
  dispatched_at: z.string(),
  audit_log_id: z.string(),
});

export type OptimizeRouteResponse = z.infer<typeof OptimizeRouteResponseSchema>;
export type DispatchRouteRequest = z.infer<typeof DispatchRouteRequestSchema>;
export type DispatchRouteResponse = z.infer<typeof DispatchRouteResponseSchema>;
