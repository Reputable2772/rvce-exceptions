import { z } from "zod";

// ---------------------------------------------------------------------------
// Real-time shipment tracking
// ---------------------------------------------------------------------------

export const ShipmentHealthSchema = z.enum(["ON_TRACK", "AT_RISK", "DELAYED", "ARRIVED"]);

export const TrackingLatestEventSchema = z.object({
  event_id: z.string(),
  event_type: z.string(),
  event_source: z.string(),
  event_timestamp: z.string(),
  processing_status: z.string(),
  delay_days: z.number().int(),
  buffered_offline: z.boolean(),
  reason: z.string(),
});

export const TrackedShipmentSchema = z.object({
  shipment_code: z.string(),
  direction: z.enum(["INBOUND", "OUTBOUND"]).optional(),
  po_number: z.string(),
  supplier_code: z.string().nullable(),
  supplier_name: z.string().nullable(),
  origin_label: z.string(),
  destination_label: z.string(),
  origin_lat: z.number().nullable().optional(),
  origin_lng: z.number().nullable().optional(),
  dest_lat: z.number().nullable().optional(),
  dest_lng: z.number().nullable().optional(),
  carrier: z.string(),
  warehouse_code: z.string(),
  sku: z.string().nullable(),
  quantity: z.number().int(),
  status: z.string(),
  health: ShipmentHealthSchema,
  expected_arrival: z.string(),
  revised_arrival: z.string().nullable(),
  last_event_at: z.string().nullable(),
  delay_days: z.number().int(),
  active_delay_alerts: z.number().int(),
  latest_delay_reason: z.string().nullable(),
  event_source: z.string().nullable(),
  telemetry_mode_note: z.string(),
  buffered_offline: z.boolean(),
  progress_pct: z.number().int(),
  telemetry_events_count: z.number().int(),
  latest_event: TrackingLatestEventSchema.nullable(),
});

export const TrackingSummarySchema = z.object({
  total: z.number().int(),
  dispatched: z.number().int(),
  in_transit: z.number().int(),
  delayed: z.number().int(),
  arrived: z.number().int(),
  at_risk: z.number().int(),
});

export const TrackingListResponseSchema = z.object({
  generated_at: z.string(),
  summary: TrackingSummarySchema,
  shipments: z.array(TrackedShipmentSchema),
});

export const TrackingTimelineEventSchema = z.object({
  event_id: z.string(),
  event_type: z.string(),
  event_source: z.string(),
  event_timestamp: z.string(),
  received_at: z.string(),
  processing_status: z.string(),
  delay_days: z.number().int(),
  buffered_offline: z.boolean(),
  reason: z.string(),
});

export const TrackingDetailResponseSchema = z.object({
  shipment: TrackedShipmentSchema,
  timeline: z.array(TrackingTimelineEventSchema),
});

export const TrackingListQuerySchema = z.object({
  status: z.string().optional(),
  carrier: z.string().optional(),
  delayed_only: z.union([z.boolean(), z.enum(["true", "false", "1", "0"])]).optional(),
  revised_eta_only: z.union([z.boolean(), z.enum(["true", "false", "1", "0"])]).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

// ---------------------------------------------------------------------------
// Demand forecasting
// ---------------------------------------------------------------------------

export const ForecastPointSchema = z.object({
  week_start: z.string(),
  predicted_units: z.number().int(),
  lower_bound_units: z.number().int(),
  upper_bound_units: z.number().int(),
});

export const ForecastTrendSchema = z.object({
  direction: z.enum(["RISING", "FALLING", "STABLE"]),
  slope_units_per_week: z.number(),
  change_pct: z.number(),
});

export const ForecastSummarySchema = z.object({
  forecast_total_units: z.number().int(),
  avg_weekly_units: z.number(),
  committed_orders_units: z.number().int(),
  forecast_vs_committed_delta: z.number().int(),
});

export const DemandForecastResponseSchema = z.object({
  generated_at: z.string(),
  sku: z.string(),
  product_name: z.string(),
  warehouse_code: z.string(),
  warehouse_name: z.string(),
  horizon_days: z.number().int(),
  granularity: z.literal("WEEK"),
  method: z.enum(["WEIGHTED_TREND_ENSEMBLE_V1", "ORDER_BACKLOG_FALLBACK_V1"]),
  confidence: z.number(),
  history_weeks: z.number().int(),
  trend: ForecastTrendSchema,
  summary: ForecastSummarySchema,
  points: z.array(ForecastPointSchema),
  drivers: z.array(z.string()),
});

export const DemandForecastQuerySchema = z.object({
  sku: z.string().min(1),
  warehouse_code: z.string().min(1),
  horizon_days: z.coerce.number().int().min(7).max(56).optional(),
});

// ---------------------------------------------------------------------------
// Shortage prediction
// ---------------------------------------------------------------------------

export const ShortageRiskLevelSchema = z.enum(["NONE", "LOW", "MEDIUM", "HIGH", "CRITICAL"]);

export const ShortagePredictionSchema = z.object({
  sku: z.string(),
  product_name: z.string(),
  warehouse_code: z.string(),
  warehouse_name: z.string(),
  risk_level: ShortageRiskLevelSchema,
  available_to_promise: z.number().int(),
  safety_buffer_qty: z.number().int(),
  expected_inbound_units: z.number().int(),
  forecast_demand_units: z.number().int(),
  committed_demand_units: z.number().int(),
  projected_shortage_units: z.number().int(),
  projected_stockout_date: z.string().nullable(),
  days_of_supply: z.number(),
  reorder_point_units: z.number().int(),
  confidence: z.number(),
  is_stale: z.boolean(),
  drivers: z.array(z.string()),
});

export const ShortagePredictionsResponseSchema = z.object({
  generated_at: z.string(),
  horizon_days: z.number().int(),
  risk_counts: z.object({
    critical: z.number().int(),
    high: z.number().int(),
    medium: z.number().int(),
    low: z.number().int(),
    none: z.number().int(),
  }),
  predictions: z.array(ShortagePredictionSchema),
});

export const ShortagePredictionsQuerySchema = z.object({
  warehouse_code: z.string().optional(),
  sku: z.string().optional(),
  horizon_days: z.coerce.number().int().min(7).max(56).optional(),
  min_risk: ShortageRiskLevelSchema.optional(),
});

// ---------------------------------------------------------------------------
// Restock recommendations
// ---------------------------------------------------------------------------

export const RestockStrategySchema = z.enum([
  "INTER_WAREHOUSE_TRANSFER",
  "EXPEDITE_SUPPLIER",
  "STANDARD_REORDER",
]);

export const RestockSdgSchema = z.object({
  sdg_12_waste_avoided_units: z.number().int(),
  sdg_13_co2_kg_estimate: z.number(),
  sdg_9_api_integrable: z.literal(true),
});

export const RestockRecommendationSchema = z.object({
  id: z.string(),
  warehouse_code: z.string(),
  warehouse_name: z.string(),
  sku: z.string(),
  product_name: z.string(),
  forecast_horizon_days: z.number().int(),
  risk_level: ShortageRiskLevelSchema,
  days_of_supply: z.number(),
  projected_stockout_date: z.string().nullable(),
  projected_shortage_units: z.number().int(),
  expected_shortage_reduction_units: z.number().int(),
  remaining_shortage_after_restock_units: z.number().int(),
  recommended_order_qty: z.number().int(),
  reorder_point_units: z.number().int(),
  strategy: RestockStrategySchema,
  source_warehouse_code: z.string().nullable(),
  supplier_code: z.string().nullable(),
  supplier_name: z.string().nullable(),
  unit_cost_usd: z.number(),
  estimated_cost_usd: z.number(),
  expected_lead_hours: z.number().int(),
  expected_delivery_date: z.string(),
  transport_mode: z.string(),
  estimated_co2_kg: z.number(),
  lowest_co2_option: z.boolean(),
  rationale: z.string(),
  sdg: RestockSdgSchema,
});

export const RestockRecommendationsResponseSchema = z.object({
  generated_at: z.string(),
  horizon_days: z.number().int(),
  budget_cap_usd: z.number().nullable(),
  summary: z.object({
    recommendation_count: z.number().int(),
    total_estimated_cost_usd: z.number(),
    total_shortage_units: z.number().int(),
    at_risk_skus: z.array(z.string()),
    within_budget: z.boolean(),
    estimated_waste_avoided_units: z.number().int(),
    estimated_co2_kg: z.number(),
  }),
  recommendations: z.array(RestockRecommendationSchema),
});

export const RestockRecommendationsQuerySchema = z.object({
  warehouse_code: z.string().optional(),
  sku: z.string().optional(),
  horizon_days: z.coerce.number().int().min(7).max(56).optional(),
  budget_cap_usd: z.coerce.number().min(0).optional(),
  include_no_risk: z
    .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
    .optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});

export type DemandForecastResponse = z.infer<typeof DemandForecastResponseSchema>;
export type ShortagePrediction = z.infer<typeof ShortagePredictionSchema>;
export type ShortagePredictionsResponse = z.infer<typeof ShortagePredictionsResponseSchema>;
export type RestockRecommendation = z.infer<typeof RestockRecommendationSchema>;
export type RestockRecommendationsResponse = z.infer<typeof RestockRecommendationsResponseSchema>;
export type TrackedShipment = z.infer<typeof TrackedShipmentSchema>;
export type TrackingTimelineEvent = z.infer<typeof TrackingTimelineEventSchema>;
export type TrackingListResponse = z.infer<typeof TrackingListResponseSchema>;
export type TrackingDetailResponse = z.infer<typeof TrackingDetailResponseSchema>;
