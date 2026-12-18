import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { NormalizedApiError } from "@/api/client";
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
  const {
    disruption,
    plansResult,
    setPlansResult,
    selectedPlan,
    setSelectedPlanId,
    simulationResult,
    setSimulationResult,
  } = useIncidentContext();

  const [budgetCap, setBudgetCap] = useState("");
  const [allowRelaxed, setAllowRelaxed] = useState(false);
  const [simDelay, setSimDelay] = useState(disruption?.delay_days ?? 5);
  const [simBudget, setSimBudget] = useState(3000);
  const [isSimulating, setIsSimulating] = useState(false);
  const [inspectedPlan, setInspectedPlan] = useState<RecoveryPlan | null>(null);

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

  const handleRunWhatIf = async () => {
    if (!disruption) return;
    setIsSimulating(true);
    try {
      const res = await simulateDisruption(disruption.id, {
        delay_days: simDelay,
        budget_cap_usd: simBudget,
        allow_relaxed: allowRelaxed,
      });
      setSimulationResult(res);
      notify({
        tone: "info",
        title: `Simulated ${simDelay}d Delay`,
        description: `Shortfall delta: ${res.diff_from_baseline.shortfall_delta_boxes} boxes`,
      });
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Simulation failed.";
      notify({ tone: "error", title: "What-If Failed", description: msg });
    } finally {
      setIsSimulating(false);
    }
  };

  return (
    <div className="flex max-w-[1200px] flex-col gap-6">
      <IncidentSubNav />

      {/* Solver Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[#2D2929] bg-[#1B1919] px-6 py-4">
        <div>
          <h2 className="font-headline text-lg font-semibold text-[#FAF7F7]">
            Recovery Planning
          </h2>
          <p className="text-xs text-[#B2ACAD]">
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
          <label className="flex items-center gap-1.5 text-xs text-[#B2ACAD]">
            <input
              type="checkbox"
              checked={allowRelaxed}
              onChange={(e) => setAllowRelaxed(e.target.checked)}
              className="accent-[#FF4571]"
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
                    ? "border-[#FF4571] bg-[#461921]/35"
                    : "border-[#2D2929] bg-[#1B1919] hover:bg-[#232020]",
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-headline text-base font-semibold text-[#FAF7F7]">
                    {plan.objective.replace("_", " ")} Strategy
                  </h3>
                  <StatusPill
                    label={plan.constraint_status}
                    tone={plan.is_relaxed ? "warning" : "success"}
                    showDot={false}
                  />
                </div>
                <p className="mt-3 font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                  {formatUsd(plan.estimated_cost_usd)}
                </p>
                <p className="mt-1 text-xs text-[#B2ACAD]">
                  {plan.completion_hours}h completion · {plan.orders_protected_count} protected /{" "}
                  {plan.orders_at_risk_count} at risk
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-[#2D2929] pt-3">
                  <span className="font-mono text-[11px] text-[#8A8384]">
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
        <div className="rounded-[8px] border border-[#2D2929] bg-[#1B1919] p-6 text-xs text-[#B2ACAD]">
          Click <strong className="text-[#FAF7F7]">Generate Recovery Plans</strong> to solve up to 3 MILP strategies for{" "}
          <span className="font-mono text-[#28D5D1]">{disruption?.po_number ?? "the active disruption"}</span>.
        </div>
      )}

      {/* What-If Simulation */}
      <section className="rounded-[8px] border border-[#2D2929] bg-[#1B1919] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-headline text-base font-semibold text-[#FAF7F7]">
              What-If Simulation
            </h3>
            <p className="text-xs text-[#B2ACAD]">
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
            <span className="font-medium text-[#FAF7F7]">Delay Duration ({simDelay} days)</span>
            <input
              type="range"
              min={2}
              max={14}
              value={simDelay}
              onChange={(e) => setSimDelay(Number(e.target.value))}
              className="accent-[#FF4571]"
            />
          </label>
          <label className="flex flex-col gap-2 text-xs">
            <span className="font-medium text-[#FAF7F7]">
              Budget Cap ({formatUsd(simBudget)})
            </span>
            <input
              type="range"
              min={500}
              max={10000}
              step={250}
              value={simBudget}
              onChange={(e) => setSimBudget(Number(e.target.value))}
              className="accent-[#28D5D1]"
            />
          </label>
        </div>

        {simulationResult && (
          <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#2D2929] pt-4 text-xs sm:grid-cols-3">
            <div className="rounded-[4px] bg-[#232020] p-3">
              <span className="text-[#8A8384]">Shortfall Delta</span>
              <p className="font-mono text-base font-semibold text-[#FFC047]">
                {simulationResult.diff_from_baseline.shortfall_delta_boxes >= 0 ? "+" : ""}
                {simulationResult.diff_from_baseline.shortfall_delta_boxes} boxes
              </p>
            </div>
            <div className="rounded-[4px] bg-[#232020] p-3">
              <span className="text-[#8A8384]">Min Cost Delta</span>
              <p className="font-mono text-base font-semibold text-[#FAF7F7]">
                {formatUsd(simulationResult.diff_from_baseline.min_feasible_cost_delta_usd)}
              </p>
            </div>
            <div className="rounded-[4px] bg-[#232020] p-3">
              <span className="text-[#8A8384]">Newly At-Risk Orders</span>
              <p className="font-mono text-base font-semibold text-[#FF676F]">
                {simulationResult.diff_from_baseline.newly_at_risk_orders.join(", ") || "None"}
              </p>
            </div>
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
