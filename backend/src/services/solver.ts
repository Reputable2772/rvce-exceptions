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

export function computeDynamicBaseline(impact: ImpactAnalysisResult): {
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
    },
  };
}
