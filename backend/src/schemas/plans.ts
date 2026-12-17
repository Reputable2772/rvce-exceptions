import { z } from "zod";
import { AffectedOrderSchema, ImpactSummarySchema } from "./disruptions.js";

export const PlanObjectiveSchema = z.enum(["CHEAPEST", "FASTEST", "CUSTOMER_PROTECTION"]);
export const PlanStatusSchema = z.enum([
  "PROPOSED",
  "PENDING_OVERRIDE",
  "APPROVED",
  "REJECTED",
  "STALE",
  "EXECUTING",
  "PARTIALLY_EXECUTED",
  "FAILED",
  "VERIFIED",
]);

export const RecoveryActionSchema = z.object({
  action_type: z.enum(["WAREHOUSE_TRANSFER", "ALT_SUPPLIER_PO", "ORDER_ALLOCATION"]),
  sku: z.string(),
  quantity: z.number().int(),
  source: z.string(),
  dest: z.string(),
  cost_usd: z.number(),
  eta_hours: z.number().int(),
  status: z.enum(["PLANNED", "EXECUTING", "EXECUTED", "FAILED"]).optional(),
  failure_reason: z.string().nullable().optional(),
});

export type RecoveryActionDto = z.infer<typeof RecoveryActionSchema>;

export const RecoveryPlanSchema = z.object({
  id: z.string(),
  objective: PlanObjectiveSchema,
  estimated_cost_usd: z.number(),
  completion_hours: z.number().int(),
  orders_protected_count: z.number().int(),
  orders_at_risk_count: z.number().int(),
  protected_order_numbers: z.array(z.string()),
  at_risk_order_numbers: z.array(z.string()),
  constraint_status: z.enum(["VALIDATED", "RELAXED"]),
  is_relaxed: z.boolean(),
  relaxed_constraints: z.array(z.string()),
  requires_manager_override: z.boolean(),
  status: PlanStatusSchema,
  actions: z.array(RecoveryActionSchema),
  why_explanation: z.string(),
});

export type RecoveryPlanDto = z.infer<typeof RecoveryPlanSchema>;

export const BaselineComparisonSchema = z.object({
  manual_naive_expedite_cost_usd: z.number(),
  manual_orders_protected_count: z.number().int(),
  manual_completion_hours: z.number().int(),
  manual_additional_actions_count: z.number().int(),
  recommended_plan_cost_usd: z.number(),
  recommended_orders_protected_count: z.number().int(),
  recommended_completion_hours: z.number().int(),
  recommended_additional_actions_count: z.number().int(),
  estimated_savings_usd: z.number(),
  sla_penalties_avoided_usd: z.number(),
});

export type BaselineComparison = z.infer<typeof BaselineComparisonSchema>;

export const GeneratePlansRequestSchema = z.object({
  budget_cap_usd: z.number().positive().nullable().optional(),
  allow_relaxed: z.boolean().default(false),
  include_baseline_comparison: z.boolean().default(true),
});

export type GeneratePlansRequest = z.infer<typeof GeneratePlansRequestSchema>;

export const GeneratePlansResponseSchema = z.object({
  disruption_id: z.string(),
  delay_days: z.number().int(),
  snapshot_hash: z.string(),
  feasible_count: z.number().int().min(0).max(3),
  blocking_constraints: z.array(z.string()),
  approval_threshold_usd: z.number(),
  plans: z.array(RecoveryPlanSchema),
  baseline_comparison: BaselineComparisonSchema.nullable(),
});

export type GeneratePlansResponse = z.infer<typeof GeneratePlansResponseSchema>;

export const SimulateRequestSchema = z.object({
  delay_days: z.number().int().min(0).max(60),
  budget_cap_usd: z.number().positive().nullable().optional(),
  allow_relaxed: z.boolean().default(false),
});

export type SimulateRequest = z.infer<typeof SimulateRequestSchema>;

export const DiffFromBaselineSchema = z.object({
  original_delay_days: z.number().int(),
  simulated_delay_days: z.number().int(),
  newly_at_risk_orders: z.array(z.string()),
  shortfall_delta_boxes: z.number().int(),
  min_feasible_cost_delta_usd: z.number().nullable(),
  protected_count_delta: z.number().int(),
});

export type DiffFromBaseline = z.infer<typeof DiffFromBaselineSchema>;

export const SimulateResponseSchema = z.object({
  disruption_id: z.string(),
  delay_days: z.number().int(),
  feasible_count: z.number().int().min(0).max(3),
  blocking_constraints: z.array(z.string()),
  impact_summary: ImpactSummarySchema,
  affected_orders: z.array(AffectedOrderSchema),
  plans: z.array(RecoveryPlanSchema),
  baseline_comparison: BaselineComparisonSchema,
  diff_from_baseline: DiffFromBaselineSchema,
});

export type SimulateResponse = z.infer<typeof SimulateResponseSchema>;

export const PlanDecisionRequestSchema = z.object({
  idempotency_key: z.string().min(1),
  decision: z.enum(["APPROVE", "REJECT"]),
  approver_name: z.string().min(1),
  override_confirmed: z.boolean().default(false),
  confirm_stale_stock: z.boolean().default(false),
  notes: z.string().default(""),
});

export type PlanDecisionRequest = z.infer<typeof PlanDecisionRequestSchema>;

export const PlanDecisionResponseSchema = z.object({
  plan_id: z.string(),
  plan_status: PlanStatusSchema,
  revalidation_status: z.enum(["VALIDATED", "REJECTED"]),
  idempotent_replay: z.boolean(),
  approval: z.object({
    id: z.string(),
    approver_name: z.string(),
    decision: z.enum(["APPROVE", "REJECT"]),
    override_applied: z.boolean(),
    auth_mode: z.literal("DEMO_SIMULATED"),
    decided_at: z.string(),
  }),
});

export type PlanDecisionResponse = z.infer<typeof PlanDecisionResponseSchema>;

export const PlanExecuteRequestSchema = z.object({
  idempotency_key: z.string().min(1),
  simulate_execution: z.boolean().default(true),
  simulate_failure_action_index: z.number().int().min(0).nullable().optional(),
});

export type PlanExecuteRequest = z.infer<typeof PlanExecuteRequestSchema>;

export const InventorySnapshotItemSchema = z.object({
  warehouse_code: z.string(),
  sku: z.string(),
  physical: z.number().int(),
  reserved: z.number().int(),
  safety_buffer_qty: z.number().int(),
  available_to_promise: z.number().int(),
});

export const PlanExecuteResponseSchema = z.object({
  plan_id: z.string(),
  plan_status: PlanStatusSchema,
  is_simulated: z.boolean(),
  idempotent_replay: z.boolean(),
  executed_actions: z.number().int(),
  failed_actions: z.number().int(),
  replan_disruption_id: z.string().nullable(),
  updated_inventory: z.array(InventorySnapshotItemSchema),
  audit_log_id: z.string(),
});

export type PlanExecuteResponse = z.infer<typeof PlanExecuteResponseSchema>;

export const PlanVerifyRequestSchema = z.object({
  simulate_delivery_confirmation: z.boolean().default(true),
  secondary_disruption: z.boolean().default(false),
});

export type PlanVerifyRequest = z.infer<typeof PlanVerifyRequestSchema>;

export const PlanVerifyResponseSchema = z.object({
  plan_id: z.string(),
  plan_status: PlanStatusSchema,
  recovery_status: z.enum(["VERIFIED", "FAILED"]),
  is_simulated: z.boolean(),
  protected_orders: z.array(z.string()),
  still_at_risk_orders: z.array(z.string()),
  replan_disruption_id: z.string().nullable(),
  audit_log_id: z.string(),
});

export type PlanVerifyResponse = z.infer<typeof PlanVerifyResponseSchema>;
