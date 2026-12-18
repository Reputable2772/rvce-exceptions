import { z } from "zod";

// ---------------------------------------------------------------------------
// 1. Distributor Efficiency Intelligence
// ---------------------------------------------------------------------------

export const WarehouseEfficiencySchema = z.object({
  warehouse_code: z.string(),
  warehouse_name: z.string(),
  location: z.string(),
  physical_units: z.number().int(),
  reserved_units: z.number().int(),
  safety_buffer_units: z.number().int(),
  available_to_promise: z.number().int(),
  utilisation_pct: z.number(),
  atp_share_pct: z.number(),
  total_orders: z.number().int(),
  protected_orders: z.number().int(),
  on_track_orders: z.number().int(),
  delayed_or_at_risk_orders: z.number().int(),
  total_ordered_units: z.number().int(),
  covered_units: z.number().int(),
  fill_rate_pct: z.number().nullable(),
  inbound_transfer_units: z.number().int(),
  outbound_transfer_units: z.number().int(),
  avg_recovery_completion_hours: z.number().nullable(),
  distribution_cost_per_order_usd: z.number().nullable(),
});

export const TransferLaneBenchmarkSchema = z.object({
  lane_id: z.string(),
  source_warehouse_code: z.string(),
  dest_warehouse_code: z.string(),
  cost_per_unit_usd: z.number(),
  transit_hours: z.number().int(),
});

export const DistributorEfficiencyResponseSchema = z.object({
  generated_at: z.string(),
  summary: z.object({
    total_orders: z.number().int(),
    protected_orders: z.number().int(),
    on_track_orders: z.number().int(),
    delayed_or_at_risk_orders: z.number().int(),
    overall_fill_rate_pct: z.number().nullable(),
    avg_fulfilment_hours_measured: z.number().nullable(),
    avg_fulfilment_hours_projected: z.number().nullable(),
    avg_delivery_lead_hours: z.number().nullable(),
    distribution_cost_per_order_measured_usd: z.number().nullable(),
    distribution_cost_per_order_projected_usd: z.number().nullable(),
    warehouse_utilisation_pct: z.number(),
    total_physical_units: z.number().int(),
    total_reserved_units: z.number().int(),
    total_safety_buffer_units: z.number().int(),
    total_available_to_promise: z.number().int(),
    total_transfer_boxes: z.number().int(),
    total_expedite_boxes: z.number().int(),
    transfer_share_pct: z.number().nullable(),
    avg_transfer_cost_per_box_usd: z.number().nullable(),
    avg_expedite_cost_per_box_usd: z.number().nullable(),
    action_execution_success_rate_pct: z.number().nullable(),
    orders_protected_verified: z.number().int(),
    orders_protected_executing_or_approved: z.number().int(),
    orders_protected_projected: z.number().int(),
    sla_penalties_avoided_usd: z.number().nullable(),
  }),
  warehouses: z.array(WarehouseEfficiencySchema),
  lane_benchmarks: z.array(TransferLaneBenchmarkSchema),
});

// ---------------------------------------------------------------------------
// 2. Supplier Reliability Intelligence (strictly observed, zero fabricated history)
// ---------------------------------------------------------------------------

export const SupplierPurchaseOrderSchema = z.object({
  po_number: z.string(),
  sku: z.string(),
  quantity: z.number().int(),
  warehouse_code: z.string(),
  status: z.string(),
  expected_delivery: z.string(),
  revised_delivery: z.string().nullable(),
});

export const SupplierPerformanceItemSchema = z.object({
  code: z.string(),
  name: z.string(),
  configured_reliability_score: z.number(),
  total_purchase_orders: z.number().int(),
  delayed_purchase_orders: z.number().int(),
  observed_on_time_delivery_rate_pct: z.number().nullable(),
  observed_delay_frequency: z.number().int(),
  delay_rate_per_po_pct: z.number().nullable(),
  avg_delay_duration_days: z.number().nullable(),
  recovery_pos_executed: z.number().int(),
  recovery_pos_failed: z.number().int(),
  expedite_lead_hours: z.number().int().nullable(),
  expedite_surcharge_usd: z.number().nullable(),
  expedite_moq: z.number().int().nullable(),
  expedite_max_qty: z.number().int().nullable(),
  purchase_orders: z.array(SupplierPurchaseOrderSchema).optional(),
});

export const SupplierTrendPointSchema = z.object({
  date: z.string(),
  supplier_code: z.string(),
  observed_on_time_rate_pct: z.number().nullable(),
  delay_events: z.number().int(),
  avg_delay_days: z.number().nullable(),
});

export const SupplierReliabilityResponseSchema = z.object({
  generated_at: z.string(),
  summary: z.object({
    total_suppliers: z.number().int(),
    total_observed_pos: z.number().int(),
    total_observed_delay_events: z.number().int(),
    avg_configured_reliability_pct: z.number(),
    observed_network_on_time_rate_pct: z.number().nullable(),
    observed_avg_delay_days: z.number().nullable(),
    trend_available: z.boolean(),
    data_note: z.string(),
  }),
  suppliers: z.array(SupplierPerformanceItemSchema),
  trend_points: z.array(SupplierTrendPointSchema),
});

// ---------------------------------------------------------------------------
// 3. Explicit SDG Alignment (Measured Outcomes vs. Estimates)
// ---------------------------------------------------------------------------

export const SdgAlignmentResponseSchema = z.object({
  generated_at: z.string(),
  sdg_9: z.object({
    title: z.string(),
    measured_outcomes: z.object({
      verified_recovery_plans_count: z.number().int(),
      executed_actions_count: z.number().int(),
      failed_actions_count: z.number().int(),
      action_success_rate_pct: z.number().nullable(),
      human_confirmed_disruptions_count: z.number().int(),
      api_integrable: z.boolean(),
      openapi_spec_path: z.string(),
    }),
    estimates: z.object({
      active_proposed_plans_count: z.number().int(),
      advisory_restock_recommendations_count: z.number().int(),
    }),
  }),
  sdg_12: z.object({
    title: z.string(),
    measured_outcomes: z.object({
      orders_protected_verified_count: z.number().int(),
      boxes_recovered_executed: z.number().int(),
      fresh_inventory_rows_count: z.number().int(),
      total_inventory_rows_count: z.number().int(),
      inventory_freshness_pct: z.number(),
      total_safety_buffer_units: z.number().int(),
    }),
    estimates: z.object({
      restock_waste_avoided_units_estimate: z.number().int(),
      proposed_plan_shortfall_covered_units: z.number().int(),
      methodology_note: z.string(),
    }),
  }),
  sdg_13: z.object({
    title: z.string(),
    measured_outcomes: z.object({
      executed_transfer_boxes: z.number().int(),
      executed_expedite_boxes: z.number().int(),
      executed_transfer_share_pct: z.number().nullable(),
    }),
    estimates: z.object({
      restock_estimated_co2_kg: z.number(),
      restock_lowest_co2_options_count: z.number().int(),
      recovery_plan_estimated_co2_kg: z.number(),
      naive_hotshot_baseline_co2_kg: z.number(),
      estimated_co2_avoided_kg: z.number(),
      methodology_note: z.string(),
    }),
  }),
});

export type DistributorEfficiencyResponse = z.infer<typeof DistributorEfficiencyResponseSchema>;
export type SupplierReliabilityResponse = z.infer<typeof SupplierReliabilityResponseSchema>;
export type SdgAlignmentResponse = z.infer<typeof SdgAlignmentResponseSchema>;
