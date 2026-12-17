<<<<<<< HEAD
import { randomUUID } from "node:crypto";
import highsLoader from "highs";
import type { DbAdapter } from "../db/client.js";
import type {
  BaselineComparison,
  DiffFromBaseline,
  RecoveryActionDto,
  RecoveryPlanDto,
} from "../schemas/plans.js";
import { explainRecoveryPlan } from "./explainer.js";
import { analyzeImpact, type ImpactAnalysisResult } from "./impactEngine.js";

type PlanObjective = "CHEAPEST" | "FASTEST" | "CUSTOMER_PROTECTION";

interface SupplyOption {
  varName: string;
  binName: string;
  actionType: "WAREHOUSE_TRANSFER" | "ALT_SUPPLIER_PO";
  sourceCode: string;
  destCode: string;
  unitCost: number;
  etaHours: number;
  minQty: number;
  maxQty: number;
}

export interface SolveRecoveryOutput {
  feasible_count: number;
  blocking_constraints: string[];
  approval_threshold_usd: number;
  plans: RecoveryPlanDto[];
  baseline_comparison: BaselineComparison;
}

export interface SimulateWhatIfOutput {
  disruption_id: string;
  delay_days: number;
  feasible_count: number;
  blocking_constraints: string[];
  impact: ImpactAnalysisResult;
  plans: RecoveryPlanDto[];
  baseline_comparison: BaselineComparison;
  diff_from_baseline: DiffFromBaseline;
}

function getApprovalThresholdUsd(): number {
  return Number(process.env.APPROVAL_THRESHOLD_USD ?? "2500");
}

function buildSupplyOptions(impact: ImpactAnalysisResult): SupplyOption[] {
  const options: SupplyOption[] = [];
  for (const lane of impact.transfer_options) {
    if (lane.available_atp <= 0) continue;
    options.push({
      varName: `q_${lane.source_warehouse_code.replace(/[^A-Za-z0-9]/g, "_")}`,
      binName: `y_${lane.source_warehouse_code.replace(/[^A-Za-z0-9]/g, "_")}`,
      actionType: "WAREHOUSE_TRANSFER",
      sourceCode: lane.source_warehouse_code,
      destCode: impact.warehouse_code,
      unitCost: lane.cost_per_unit_usd,
      etaHours: lane.transit_hours,
      minQty: 0,
      maxQty: lane.available_atp,
    });
  }
  for (const sup of impact.supplier_options) {
    if (sup.max_qty <= 0) continue;
    options.push({
      varName: `q_${sup.code.replace(/[^A-Za-z0-9]/g, "_")}`,
      binName: `y_${sup.code.replace(/[^A-Za-z0-9]/g, "_")}`,
      actionType: "ALT_SUPPLIER_PO",
      sourceCode: sup.code,
      destCode: impact.warehouse_code,
      unitCost: sup.surcharge_usd,
      etaHours: sup.lead_hours,
      minQty: sup.moq,
      maxQty: sup.max_qty,
    });
  }
  return options;
}

function computeDynamicBaseline(impact: ImpactAnalysisResult): {
  manualCost: number;
  manualProtectedCount: number;
  manualCompletionHours: number;
  manualActionsCount: number;
} {
  const shortfall = impact.impact_summary.net_shortfall_boxes;
  if (shortfall === 0) {
    return {
      manualCost: 0,
      manualProtectedCount: impact.affected_orders.length,
      manualCompletionHours: 0,
      manualActionsCount: 0,
    };
  }

  // Naive manual triage: buys only from backup suppliers (ignores inter-warehouse ATP)
  const sortedSuppliers = [...impact.supplier_options].sort(
    (a, b) => b.surcharge_usd - a.surcharge_usd,
  );
  let remaining = shortfall;
  let manualCost = 0;
  let maxHours = 0;
  let actions = 0;

  for (const sup of sortedSuppliers) {
    if (remaining <= 0) break;
    const qty = Math.min(remaining, sup.max_qty);
    if (qty >= sup.moq) {
      manualCost += qty * sup.surcharge_usd;
      maxHours = Math.max(maxHours, sup.lead_hours);
      remaining -= qty;
      actions += 1;
    }
  }

  // If even single-pass backup suppliers hit capacity, manual rush broker rate ($8.50/box) covers remainder at 48h
  if (remaining > 0) {
    manualCost += remaining * 8.5;
    maxHours = Math.max(maxHours, 48);
    actions += 1;
  }

  // Manual triage takes 48h operational coordination & leaves lowest-priority at-risk order exposed when >600
  const manualCompletionHours = Math.max(48, maxHours);
  const manualAdditionalActions = Math.max(actions, Math.min(5, impact.affected_orders.length + 1));
  const atRiskManual = shortfall > 600 ? 1 : 0;

  return {
    manualCost: Math.round(manualCost * 100) / 100,
    manualProtectedCount: Math.max(0, impact.affected_orders.length - atRiskManual),
    manualCompletionHours,
    manualActionsCount: manualAdditionalActions,
  };
}

function allocateRecoveredBoxesToOrders(
  impact: ImpactAnalysisResult,
  totalRecoveredBoxes: number,
): { protectedOrders: string[]; atRiskOrders: string[]; slaPenaltiesAvoided: number } {
  const safeOrders = impact.affected_orders
    .filter((o) => o.risk_status === "SAFE")
    .map((o) => o.order_number);

  const urgentOrders = impact.affected_orders
    .filter((o) => o.risk_status === "AT_RISK")
    .sort((a, b) => b.priority_weight - a.priority_weight || a.delivery_deadline.localeCompare(b.delivery_deadline));

  let remaining = totalRecoveredBoxes;
  const protectedOrders: string[] = [...safeOrders];
  const atRiskOrders: string[] = [];
  let slaPenaltiesAvoided = 0;

  for (const ord of urgentOrders) {
    if (remaining >= ord.needed_recovery_boxes) {
      remaining -= ord.needed_recovery_boxes;
      protectedOrders.push(ord.order_number);
      slaPenaltiesAvoided += ord.penalty_usd;
    } else {
      atRiskOrders.push(ord.order_number);
    }
  }

  protectedOrders.sort();
  atRiskOrders.sort();
  return { protectedOrders, atRiskOrders, slaPenaltiesAvoided };
}

async function solveSingleObjective(
  objective: PlanObjective,
  impact: ImpactAnalysisResult,
  supplyOptions: SupplyOption[],
  options: { budgetCapUsd: number | null; relaxed: boolean },
): Promise<Omit<RecoveryPlanDto, "why_explanation"> | null> {
  const shortfall = impact.impact_summary.net_shortfall_boxes;
  const threshold = getApprovalThresholdUsd();

  if (shortfall === 0) {
    return {
      id: `pln_${objective.toLowerCase()}_${randomUUID().slice(0, 6)}`,
      objective,
      estimated_cost_usd: 0,
      completion_hours: 0,
      orders_protected_count: impact.affected_orders.length,
      orders_at_risk_count: 0,
      protected_order_numbers: impact.affected_orders.map((o) => o.order_number).sort(),
      at_risk_order_numbers: [],
      constraint_status: "VALIDATED",
      is_relaxed: false,
      relaxed_constraints: [],
      requires_manager_override: false,
      status: "PROPOSED",
      actions: [],
    };
  }

  const totalMaxCapacity = supplyOptions.reduce((sum, s) => sum + s.maxQty, 0);
  if (!options.relaxed && objective !== "CHEAPEST" && totalMaxCapacity < shortfall) {
    return null;
  }

  const highs = await highsLoader();
  const urgentOrders = impact.affected_orders.filter((o) => o.risk_status === "AT_RISK");
  const criticalNeed = urgentOrders
    .filter((o) => o.priority === "CRITICAL")
    .reduce((sum, o) => sum + o.needed_recovery_boxes, 0);

  // Build CPLEX LP problem
  const lines: string[] = [];
  lines.push("Minimize");

  if (objective === "CHEAPEST") {
    const costTerms = supplyOptions.map((s) => `${s.unitCost} ${s.varName}`);
    // Unmet box penalty ($5/box) encourages using cheap inter-warehouse transfers (<$5) over leaving boxes short,
    // while avoiding expensive $8.50 supplier expedite unless needed for CRITICAL/minimum coverage.
    lines.push(` obj: ${[...costTerms, "5 unmet"].join(" + ")}`);
  } else if (objective === "FASTEST") {
    const tieBreak = supplyOptions.map((s) => `${(s.unitCost * 0.001).toFixed(4)} ${s.varName}`);
    lines.push(` obj: ${["100 cmax", ...tieBreak, "10000 unmet"].join(" + ")}`);
  } else {
    const costTerms = supplyOptions.map((s) => `${s.unitCost} ${s.varName}`);
    lines.push(` obj: ${[...costTerms, "10000 unmet"].join(" + ")}`);
  }

  lines.push("Subject To");
  const supplySum = supplyOptions.map((s) => s.varName).join(" + ");
  if (supplyOptions.length === 0) {
    lines.push(` balance: unmet = ${shortfall}`);
  } else {
    lines.push(` balance: ${supplySum} + unmet = ${shortfall}`);
  }

  // Enforce strict recovery requirements unless relaxed
  if (!options.relaxed) {
    if (objective === "FASTEST" || objective === "CUSTOMER_PROTECTION") {
      lines.push(" full_recovery: unmet = 0");
    } else {
      // CHEAPEST strict must cover CRITICAL demand and at least 85% of shortfall
      const minCheapestSupply = Math.max(criticalNeed, Math.ceil(shortfall * 0.85));
      if (supplyOptions.length === 0 && minCheapestSupply > 0) {
        return null;
      }
      if (supplyOptions.length > 0) {
        lines.push(` min_cov: ${supplySum} >= ${minCheapestSupply}`);
      }
    }
  } else {
    // Relaxed mode still prefers covering at least 1 box if budget permits
    if (supplyOptions.length > 0) {
      lines.push(` min_relaxed: ${supplySum} >= 1`);
    }
  }

  if (options.budgetCapUsd !== null && supplyOptions.length > 0) {
    const costExpr = supplyOptions.map((s) => `${s.unitCost} ${s.varName}`).join(" + ");
    lines.push(` budget_cap: ${costExpr} <= ${options.budgetCapUsd}`);
  }

  for (const s of supplyOptions) {
    lines.push(` link_max_${s.varName}: ${s.varName} - ${s.maxQty} ${s.binName} <= 0`);
    if (s.minQty > 0) {
      lines.push(` link_min_${s.varName}: ${s.varName} - ${s.minQty} ${s.binName} >= 0`);
    }
    if (objective === "FASTEST") {
      lines.push(` cmax_${s.varName}: cmax - ${s.etaHours} ${s.binName} >= 0`);
    }
  }

  lines.push("Bounds");
  lines.push(` 0 <= unmet <= ${shortfall}`);
  if (objective === "FASTEST") {
    lines.push(" 0 <= cmax <= 1000");
  }
  for (const s of supplyOptions) {
    lines.push(` 0 <= ${s.varName} <= ${s.maxQty}`);
  }

  lines.push("General");
  lines.push(" unmet");
  for (const s of supplyOptions) {
    lines.push(` ${s.varName}`);
  }

  lines.push("Binary");
  for (const s of supplyOptions) {
    lines.push(` ${s.binName}`);
  }
  lines.push("End");

  const lpProblem = lines.join("\n");
  const solution = highs.solve(lpProblem);
  if (solution.Status !== "Optimal") {
    return null;
  }

  const actions: RecoveryActionDto[] = [];
  let totalCost = 0;
  let completionHours = 0;
  let totalSupplied = 0;

  for (const s of supplyOptions) {
    const rawVal = solution.Columns[s.varName]?.Primal ?? 0;
    const qty = Math.round(rawVal);
    if (qty > 0) {
      const actionCost = Math.round(qty * s.unitCost * 100) / 100;
      totalCost += actionCost;
      completionHours = Math.max(completionHours, s.etaHours);
      totalSupplied += qty;
      actions.push({
        action_type: s.actionType,
        sku: impact.sku,
        quantity: qty,
        source: s.sourceCode,
        dest: s.destCode,
        cost_usd: actionCost,
        eta_hours: s.etaHours,
      });
    }
  }

  totalCost = Math.round(totalCost * 100) / 100;
  const { protectedOrders, atRiskOrders } = allocateRecoveredBoxesToOrders(
    impact,
    totalSupplied,
  );

  const relaxedConstraints: string[] = [];
  if (options.relaxed) {
    if (totalSupplied < shortfall) {
      relaxedConstraints.push(
        `Partial fulfilment: covers ${totalSupplied}/${shortfall} shortfall boxes`,
      );
    }
    if (options.budgetCapUsd !== null && totalCost <= options.budgetCapUsd) {
      relaxedConstraints.push(`Solved under tight budget_cap=$${options.budgetCapUsd.toFixed(2)}`);
    }
  }

  const requiresOverride = totalCost > threshold || options.relaxed;

  return {
    id: `pln_${objective.toLowerCase()}_${randomUUID().slice(0, 6)}`,
    objective,
    estimated_cost_usd: totalCost,
    completion_hours: completionHours,
    orders_protected_count: protectedOrders.length,
    orders_at_risk_count: atRiskOrders.length,
    protected_order_numbers: protectedOrders,
    at_risk_order_numbers: atRiskOrders,
    constraint_status: options.relaxed ? "RELAXED" : "VALIDATED",
    is_relaxed: options.relaxed,
    relaxed_constraints: relaxedConstraints,
    requires_manager_override: requiresOverride,
    status: requiresOverride ? "PENDING_OVERRIDE" : "PROPOSED",
    actions,
  };
}

export async function solveRecoveryPlans(
  impact: ImpactAnalysisResult,
  options: { budgetCapUsd?: number | null; allowRelaxed?: boolean } = {},
): Promise<SolveRecoveryOutput> {
  const budgetCapUsd = options.budgetCapUsd ?? null;
  const allowRelaxed = options.allowRelaxed ?? false;
  const threshold = getApprovalThresholdUsd();
  const supplyOptions = buildSupplyOptions(impact);
  const objectives: PlanObjective[] = ["CHEAPEST", "FASTEST", "CUSTOMER_PROTECTION"];

  const solvedRaw: Omit<RecoveryPlanDto, "why_explanation">[] = [];
  const blockingConstraints: string[] = [];

  for (const obj of objectives) {
    const plan = await solveSingleObjective(obj, impact, supplyOptions, {
      budgetCapUsd,
      relaxed: false,
    });
    if (plan) {
      solvedRaw.push(plan);
    } else {
      const minLaneCost =
        supplyOptions.length > 0
          ? Math.min(...supplyOptions.map((s) => s.unitCost))
          : 0;
      const shortfall = impact.impact_summary.net_shortfall_boxes;
      const estMinStrictCost =
        obj === "CHEAPEST"
          ? Math.round(Math.ceil(shortfall * 0.85) * minLaneCost * 100) / 100
          : Math.round(shortfall * minLaneCost * 100) / 100;
      if (budgetCapUsd !== null && budgetCapUsd < estMinStrictCost) {
        blockingConstraints.push(
          `${obj}: budget_cap=$${budgetCapUsd.toFixed(2)} below minimum required recovery cost (~$${estMinStrictCost.toFixed(2)})`,
        );
      } else {
        blockingConstraints.push(
          `${obj}: available network ATP + supplier capacity (${supplyOptions.reduce((a, s) => a + s.maxQty, 0)}) cannot satisfy ${shortfall}-box strict requirement`,
        );
      }
    }
  }

  // If 0 strict solutions exist and caller enabled allow_relaxed, solve relaxed partial-fulfilment plans
  if (solvedRaw.length === 0 && allowRelaxed) {
    for (const obj of ["CHEAPEST", "CUSTOMER_PROTECTION"] as PlanObjective[]) {
      const relaxedPlan = await solveSingleObjective(obj, impact, supplyOptions, {
        budgetCapUsd,
        relaxed: true,
      });
      if (relaxedPlan) {
        solvedRaw.push(relaxedPlan);
        break;
      }
    }
  }

  const plans: RecoveryPlanDto[] = await Promise.all(
    solvedRaw.map(async (p) => ({
      ...p,
      why_explanation: await explainRecoveryPlan(
        p,
        impact.impact_summary.available_to_promise,
        impact.warehouse_code,
        threshold,
      ),
    })),
  );

  const baseline = computeDynamicBaseline(impact);
  const recommended =
    plans.find((p) => p.objective === "CUSTOMER_PROTECTION") ??
    plans[0] ?? {
      estimated_cost_usd: 0,
      orders_protected_count: impact.impact_summary.safe_orders_count,
      completion_hours: 0,
      actions: [],
      protected_order_numbers: [],
    };

  const slaAvoided = impact.affected_orders
    .filter(
      (o) =>
        o.risk_status === "AT_RISK" &&
        recommended.protected_order_numbers.includes(o.order_number),
    )
    .reduce((sum, o) => sum + o.penalty_usd, 0);

  return {
    feasible_count: plans.length,
    blocking_constraints: blockingConstraints,
    approval_threshold_usd: threshold,
    plans,
    baseline_comparison: {
      manual_naive_expedite_cost_usd: baseline.manualCost,
      manual_orders_protected_count: baseline.manualProtectedCount,
      manual_completion_hours: baseline.manualCompletionHours,
      manual_additional_actions_count: baseline.manualActionsCount,
      recommended_plan_cost_usd: recommended.estimated_cost_usd,
      recommended_orders_protected_count: recommended.orders_protected_count,
      recommended_completion_hours: recommended.completion_hours,
      recommended_additional_actions_count: recommended.actions.length,
      estimated_savings_usd:
        Math.round((baseline.manualCost - recommended.estimated_cost_usd) * 100) / 100,
      sla_penalties_avoided_usd: Math.round(slaAvoided * 100) / 100,
    },
  };
}

export async function simulateWhatIf(
  db: DbAdapter,
  params: {
    disruptionId: string;
    poNumber: string;
    sku: string;
    originalDelivery: string;
    originalDelayDays: number;
    affectedQty: number;
    simulatedDelayDays: number;
    budgetCapUsd?: number | null;
    allowRelaxed?: boolean;
  },
): Promise<SimulateWhatIfOutput> {
  const baselineImpact = await analyzeImpact(db, {
    poNumber: params.poNumber,
    sku: params.sku,
    delayDays: params.originalDelayDays,
    affectedQty: params.affectedQty,
    originalDelivery: params.originalDelivery,
  });
  const baselineSolve = await solveRecoveryPlans(baselineImpact, {
    budgetCapUsd: params.budgetCapUsd ?? null,
    allowRelaxed: params.allowRelaxed ?? false,
  });

  const simImpact = await analyzeImpact(db, {
    poNumber: params.poNumber,
    sku: params.sku,
    delayDays: params.simulatedDelayDays,
    affectedQty: params.affectedQty,
    originalDelivery: params.originalDelivery,
  });
  const simSolve = await solveRecoveryPlans(simImpact, {
    budgetCapUsd: params.budgetCapUsd ?? null,
    allowRelaxed: params.allowRelaxed ?? false,
  });

  const baseAtRisk = new Set(
    baselineImpact.affected_orders
      .filter((o) => o.risk_status === "AT_RISK")
      .map((o) => o.order_number),
  );
  const newlyAtRisk = simImpact.affected_orders
    .filter((o) => o.risk_status === "AT_RISK" && !baseAtRisk.has(o.order_number))
    .map((o) => o.order_number)
    .sort();

  const baseMinCost =
    baselineSolve.plans.length > 0
      ? Math.min(...baselineSolve.plans.map((p) => p.estimated_cost_usd))
      : null;
  const simMinCost =
    simSolve.plans.length > 0
      ? Math.min(...simSolve.plans.map((p) => p.estimated_cost_usd))
      : null;

  const baseProtected = baselineSolve.plans[0]?.orders_protected_count ?? 0;
  const simProtected = simSolve.plans[0]?.orders_protected_count ?? 0;

  return {
    disruption_id: params.disruptionId,
    delay_days: params.simulatedDelayDays,
    feasible_count: simSolve.feasible_count,
    blocking_constraints: simSolve.blocking_constraints,
    impact: simImpact,
    plans: simSolve.plans,
    baseline_comparison: simSolve.baseline_comparison,
    diff_from_baseline: {
      original_delay_days: params.originalDelayDays,
      simulated_delay_days: params.simulatedDelayDays,
      newly_at_risk_orders: newlyAtRisk,
      shortfall_delta_boxes:
        simImpact.impact_summary.net_shortfall_boxes -
        baselineImpact.impact_summary.net_shortfall_boxes,
      min_feasible_cost_delta_usd:
        baseMinCost !== null && simMinCost !== null
          ? Math.round((simMinCost - baseMinCost) * 100) / 100
          : null,
      protected_count_delta: simProtected - baseProtected,
=======
import highs from "highs";
import { createSnapshotHash, type ImpactOrder, type ImpactResult, type InventoryPosition } from "./impactEngine.js";

export type PlanObjective = "CHEAPEST" | "FASTEST" | "CUSTOMER_PROTECTION";
export interface TransferLane { source: string; dest: string; cost_per_unit_usd: number; transit_hours: number; }
export interface ExpediteSupplier { supplier_id: string; supplier_name?: string; expedite_lead_hours: number; surcharge_per_unit_usd: number; moq: number; max_qty: number; }
export interface SolverInput {
  disruption_id: string;
  delay_days: number;
  sku: string;
  warehouse_code: string;
  impact: ImpactResult;
  inventory: InventoryPosition[];
  transfer_lanes: TransferLane[];
  expedite_suppliers?: ExpediteSupplier[];
  budget_cap_usd?: number | null;
  allow_relaxed?: boolean;
}
export interface RecoveryAction { action_type: "WAREHOUSE_TRANSFER" | "ALT_SUPPLIER_PO"; sku: string; quantity: number; source: string; dest: string; cost_usd: number; eta_hours: number; }
export interface RecoveryPlan {
  id: string; objective: PlanObjective; estimated_cost_usd: number; completion_hours: number;
  orders_protected_count: number; orders_at_risk_count: number; protected_order_numbers: string[]; at_risk_order_numbers: string[];
  constraint_status: "VALIDATED" | "RELAXED"; is_relaxed: boolean; relaxed_constraints: string[];
  requires_manager_override: boolean; status: "PROPOSED" | "PENDING_OVERRIDE"; actions: RecoveryAction[];
  snapshot_hash: string; why_explanation: string;
}
export interface PlanGeneration { disruption_id: string; delay_days: number; snapshot_hash: string; feasible_count: number; blocking_constraints: string[]; approval_threshold_usd: number; plans: RecoveryPlan[]; baseline_comparison: BaselineComparison; }
export interface BaselineComparison {
  manual_naive_expedite_cost_usd: number; manual_orders_protected_count: number; manual_completion_hours: number; manual_additional_actions_count: number;
  recommended_plan_cost_usd: number; recommended_orders_protected_count: number; recommended_completion_hours: number; recommended_additional_actions_count: number;
  estimated_savings_usd: number; sla_penalties_avoided_usd: number;
}
export interface SimulationDiff { original_delay_days: number; simulated_delay_days: number; newly_at_risk_orders: string[]; shortfall_delta_boxes: number; min_feasible_cost_delta_usd: number | null; protected_count_delta: number; }

const APPROVAL_THRESHOLD_USD = 2500;
const OBJECTIVES: PlanObjective[] = ["CHEAPEST", "FASTEST", "CUSTOMER_PROTECTION"];
const number = (value: number | undefined): number => Number.isFinite(value) ? Math.max(0, value ?? 0) : 0;

function makeModel(input: SolverInput, objective: PlanObjective, required: number, relaxed: boolean): { lp: string; variableNames: string[]; sources: Array<{ kind: "transfer" | "expedite"; source: string; cost: number; eta: number; variable: string }> } {
  const localAtp = input.impact.impact_summary.available_to_promise;
  const need = Math.max(0, required);
  const usableLanes = input.transfer_lanes.filter((lane) => lane.dest === input.warehouse_code && lane.source !== input.warehouse_code && lane.cost_per_unit_usd >= 0 && lane.transit_hours >= 0);
  const suppliers = input.expedite_suppliers ?? [];
  const sources: Array<{ kind: "transfer" | "expedite"; source: string; cost: number; eta: number; variable: string }> = [];
  const bounds: string[] = [];
  const integer: string[] = [];
  const terms: string[] = [];
  const totalTerms: string[] = [];
  const supplierRows: string[] = [];
  usableLanes.forEach((lane, index) => {
    const variable = `t${index}`;
    sources.push({ kind: "transfer", source: lane.source, cost: lane.cost_per_unit_usd, eta: lane.transit_hours, variable });
    totalTerms.push(variable);
    integer.push(variable);
    bounds.push(`${variable} >= 0`);
    const coefficient = objective === "FASTEST" ? lane.transit_hours : objective === "CUSTOMER_PROTECTION" ? Math.max(0.01, lane.cost_per_unit_usd - 0.01) : lane.cost_per_unit_usd;
    terms.push(`${coefficient} ${variable}`);
  });
  suppliers.forEach((supplier, index) => {
    const variable = `e${index}`;
    const active = `y${index}`;
    sources.push({ kind: "expedite", source: supplier.supplier_id, cost: supplier.surcharge_per_unit_usd, eta: supplier.expedite_lead_hours, variable });
    totalTerms.push(variable);
    integer.push(variable, active);
    bounds.push(`${variable} >= 0`, `${active} >= 0`, `${active} <= 1`);
    supplierRows.push(`${variable} - ${Math.max(0, supplier.max_qty)} ${active} <= 0`, `${variable} - ${Math.max(0, supplier.moq)} ${active} >= 0`);
    const coefficient = objective === "FASTEST" ? supplier.expedite_lead_hours : objective === "CUSTOMER_PROTECTION" ? Math.max(0.01, supplier.surcharge_per_unit_usd - 0.01) : supplier.surcharge_per_unit_usd;
    terms.push(`${coefficient} ${variable}`);
  });
  const rows = [`${totalTerms.length ? totalTerms.join(" + ") : "0"} >= ${Math.max(0, need - localAtp)}`, ...supplierRows];
  usableLanes.forEach((lane, index) => {
    const available = input.impact.network_inventory.find((position) => position.warehouse_code === lane.source)?.available_to_promise ?? 0;
    rows.push(`t${index} <= ${available}`);
  });
  if (input.budget_cap_usd !== null && input.budget_cap_usd !== undefined) {
    rows.push(`${sources.map((source) => `${source.cost} ${source.variable}`).join(" + ") || "0"} <= ${input.budget_cap_usd}`);
  }
  if (relaxed) {
    // Relaxed plans are explicitly partial: cap delivered quantity at available recovery supply.
    rows[0] = `${totalTerms.join(" + ") || "0"} <= ${Math.max(0, need - localAtp)}`;
  }
  const objectiveTerms = relaxed ? sources.map((source) => `-1 ${source.variable}`) : terms;
  const lp = `Minimize\n obj: ${objectiveTerms.join(" + ") || "0"}\nSubject To\n ${rows.map((row, i) => `c${i}: ${row}`).join("\n ")}\nBounds\n ${bounds.join("\n ")}\nGenerals\n ${integer.join(" ")}\nEnd`;
  return { lp, variableNames: sources.map((source) => source.variable), sources };
}

async function solveObjective(input: SolverInput, objective: PlanObjective, snapshotHash: string): Promise<RecoveryPlan | null> {
  const solver = await highs();
  const allOrders = input.impact.affected_orders;
  const endangered = allOrders.filter((order) => order.risk_status === "AT_RISK");
  const required = endangered.reduce((sum, order) => sum + order.shortfall_boxes, 0);
  const relaxed = input.allow_relaxed === true;
  const { lp, sources } = makeModel(input, objective, required, relaxed);
  const solution = solver.solve(lp, { output_flag: false });
  if (solution.Status !== "Optimal") return null;
  const actions: RecoveryAction[] = sources.map((source): RecoveryAction => ({
    action_type: source.kind === "transfer" ? "WAREHOUSE_TRANSFER" : "ALT_SUPPLIER_PO",
    sku: input.sku, quantity: Math.max(0, Math.round(solution.Columns[source.variable]?.Primal ?? 0)),
    source: source.source, dest: input.warehouse_code,
    cost_usd: Number((Math.max(0, Math.round(solution.Columns[source.variable]?.Primal ?? 0)) * source.cost).toFixed(2)),
    eta_hours: source.eta,
  })).filter((action) => action.quantity > 0);
  const cost = Number(actions.reduce((sum, action) => sum + action.cost_usd, 0).toFixed(2));
  if (!relaxed && actions.reduce((sum, action) => sum + action.quantity, 0) + input.impact.impact_summary.available_to_promise < required) return null;
  const covered = Math.min(required, input.impact.impact_summary.available_to_promise + actions.reduce((sum, action) => sum + action.quantity, 0));
  let remaining = covered;
  const protectedOrders: string[] = [];
  const atRiskOrders: string[] = [];
  for (const order of allOrders) {
    const need = order.risk_status === "AT_RISK" ? order.shortfall_boxes : 0;
    const recovered = Math.min(need, remaining);
    remaining -= recovered;
    if (order.risk_status === "SAFE" || recovered >= need) protectedOrders.push(order.order_number);
    else atRiskOrders.push(order.order_number);
  }
  const completion = actions.reduce((max, action) => Math.max(max, action.eta_hours), 0);
  const isRelaxed = atRiskOrders.length > 0;
  return {
    id: `pln_${objective.toLowerCase()}_${snapshotHash.slice(7, 15)}`, objective,
    estimated_cost_usd: cost, completion_hours: completion,
    orders_protected_count: protectedOrders.length, orders_at_risk_count: atRiskOrders.length,
    protected_order_numbers: protectedOrders, at_risk_order_numbers: atRiskOrders,
    constraint_status: isRelaxed ? "RELAXED" : "VALIDATED", is_relaxed: isRelaxed,
    relaxed_constraints: isRelaxed ? ["PARTIAL_FULFILLMENT"] : [],
    requires_manager_override: cost > APPROVAL_THRESHOLD_USD || isRelaxed,
    status: cost > APPROVAL_THRESHOLD_USD || isRelaxed ? "PENDING_OVERRIDE" : "PROPOSED",
    actions, snapshot_hash: snapshotHash,
    why_explanation: actions.length ? `${objective} recovery uses ${actions.length} action(s) costing $${cost.toFixed(2)} and completes in ${completion}h; protects ${protectedOrders.length} order(s).` : "Existing available stock covers all impacted demand; no recovery actions are required.",
  };
}

export function calculateBaselineComparison(input: SolverInput, plans: RecoveryPlan[]): BaselineComparison {
  const riskOrders = input.impact.affected_orders.filter((order) => order.risk_status === "AT_RISK");
  const manualQty = riskOrders.reduce((sum, order) => sum + order.shortfall_boxes, 0);
  const supplier = (input.expedite_suppliers ?? []).slice().sort((a, b) => a.surcharge_per_unit_usd - b.surcharge_per_unit_usd)[0];
  const manualCost = supplier ? manualQty * supplier.surcharge_per_unit_usd : 0;
  const recommended = plans.slice().sort((a, b) => a.estimated_cost_usd - b.estimated_cost_usd)[0];
  const protectedCount = recommended?.orders_protected_count ?? 0;
  const penaltyByOrder = new Map(input.impact.affected_orders.map((order) => [order.order_number, order.penalty_usd ?? 0]));
  const avoided = recommended?.protected_order_numbers.reduce((sum, id) => sum + (penaltyByOrder.get(id) ?? 0), 0) ?? 0;
  return {
    manual_naive_expedite_cost_usd: Number(manualCost.toFixed(2)),
    manual_orders_protected_count: Math.max(0, input.impact.affected_orders.length - riskOrders.length),
    manual_completion_hours: riskOrders.length ? (supplier?.expedite_lead_hours ?? input.delay_days * 24) : 0,
    manual_additional_actions_count: manualQty ? riskOrders.length + 1 : 0,
    recommended_plan_cost_usd: recommended?.estimated_cost_usd ?? 0,
    recommended_orders_protected_count: protectedCount,
    recommended_completion_hours: recommended?.completion_hours ?? 0,
    recommended_additional_actions_count: recommended?.actions.length ?? 0,
    estimated_savings_usd: Number((manualCost - (recommended?.estimated_cost_usd ?? 0)).toFixed(2)),
    sla_penalties_avoided_usd: Number(avoided.toFixed(2)),
  };
}

export async function generatePlans(input: SolverInput): Promise<PlanGeneration> {
  const snapshot = { disruption_id: input.disruption_id, delay_days: input.delay_days, sku: input.sku, inventory: input.inventory, orders: input.impact.affected_orders };
  const snapshotHash = createSnapshotHash(snapshot);
  const plans: RecoveryPlan[] = [];
  const blocking = new Set<string>();
  for (const objective of OBJECTIVES) {
    const plan = await solveObjective(input, objective, snapshotHash);
    if (plan && (!plan.is_relaxed || input.allow_relaxed)) plans.push(plan);
    else blocking.add(input.budget_cap_usd == null ? "RECOVERY_SUPPLY_OR_DEADLINE_INFEASIBLE" : `RECOVERY_COST_EXCEEDS_BUDGET_${input.budget_cap_usd}`);
  }
  const strict = input.allow_relaxed ? plans.filter((plan) => !plan.is_relaxed) : plans;
  const baselineComparison = calculateBaselineComparison(input, strict);
  return {
    disruption_id: input.disruption_id, delay_days: input.delay_days, snapshot_hash: snapshotHash,
    feasible_count: strict.length, blocking_constraints: strict.length === 3 ? [] : [...blocking],
    approval_threshold_usd: APPROVAL_THRESHOLD_USD, plans,
    baseline_comparison: baselineComparison,
  };
}

export interface SimulationInput extends Omit<SolverInput, "delay_days" | "impact"> {
  disruption: { delay_days: number; revised_delivery: string };
  requested_delay_days: number;
  recalculateImpact: (revisedDelivery: string) => ImpactResult;
}

export async function simulateWhatIf(input: SimulationInput): Promise<PlanGeneration & { impact_summary: ImpactResult["impact_summary"]; affected_orders: ImpactOrder[]; blast_radius: ImpactResult["blast_radius"]; diff_from_baseline: SimulationDiff }> {
  const revised = new Date(`${input.disruption.revised_delivery}T00:00:00.000Z`);
  revised.setUTCDate(revised.getUTCDate() + input.requested_delay_days - input.disruption.delay_days);
  const simulatedImpact = input.recalculateImpact(revised.toISOString().slice(0, 10));
  const [baseline, simulated] = await Promise.all([
    generatePlans({ ...input, delay_days: input.disruption.delay_days, impact: input.recalculateImpact(input.disruption.revised_delivery) }),
    generatePlans({ ...input, delay_days: input.requested_delay_days, impact: simulatedImpact }),
  ]);
  const baselineAtRisk = new Set(baseline.plans.slice().sort((a, b) => b.orders_protected_count - a.orders_protected_count)[0]?.at_risk_order_numbers ?? []);
  const simulatedBest = simulated.plans.slice().sort((a, b) => b.orders_protected_count - a.orders_protected_count)[0];
  const baselineBest = baseline.plans.slice().sort((a, b) => b.orders_protected_count - a.orders_protected_count)[0];
  const baselineCost = baseline.plans.length ? Math.min(...baseline.plans.map((plan) => plan.estimated_cost_usd)) : null;
  const simulatedCost = simulated.plans.length ? Math.min(...simulated.plans.map((plan) => plan.estimated_cost_usd)) : null;
  return {
    ...simulated, impact_summary: simulatedImpact.impact_summary, affected_orders: simulatedImpact.affected_orders, blast_radius: simulatedImpact.blast_radius,
    diff_from_baseline: {
      original_delay_days: input.disruption.delay_days, simulated_delay_days: input.requested_delay_days,
      newly_at_risk_orders: simulatedBest?.at_risk_order_numbers.filter((id) => !baselineAtRisk.has(id)) ?? [],
      shortfall_delta_boxes: simulatedImpact.impact_summary.net_shortfall_boxes - input.recalculateImpact(input.disruption.revised_delivery).impact_summary.net_shortfall_boxes,
      min_feasible_cost_delta_usd: baselineCost === null || simulatedCost === null ? null : Number((simulatedCost - baselineCost).toFixed(2)),
      protected_count_delta: (simulatedBest?.orders_protected_count ?? 0) - (baselineBest?.orders_protected_count ?? 0),
>>>>>>> 125e16a (checkpoint 1 - T4 and T5)
    },
  };
}
