import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { NormalizedApiError } from "@/api/client";
import { useOverviewQuery } from "@/api/overview";
import { simulateDisruption, useGeneratePlansMutation } from "@/api/plans";
import type { RecoveryPlan } from "@/api/types";
import { WhyPlanDrawer } from "@/components/command-center/WhyPlanDrawer";
import { IncidentSubNav } from "@/components/incidents/IncidentSubNav";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";
import { formatUsd } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export function RecoveryPlanningPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const generateMutation = useGeneratePlansMutation();
  const { data: overview } = useOverviewQuery();
  const {
    disruption: contextDisruption,
    plansResult,
    setPlansResult,
    selectedPlan,
    setSelectedPlanId,
    simulationResult,
    setSimulationResult,
  } = useIncidentContext();
  const disruption = contextDisruption ?? overview?.active_disruptions?.[0] ?? null;

  const [budgetCap, setBudgetCap] = useState("");
  const [allowRelaxed, setAllowRelaxed] = useState(false);
  const [simDelay, setSimDelay] = useState(disruption?.delay_days ?? 5);
  const [simBudget, setSimBudget] = useState(3000);
  const [isSimulating, setIsSimulating] = useState(false);
  const [inspectedPlan, setInspectedPlan] = useState<RecoveryPlan | null>(null);
  const debounceRef = useRef<number | null>(null);

  useEffect(() => {
    if (disruption?.delay_days != null) {
      setSimDelay(disruption.delay_days);
    }
  }, [disruption?.id, disruption?.delay_days]);

  const handleGenerate = async () => {
    if (!disruption) return;
    const cap = budgetCap.trim() === "" ? null : Number(budgetCap.trim());
    try {
      const res = await generateMutation.mutateAsync({
        disruptionId: disruption.id,
        payload: {
          budget_cap_usd: cap !== null && !Number.isNaN(cap) ? cap : null,
          allow_relaxed: allowRelaxed,
          include_baseline_comparison: true,
        },
      });
      setPlansResult(res);
      notify({
        tone: "success",
        title: `Generated ${res.plans.length} Feasible Plan(s)`,
        description: "Select a strategy below and proceed to Plan Approval.",
      });
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}`
          : "Plan generation failed.";
      notify({ tone: "error", title: "Solver Error", description: msg });
    }
  };

  const runSimulation = async (targetDelay: number, targetBudget: number, showToast = false) => {
    if (!disruption || disruption.status === "NEEDS_CONFIRMATION") return;
    setIsSimulating(true);
    try {
      const res = await simulateDisruption(disruption.id, {
        delay_days: targetDelay,
        budget_cap_usd: targetBudget,
        allow_relaxed: allowRelaxed,
      });
      setSimulationResult(res);
      if (showToast) {
        notify({
          tone: "info",
          title: `Simulated ${targetDelay}d Delay (Cap ${formatUsd(targetBudget)})`,
          description: `Shortfall delta: ${res.diff_from_baseline.shortfall_delta_boxes} boxes • ${res.feasible_count ?? res.plans.length} feasible plan(s)`,
        });
      }
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Simulation failed.";
      notify({ tone: "error", title: "What-If Failed", description: msg });
    } finally {
      setIsSimulating(false);
    }
  };

  const handleRunWhatIf = async () => {
    await runSimulation(simDelay, simBudget, true);
  };

  const scheduleAutoSimulate = (nextDelay: number, nextBudget: number) => {
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      void runSimulation(nextDelay, nextBudget, false);
    }, 250);
  };

  return (
    <div className="flex max-w-[1200px] flex-col gap-6">
      <IncidentSubNav />

      {/* Solver Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-4">
        <div>
          <h2 className="font-headline text-lg font-semibold text-[var(--text-primary)]">
            Recovery Planning
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            HiGHS MILP multi-objective optimization (CHEAPEST, FASTEST, CUSTOMER_PROTECTION). Only genuinely feasible plans are returned.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Input
            type="number"
            min={0}
            placeholder="Budget cap ($)"
            value={budgetCap}
            onChange={(e) => setBudgetCap(e.target.value)}
            className="h-8 w-36 text-xs"
          />
          <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={allowRelaxed}
              onChange={(e) => setAllowRelaxed(e.target.checked)}
              className="accent-[var(--brand-primary)]"
            />
            Allow relaxed
          </label>
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={() => void handleGenerate()}
            disabled={!disruption || generateMutation.isPending}
          >
            {generateMutation.isPending ? "Solving..." : "Generate Recovery Plans"}
          </Button>
        </div>
      </div>

      {/* 0-3 Strategy Cards */}
      {plansResult ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          {plansResult.plans.map((plan) => {
            const isSelected = selectedPlan?.id === plan.id;
            return (
              <article
                key={plan.id}
                onClick={() => setSelectedPlanId(plan.id)}
                className={cn(
                  "cursor-pointer rounded-[8px] border p-5 transition-colors",
                  isSelected
                    ? "border-[var(--brand-primary)] bg-[var(--brand-soft)]/35"
                    : "border-[var(--border-subtle)] bg-[var(--bg-card)] hover:bg-[var(--bg-elevated)]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-headline text-base font-semibold text-[var(--text-primary)]">
                    {plan.objective.replace("_", " ")} Strategy
                  </h3>
                  <StatusPill
                    label={plan.constraint_status}
                    tone={plan.is_relaxed ? "warning" : "success"}
                    showDot={false}
                  />
                </div>
                <p className="mt-3 font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                  {formatUsd(plan.estimated_cost_usd)}
                </p>
                <p className="mt-1 text-xs text-[var(--text-secondary)]">
                  {plan.completion_hours}h completion · {plan.orders_protected_count} protected /{" "}
                  {plan.orders_at_risk_count} at risk
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-[var(--border-subtle)] pt-3">
                  <span className="font-mono text-[11px] text-[var(--text-muted)]">
                    {plan.actions.length} action(s)
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={(e) => {
                      e.stopPropagation();
                      setInspectedPlan(plan);
                    }}
                  >
                    Why This Plan?
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 text-xs text-[var(--text-secondary)]">
          Click <strong className="text-[var(--text-primary)]">Generate Recovery Plans</strong> to solve up to 3 MILP strategies for{" "}
          <span className="font-mono text-[var(--brand-tertiary)]">{disruption?.po_number ?? "the active disruption"}</span>.
        </div>
      )}

      {/* What-If Simulation */}
      <section className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-headline text-base font-semibold text-[var(--text-primary)]">
              What-If Simulation
            </h3>
            <p className="text-xs text-[var(--text-secondary)]">
              Stateless live MILP solve without mutating database state.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void handleRunWhatIf()}
            disabled={!disruption || isSimulating}
          >
            {isSimulating ? "Simulating..." : "Run What-If Solve"}
          </Button>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-2">
          <label className="flex flex-col gap-2 text-xs">
            <span className="font-medium text-[var(--text-primary)]">Delay Duration ({simDelay} days)</span>
            <input
              type="range"
              min={2}
              max={14}
              value={simDelay}
              onChange={(e) => {
                const val = Number(e.target.value);
                setSimDelay(val);
                scheduleAutoSimulate(val, simBudget);
              }}
              className="accent-[var(--brand-primary)]"
            />
          </label>
          <label className="flex flex-col gap-2 text-xs">
            <span className="font-medium text-[var(--text-primary)]">
              Budget Cap ({formatUsd(simBudget)})
            </span>
            <input
              type="range"
              min={500}
              max={10000}
              step={250}
              value={simBudget}
              onChange={(e) => {
                const val = Number(e.target.value);
                setSimBudget(val);
                scheduleAutoSimulate(simDelay, val);
              }}
              className="accent-[var(--brand-tertiary)]"
            />
          </label>
        </div>

        {simulationResult && (
          <div className="mt-4 space-y-3 border-t border-[var(--border-subtle)] pt-4 text-xs">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
              <div className="rounded-[4px] bg-[var(--bg-elevated)] p-3">
                <span className="text-[var(--text-muted)]">Simulated Shortfall</span>
                <p className="font-mono text-base font-semibold text-[var(--text-primary)]">
                  {simulationResult.impact_summary.net_shortfall_boxes} boxes
                </p>
              </div>
              <div className="rounded-[4px] bg-[var(--bg-elevated)] p-3">
                <span className="text-[var(--text-muted)]">Shortfall Delta</span>
                <p className="font-mono text-base font-semibold text-[var(--status-warning)]">
                  {simulationResult.diff_from_baseline.shortfall_delta_boxes >= 0 ? "+" : ""}
                  {simulationResult.diff_from_baseline.shortfall_delta_boxes} boxes
                </p>
              </div>
              <div className="rounded-[4px] bg-[var(--bg-elevated)] p-3">
                <span className="text-[var(--text-muted)]">Min Cost Delta</span>
                <p className="font-mono text-base font-semibold text-[var(--text-primary)]">
                  {formatUsd(simulationResult.diff_from_baseline.min_feasible_cost_delta_usd)}
                </p>
              </div>
              <div className="rounded-[4px] bg-[var(--bg-elevated)] p-3">
                <span className="text-[var(--text-muted)]">Feasible Plans / At-Risk</span>
                <p className="font-mono text-base font-semibold text-[var(--status-danger)]">
                  {simulationResult.feasible_count ?? simulationResult.plans.length} plans •{" "}
                  {simulationResult.diff_from_baseline.newly_at_risk_orders.join(", ") || "0 newly at-risk"}
                </p>
              </div>
            </div>
            {(simulationResult.blocking_constraints?.length ?? 0) > 0 && (
              <div className="rounded-[4px] border border-[var(--status-warning)]/40 bg-[var(--bg-elevated)] p-3 text-[11px] text-[var(--status-warning)]">
                <strong>Blocking Constraints:</strong> {simulationResult.blocking_constraints?.join(" | ")}
              </div>
            )}
          </div>
        )}
      </section>

      <div className="flex justify-end">
        <Button
          type="button"
          variant="primary"
          disabled={!selectedPlan}
          onClick={() => navigate("/incidents/approval")}
        >
          <Link to="/incidents/approval">Proceed to Plan Approval</Link>
        </Button>
      </div>

      <WhyPlanDrawer
        plan={inspectedPlan}
        approvalThresholdUsd={plansResult?.approval_threshold_usd ?? 2500}
        onClose={() => setInspectedPlan(null)}
      />
    </div>
  );
}
