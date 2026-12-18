export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "NOT_FOUND"
  | "EXTRACTION_FAILED"
  | "CONFIRMATION_REQUIRED"
  | "STALE_INVENTORY_CONFIRMATION_REQUIRED"
  | "STALE_PLAN"
  | "DUPLICATE_IDEMPOTENCY_KEY"
  | "SOLVER_INFEASIBLE"
  | "APPROVAL_OVERRIDE_REQUIRED"
  | "INVALID_STATE_TRANSITION"
  | "MALFORMED_EVENT"
  | "UNAUTHORIZED_NON_DEMO"
  | "INTERNAL_ERROR"
  | "NETWORK_ERROR";

export interface ApiErrorEnvelope {
  error: {
    code: ApiErrorCode | string;
    message: string;
    details?: Record<string, unknown>;
  };
}

/**
 * Matches the live GET /api/v1/health response in backend/src/server.ts.
 */
export interface HealthResponse {
  status: string;
  demo_mode: boolean;
  components: {
    database: string;
    milp_solver: string;
    llm_provider: string;
    mqtt_simulator: string;
  };
}

export type DisruptionSourceType = "EMAIL" | "PDF" | "MQTT" | "MANUAL";
export type DisruptionStatus = "INGESTED" | "NEEDS_CONFIRMATION" | "ANALYZED" | "PLANNED" | "RESOLVED";

export interface DisruptionRecord {
  id: string;
  source_type: DisruptionSourceType;
  extraction_mode?: "LLM" | "DETERMINISTIC" | string;
  raw_payload?: string;
  supplier_id: string | null;
  supplier_name?: string | null;
  po_number: string | null;
  sku: string | null;
  warehouse_code?: string | null;
  affected_qty: number | null;
  original_delivery: string | null;
  revised_delivery: string | null;
  delay_days: number | null;
  reason?: string | null;
  requires_confirmation: boolean;
  field_confidences: Record<string, number>;
  validation_errors: string[];
  status: DisruptionStatus;
  confirmed_by?: string | null;
  confirmed_at?: string | null;
  created_at?: string;
}

export type StockSource = "ERP_SYNC" | "CYCLE_COUNT" | "SEED_DEMO" | "UNVERIFIED" | string;

export interface ImpactSummary {
  warehouse_code: string;
  physical_stock: number;
  reserved_stock: number;
  safety_buffer_qty: number;
  available_to_promise: number;
  last_verified_at: string;
  stock_source: StockSource;
  is_stale: boolean;
  total_demand_before_revised_eta: number;
  net_shortfall_boxes: number;
  affected_orders_count: number;
  safe_orders_count: number;
}

export type OrderPriority = "CRITICAL" | "HIGH" | "MEDIUM" | "LOW";
export type OrderRiskStatus = "AT_RISK" | "SAFE" | "PROTECTED" | "PARTIAL" | "DELAYED" | "ON_TRACK" | string;

export interface AffectedOrder {
  id?: string;
  order_number: string;
  customer_name: string;
  sku: string;
  quantity: number;
  allocated_qty?: number;
  delivery_deadline: string;
  priority: OrderPriority | string;
  risk_status?: OrderRiskStatus;
  status?: OrderRiskStatus;
  shortfall_boxes?: number;
  warehouse_code?: string;
  delivery_location?: string | null;
  city?: string | null;
  lat?: number | null;
  lng?: number | null;
  penalty_usd?: number;
}

export type BlastNodeType =
  | "SUPPLIER"
  | "PURCHASE_ORDER"
  | "PRODUCT"
  | "WAREHOUSE"
  | "CUSTOMER_ORDER";

export interface BlastRadiusNode {
  id: string;
  type: BlastNodeType;
  label: string;
  status: string;
}

export interface BlastRadiusEdge {
  source: string;
  target: string;
  label: string;
}

export interface BlastRadiusGraph {
  nodes: BlastRadiusNode[];
  edges: BlastRadiusEdge[];
}

export interface NetworkInventoryItem {
  warehouse_code: string;
  warehouse_name?: string;
  sku?: string;
  physical: number;
  reserved: number;
  safety_buffer_qty: number;
  available_to_promise: number;
  last_verified_at: string;
  stock_source: StockSource;
  is_stale: boolean;
}

export interface DisruptionIngestRequest {
  source_type: DisruptionSourceType;
  raw_text?: string;
  preset_key?: "dunder_mifflin_5d" | "dunder_mifflin_ambiguous" | null;
}

export interface DisruptionIngestResponse {
  disruption: DisruptionRecord;
  impact_summary: ImpactSummary | null;
  affected_orders: AffectedOrder[];
  blast_radius: BlastRadiusGraph | null;
}

export interface DisruptionConfirmRequest {
  supplier_id: string;
  po_number: string;
  sku: string;
  affected_qty: number;
  original_delivery: string;
  revised_delivery: string;
  confirmed_by: string;
}

export interface BlastRadiusResponse {
  disruption_id?: string;
  impact_summary: ImpactSummary;
  affected_orders: AffectedOrder[];
  blast_radius: BlastRadiusGraph;
  network_inventory: NetworkInventoryItem[];
}

export interface MqttEventRecord {
  id?: string;
  event_id: string;
  topic: string;
  shipment_code: string;
  po_number: string;
  event_type: string;
  event_source: "SIMULATED" | "EXTERNAL" | string;
  event_timestamp: string;
  delay_days?: number | null;
  buffered_offline: boolean;
  processing_status: "PROCESSED" | "DUPLICATE" | "OUT_OF_ORDER" | "MALFORMED" | string;
  reason?: string | null;
  received_at?: string;
}

export interface MqttSimulateRequest {
  event_id: string;
  topic: string;
  shipment_code: string;
  po_number: string;
  event_type: string;
  event_source: "SIMULATED" | "EXTERNAL";
  event_timestamp: string;
  delay_days: number;
  buffered_offline: boolean;
  reason: string;
  trigger_ingest: boolean;
}

export interface MqttSimulateResponse {
  mqtt_event: MqttEventRecord;
  disruption?: DisruptionRecord | null;
}

export interface MqttEventsResponse {
  events: MqttEventRecord[];
}

export interface SupplierSummary {
  id?: string;
  code: string;
  name: string;
  location?: string | null;
  city?: string | null;
  lat?: number | null;
  lng?: number | null;
  reliability_score: number;
  expedite_lead_hours?: number;
  expedite_surcharge_usd?: number;
  expedite_moq?: number;
  expedite_max_qty?: number;
}

export interface OverviewResponse {
  warehouses: NetworkInventoryItem[];
  suppliers: SupplierSummary[];
  active_disruptions: DisruptionRecord[];
  customer_orders: AffectedOrder[];
  baseline_comparison?: BaselineComparison | null;
}

// --- Phase 4: Recovery Plans, Approval, Execution & Verification ---

export type PlanObjective = "CHEAPEST" | "FASTEST" | "CUSTOMER_PROTECTION";
export type PlanActionType = "WAREHOUSE_TRANSFER" | "ALT_SUPPLIER_PO" | "ORDER_ALLOCATION";
export type PlanStatus =
  | "PROPOSED"
  | "PENDING_OVERRIDE"
  | "APPROVED"
  | "REJECTED"
  | "STALE"
  | "EXECUTING"
  | "PARTIALLY_EXECUTED"
  | "FAILED"
  | "VERIFIED";

export interface RecoveryAction {
  action_type: PlanActionType | string;
  sku: string;
  quantity: number;
  source: string;
  dest: string;
  cost_usd: number;
  eta_hours: number;
  status?: "PLANNED" | "EXECUTING" | "EXECUTED" | "FAILED" | string;
  failure_reason?: string | null;
}

export interface RecoveryPlan {
  id: string;
  objective: PlanObjective | string;
  estimated_cost_usd: number;
  completion_hours: number;
  orders_protected_count: number;
  orders_at_risk_count: number;
  protected_order_numbers: string[];
  at_risk_order_numbers: string[];
  constraint_status: "VALIDATED" | "RELAXED" | string;
  is_relaxed: boolean;
  relaxed_constraints: string[];
  requires_manager_override: boolean;
  status: PlanStatus;
  actions: RecoveryAction[];
  why_explanation: string;
}

export interface BaselineComparison {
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
}

export interface GeneratePlansRequest {
  budget_cap_usd?: number | null;
  allow_relaxed?: boolean;
  include_baseline_comparison?: boolean;
}

export interface GeneratePlansResponse {
  disruption_id: string;
  delay_days: number;
  snapshot_hash: string;
  feasible_count: number;
  blocking_constraints: string[];
  approval_threshold_usd: number;
  plans: RecoveryPlan[];
  baseline_comparison?: BaselineComparison | null;
}

export interface PlanDecisionRequest {
  idempotency_key: string;
  decision: "APPROVE" | "REJECT";
  approver_name: string;
  override_confirmed: boolean;
  confirm_stale_stock: boolean;
  notes?: string;
}

export interface PlanDecisionResponse {
  plan_id: string;
  plan_status: PlanStatus;
  revalidation_status: string;
  idempotent_replay: boolean;
  approval: {
    id: string;
    approver_name: string;
    decision: "APPROVE" | "REJECT";
    override_applied: boolean;
    auth_mode: string;
    decided_at: string;
  };
}

export interface PlanExecuteRequest {
  idempotency_key: string;
  simulate_execution: boolean;
  simulate_failure_action_index: number | null;
}

export interface PlanExecuteResponse {
  plan_id: string;
  plan_status: PlanStatus;
  is_simulated: boolean;
  idempotent_replay: boolean;
  executed_actions: number;
  failed_actions: number;
  replan_disruption_id: string | null;
  updated_inventory: Array<{
    warehouse_code: string;
    sku: string;
    physical: number;
    reserved: number;
    available_to_promise: number;
  }>;
  audit_log_id: string;
}

export interface PlanVerifyRequest {
  simulate_delivery_confirmation: boolean;
  secondary_disruption: boolean;
}

export interface PlanVerifyResponse {
  plan_id: string;
  plan_status: PlanStatus;
  recovery_status: "VERIFIED" | "FAILED" | string;
  is_simulated: boolean;
  protected_orders: string[];
  still_at_risk_orders: string[];
  replan_disruption_id: string | null;
  audit_log_id: string;
}

export interface CustomerDraft {
  id: string;
  plan_id: string;
  order_number: string;
  customer_name: string;
  subject: string;
  body: string;
  estimated_delivery: string;
  status: "DRAFT";
  created_at: string;
}

export interface CustomerDraftsResponse {
  plan_id: string;
  status: "DRAFT";
  drafts: CustomerDraft[];
}

// --- Phase 5: Stateless What-If Simulator ---

export interface SimulateDisruptionRequest {
  delay_days: number;
  budget_cap_usd?: number | null;
  allow_relaxed?: boolean;
}

export interface SimulationDiffFromBaseline {
  original_delay_days: number;
  simulated_delay_days: number;
  newly_at_risk_orders: string[];
  shortfall_delta_boxes: number;
  min_feasible_cost_delta_usd: number;
  protected_count_delta: number;
}

export interface SimulateDisruptionResponse {
  disruption_id?: string;
  delay_days?: number;
  feasible_count?: number;
  blocking_constraints?: string[];
  impact_summary: ImpactSummary;
  affected_orders: AffectedOrder[];
  plans: RecoveryPlan[];
  baseline_comparison?: BaselineComparison | null;
  diff_from_baseline: SimulationDiffFromBaseline;
}

// --- Phase 6: Audit Logs & Demo Reset ---

export interface AuditLogEntry {
  id: string;
  actor: string;
  entity_type: string;
  entity_id: string;
  action: string;
  previous_state: Record<string, unknown> | null;
  new_state: Record<string, unknown> | null;
  created_at: string;
}

export interface AuditLogsResponse {
  audit_logs: AuditLogEntry[];
}

export interface DemoResetResponse {
  status: "reset" | string;
  warehouses_seeded?: number;
  suppliers_seeded?: number;
  orders_seeded?: number;
  demand_history_seeded?: number;
  message?: string;
}

// --- New Contract Endpoints: Tracking, Forecasts, Shortage & Restock ---

export type ShipmentHealth = "ON_TRACK" | "AT_RISK" | "DELAYED" | "ARRIVED" | string;

export interface TrackedShipment {
  shipment_code: string;
  direction?: "INBOUND" | "OUTBOUND";
  po_number: string;
  supplier_code: string;
  supplier_name: string;
  origin_label?: string;
  destination_label?: string;
  origin_lat?: number | null;
  origin_lng?: number | null;
  dest_lat?: number | null;
  dest_lng?: number | null;
  carrier: string;
  warehouse_code: string;
  sku: string;
  quantity: number;
  status: string;
  health: ShipmentHealth;
  expected_arrival: string;
  last_event_at: string | null;
  delay_days: number;
  event_source: string | null;
  buffered_offline: boolean;
  progress_pct: number;
  telemetry_events_count: number;
  latest_event: string | null;
}

export interface TrackingShipmentsResponse {
  generated_at: string;
  summary: {
    total: number;
    dispatched: number;
    in_transit: number;
    delayed: number;
    arrived: number;
    at_risk: number;
  };
  shipments: TrackedShipment[];
}

export interface TrackingTimelineEvent {
  event_id: string;
  event_type: string;
  event_source: string;
  event_timestamp: string;
  received_at: string;
  processing_status: string;
  delay_days: number;
  buffered_offline: boolean;
  reason: string;
}

export interface TrackingDetailResponse {
  shipment: TrackedShipment;
  timeline: TrackingTimelineEvent[];
}

export interface DemandForecastPoint {
  week_start: string;
  predicted_units: number;
  lower_bound_units: number;
  upper_bound_units: number;
}

export interface DemandForecastResponse {
  generated_at: string;
  sku: string;
  product_name: string;
  warehouse_code: string;
  warehouse_name: string;
  horizon_days: number;
  granularity: string;
  method: "WEIGHTED_TREND_ENSEMBLE_V1" | "ORDER_BACKLOG_FALLBACK_V1" | string;
  confidence: number;
  history_weeks: number;
  trend: {
    direction: string;
    slope_units_per_week: number;
    change_pct: number;
  };
  summary: {
    forecast_total_units: number;
    avg_weekly_units: number;
    committed_orders_units: number;
    forecast_vs_committed_delta: number;
  };
  points: DemandForecastPoint[];
  drivers: string[];
}

export interface ShortagePredictionItem {
  sku: string;
  product_name: string;
  warehouse_code: string;
  warehouse_name: string;
  risk_level: "CRITICAL" | "HIGH" | "MEDIUM" | "LOW" | "NONE" | string;
  available_to_promise: number;
  safety_buffer_qty: number;
  expected_inbound_units: number;
  forecast_demand_units: number;
  committed_demand_units: number;
  projected_shortage_units: number;
  projected_stockout_date: string | null;
  days_of_supply: number;
  reorder_point_units: number;
  confidence: number;
  is_stale: boolean;
  drivers: string[];
}

export interface ShortagePredictionsResponse {
  generated_at: string;
  horizon_days: number;
  risk_counts: {
    critical: number;
    high: number;
    medium: number;
    low: number;
    none: number;
  };
  predictions: ShortagePredictionItem[];
}

export interface RestockRecommendationItem {
  id: string;
  warehouse_code: string;
  warehouse_name: string;
  sku: string;
  product_name: string;
  risk_level: string;
  days_of_supply: number;
  projected_stockout_date: string | null;
  projected_shortage_units: number;
  recommended_order_qty: number;
  reorder_point_units: number;
  strategy: "INTER_WAREHOUSE_TRANSFER" | "EXPEDITE_SUPPLIER" | "STANDARD_REORDER" | string;
  source_warehouse_code: string | null;
  supplier_code: string | null;
  supplier_name: string | null;
  unit_cost_usd: number;
  estimated_cost_usd: number;
  expected_lead_hours: number;
  expected_delivery_date: string;
  transport_mode: string;
  estimated_co2_kg: number;
  lowest_co2_option: boolean;
  rationale: string;
  sdg: {
    sdg_12_waste_avoided_units: number;
    sdg_13_co2_kg_estimate: number;
    sdg_9_api_integrable: boolean;
  };
}

export interface RestockRecommendationsResponse {
  generated_at: string;
  horizon_days: number;
  budget_cap_usd: number | null;
  summary: {
    recommendation_count: number;
    total_estimated_cost_usd: number;
    total_shortage_units: number;
    at_risk_skus: string[];
    within_budget: boolean;
    estimated_waste_avoided_units: number;
    estimated_co2_kg: number;
  };
  recommendations: RestockRecommendationItem[];
}

// --- Analytics Intelligence Endpoints (/api/v1/analytics/*) ---

export interface WarehouseEfficiencyItem {
  warehouse_code: string;
  warehouse_name: string;
  location: string;
  physical_units: number;
  reserved_units: number;
  safety_buffer_units: number;
  available_to_promise: number;
  utilisation_pct: number;
  atp_share_pct: number;
  total_orders: number;
  protected_orders: number;
  on_track_orders: number;
  delayed_or_at_risk_orders: number;
  total_ordered_units: number;
  covered_units: number;
  fill_rate_pct: number | null;
  inbound_transfer_units: number;
  outbound_transfer_units: number;
  avg_recovery_completion_hours: number | null;
  distribution_cost_per_order_usd: number | null;
}

export interface TransferLaneBenchmark {
  lane_id: string;
  source_warehouse_code: string;
  dest_warehouse_code: string;
  cost_per_unit_usd: number;
  transit_hours: number;
}

export interface DistributorEfficiencyResponse {
  generated_at: string;
  summary: {
    total_orders: number;
    protected_orders: number;
    on_track_orders: number;
    delayed_or_at_risk_orders: number;
    overall_fill_rate_pct: number | null;
    avg_fulfilment_hours_measured: number | null;
    avg_fulfilment_hours_projected: number | null;
    avg_delivery_lead_hours: number | null;
    distribution_cost_per_order_measured_usd: number | null;
    distribution_cost_per_order_projected_usd: number | null;
    warehouse_utilisation_pct: number;
    total_physical_units: number;
    total_reserved_units: number;
    total_safety_buffer_units: number;
    total_available_to_promise: number;
    total_transfer_boxes: number;
    total_expedite_boxes: number;
    transfer_share_pct: number | null;
    avg_transfer_cost_per_box_usd: number | null;
    avg_expedite_cost_per_box_usd: number | null;
    action_execution_success_rate_pct: number | null;
    orders_protected_verified: number;
    orders_protected_executing_or_approved: number;
    orders_protected_projected: number;
    sla_penalties_avoided_usd: number | null;
  };
  warehouses: WarehouseEfficiencyItem[];
  lane_benchmarks: TransferLaneBenchmark[];
}

export interface SupplierPurchaseOrder {
  po_number: string;
  sku: string;
  quantity: number;
  warehouse_code: string;
  status: string;
  expected_delivery: string;
  revised_delivery: string | null;
}

export interface SupplierPerformanceItem {
  code: string;
  name: string;
  configured_reliability_score: number;
  total_purchase_orders: number;
  delayed_purchase_orders: number;
  observed_on_time_delivery_rate_pct: number | null;
  observed_delay_frequency: number;
  delay_rate_per_po_pct: number | null;
  avg_delay_duration_days: number | null;
  recovery_pos_executed: number;
  recovery_pos_failed: number;
  expedite_lead_hours: number | null;
  expedite_surcharge_usd: number | null;
  expedite_moq: number | null;
  expedite_max_qty: number | null;
  purchase_orders?: SupplierPurchaseOrder[];
}

export interface SupplierReliabilityResponse {
  generated_at: string;
  summary: {
    total_suppliers: number;
    total_observed_pos: number;
    total_observed_delay_events: number;
    avg_configured_reliability_pct: number;
    observed_network_on_time_rate_pct: number | null;
    observed_avg_delay_days: number | null;
    trend_available: boolean;
    data_note: string;
  };
  suppliers: SupplierPerformanceItem[];
  trend_points: Array<{
    date: string;
    supplier_code: string;
    observed_on_time_rate_pct: number | null;
    delay_events: number;
    avg_delay_days: number | null;
  }>;
}

export interface SdgAlignmentResponse {
  generated_at: string;
  sdg_9: {
    title: string;
    measured_outcomes: {
      verified_recovery_plans_count: number;
      executed_actions_count: number;
      failed_actions_count: number;
      action_success_rate_pct: number | null;
      human_confirmed_disruptions_count: number;
      api_integrable: boolean;
      openapi_spec_path: string;
    };
    estimates: {
      active_proposed_plans_count: number;
      advisory_restock_recommendations_count: number;
    };
  };
  sdg_12: {
    title: string;
    measured_outcomes: {
      orders_protected_verified_count: number;
      boxes_recovered_executed: number;
      fresh_inventory_rows_count: number;
      total_inventory_rows_count: number;
      inventory_freshness_pct: number;
      total_safety_buffer_units: number;
    };
    estimates: {
      restock_waste_avoided_units_estimate: number;
      proposed_plan_shortfall_covered_units: number;
      methodology_note: string;
    };
  };
  sdg_13: {
    title: string;
    measured_outcomes: {
      executed_transfer_boxes: number;
      executed_expedite_boxes: number;
      executed_transfer_share_pct: number | null;
    };
    estimates: {
      restock_estimated_co2_kg: number;
      restock_lowest_co2_options_count: number;
      recovery_plan_estimated_co2_kg: number;
      naive_hotshot_baseline_co2_kg: number;
      estimated_co2_avoided_kg: number;
      methodology_note: string;
    };
  };
}
