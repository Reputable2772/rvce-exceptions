import { AlertTriangle, CheckCircle2, Clock, DollarSign, Info, Layers, ShieldAlert, Sparkles } from "lucide-react";
import { useEffect, useState } from "react";
import { isEndpointUnavailableError, NormalizedApiError } from "@/api/client";
import { useGeneratePlansMutation } from "@/api/plans";
import type {
  DisruptionRecord,
  GeneratePlansResponse,
  PlanStatus,
  RecoveryPlan,
} from "@/api/types";
import { ExecutionLifecycleBar } from "@/components/command-center/ExecutionLifecycleBar";
import { RecoveryPlanScatterPlot } from "@/components/command-center/RecoveryPlanScatterPlot";
import { WhyPlanDrawer } from "@/components/command-center/WhyPlanDrawer";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatUsd } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface RecoveryPlansWorkspaceProps {
  disruption: DisruptionRecord | null;
  hasStaleInventory: boolean;
  onSelectReplanDisruption?: (replanId: string) => void;
  onPlansSnapshot?: (
    plans: GeneratePlansResponse | null,
    selectedPlan: RecoveryPlan | null,
  ) => void;
}

export function RecoveryPlansWorkspace({
  disruption,
  hasStaleInventory,
  onSelectReplanDisruption,
  onPlansSnapshot,
}: RecoveryPlansWorkspaceProps) {
  const { notify } = useToast();
  const generateMutation = useGeneratePlansMutation();

  const [budgetCapInput, setBudgetCapInput] = useState("");
  const [allowRelaxed, setAllowRelaxed] = useState(false);

  const [plansResult, setPlansResult] = useState<GeneratePlansResponse | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [inspectedPlan, setInspectedPlan] = useState<RecoveryPlan | null>(null);
  const [infeasibleDetails, setInfeasibleDetails] = useState<{
    message: string;
    blocking_constraints: string[];
  } | null>(null);
  const [endpointUnavailable, setEndpointUnavailable] = useState(false);

  useEffect(() => {
    setPlansResult(null);
    setSelectedPlanId(null);
    setInspectedPlan(null);
    setInfeasibleDetails(null);
    setEndpointUnavailable(false);
  }, [disruption?.id]);

  const isConfirmationPending =
    disruption?.status === "NEEDS_CONFIRMATION" || disruption?.requires_confirmation === true;
  const canGenerate = Boolean(disruption) && !isConfirmationPending;

  const handleGenerate = async (overrideRelaxed?: boolean) => {
    if (!disruption || isConfirmationPending) return;
    setInfeasibleDetails(null);
    setEndpointUnavailable(false);

    const parsedCap =
      budgetCapInput.trim() === "" ? null : Number(budgetCapInput.trim());
    const useRelaxed = overrideRelaxed ?? allowRelaxed;

    try {
      const res = await generateMutation.mutateAsync({
        disruptionId: disruption.id,
        payload: {
          budget_cap_usd: parsedCap !== null && !Number.isNaN(parsedCap) ? parsedCap : null,
          allow_relaxed: useRelaxed,
          include_baseline_comparison: true,
        },
      });
      setPlansResult(res);
      setSelectedPlanId(res.plans[0]?.id ?? null);

      if (res.feasible_count === 0 || res.plans.length === 0) {
        setInfeasibleDetails({
          message: "No strict recovery plans satisfy all active constraints.",
          blocking_constraints: res.blocking_constraints ?? [],
        });
        notify({
          tone: "warning",
          title: "0 Feasible Plans",
          description: "Review blocking constraints or enable relaxed alternatives.",
        });
      } else {
        notify({
          tone: "success",
          title: `Generated ${res.plans.length} Feasible Plan(s)`,
          description: "Compare cost, completion hours, and order protection below.",
        });
      }
    } catch (err) {
      if (isEndpointUnavailableError(err)) {
        setEndpointUnavailable(true);
        notify({
          tone: "warning",
          title: "Plan Generation Unavailable",
          description: "POST /api/v1/disruptions/{id}/plans/generate is not yet implemented.",
        });
        return;
      }
      if (err instanceof NormalizedApiError && err.code === "SOLVER_INFEASIBLE") {
        const blocking = Array.isArray(err.details?.blocking_constraints)
          ? (err.details.blocking_constraints as string[])
          : [];
        setPlansResult(null);
        setInfeasibleDetails({ message: err.message, blocking_constraints: blocking });
        notify({
          tone: "warning",
          title: "Solver Infeasible (422)",
          description: err.message,
        });
        return;
      }
      const msg =
        err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : "Failed to generate recovery plans.";
      notify({ tone: "error", title: "Plan Generation Failed", description: msg });
    }
  };

  const handlePlanStatusUpdated = (planId: string, nextStatus: PlanStatus) => {
    setPlansResult((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        plans: prev.plans.map((p) => (p.id === planId ? { ...p, status: nextStatus } : p)),
      };
    });
    setInspectedPlan((prev) =>
      prev && prev.id === planId ? { ...prev, status: nextStatus } : prev,
    );
  };

  const selectedPlan =
    plansResult?.plans.find((p) => p.id === selectedPlanId) ?? plansResult?.plans[0] ?? null;

  useEffect(() => {
    onPlansSnapshot?.(plansResult, selectedPlan);
  }, [plansResult, selectedPlan, onPlansSnapshot]);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#461921] text-[#FF4571]">
              <Layers className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Recovery Decision Arena</CardTitle>
            {plansResult && (
              <StatusPill
                label={`${plansResult.feasible_count} Feasible`}
                tone={plansResult.feasible_count > 0 ? "primary" : "warning"}
                showDot={false}
              />
            )}
          </div>
          <CardDescription>
            HiGHS MILP multi-objective optimization (CHEAPEST, FASTEST, CUSTOMER_PROTECTION). Only genuinely feasible plans are displayed.
          </CardDescription>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="w-36">
            <Input
              aria-label="Budget cap USD"
              type="number"
              min={0}
              step={100}
              placeholder="Budget cap ($)"
              value={budgetCapInput}
              onChange={(e) => setBudgetCapInput(e.target.value)}
              className="h-8 text-xs"
            />
          </div>
          <label className="flex items-center gap-1.5 text-[11px] font-medium text-[#B2ACAD] cursor-pointer">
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
            disabled={!canGenerate}
            isLoading={generateMutation.isPending}
            onClick={() => void handleGenerate()}
          >
            Generate Plans
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {!disruption && (
          <div className="py-8 text-center text-xs text-[#8A8384]">
            Ingest or select an active disruption first to run the HiGHS MILP recovery solver.
          </div>
        )}

        {disruption && isConfirmationPending && (
          <div className="flex items-center gap-2.5 rounded-xl border border-[#FFC047]/45 bg-[#FFC047]/10 px-4 py-3 text-xs text-[#B87414]">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Plan generation is blocked while disruption{" "}
              <span className="font-mono font-semibold">{disruption.id}</span> is in{" "}
              <strong>NEEDS_CONFIRMATION</strong>. Confirm the extracted fields in the left rail first.
            </span>
          </div>
        )}

        {generateMutation.isPending && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Skeleton className="h-52 w-full" />
            <Skeleton className="h-52 w-full" />
            <Skeleton className="h-52 w-full" />
          </div>
        )}

        {endpointUnavailable && (
          <EndpointUnavailableState
            endpoint="POST /api/v1/disruptions/{id}/plans/generate"
            title="Recovery Solver Endpoint Not Yet Available"
            description="Recovery plans and approval workflows will activate once POST /api/v1/disruptions/{id}/plans/generate is wired on the backend."
            isUnavailable
            onRetry={() => void handleGenerate()}
            isRetrying={generateMutation.isPending}
          />
        )}

        {infeasibleDetails && (
          <div
            role="alert"
            className="space-y-3 rounded-xl border border-[#FF676F]/40 bg-[#FF676F]/10 p-4 text-xs"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <p className="flex items-center gap-1.5 font-semibold text-[#FF676F]">
                  <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                  Solver Infeasible — 0 Strict Plans Available
                </p>
                <p className="text-[#FAF7F7]">{infeasibleDetails.message}</p>
              </div>
              {!allowRelaxed && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setAllowRelaxed(true);
                    void handleGenerate(true);
                  }}
                >
                  Retry with Relaxed Constraints
                </Button>
              )}
            </div>

            {infeasibleDetails.blocking_constraints.length > 0 && (
              <ul className="list-disc space-y-1 pl-5 font-mono text-[11px] text-[#FAF7F7]">
                {infeasibleDetails.blocking_constraints.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {plansResult && plansResult.plans.length > 0 && (
          <>
            <RecoveryPlanScatterPlot
              plans={plansResult.plans}
              selectedPlanId={selectedPlan?.id ?? null}
              onSelectPlan={setSelectedPlanId}
            />

            {plansResult.plans.length > 1 && (
              <div className="overflow-x-auto rounded-xl border border-[#2D2929] bg-[#232020]">
                <table className="w-full text-left text-[11px]">
                  <thead className="border-b border-[#2D2929] bg-[#232020]/60 text-[10px] font-semibold uppercase tracking-wider text-[#B2ACAD]">
                    <tr>
                      <th className="px-3 py-2">Strategy</th>
                      <th className="px-3 py-2">Est. Cost</th>
                      <th className="px-3 py-2">Speed</th>
                      <th className="px-3 py-2">Orders Protected</th>
                      <th className="px-3 py-2">At Risk</th>
                      <th className="px-3 py-2">Constraints</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#2D2929]/70">
                    {plansResult.plans.map((p) => {
                      const active = selectedPlan?.id === p.id;
                      return (
                        <tr
                          key={`cmp-${p.id}`}
                          onClick={() => setSelectedPlanId(p.id)}
                          className={cn(
                            "cursor-pointer transition-colors",
                            active ? "bg-[#461921]/70 font-semibold" : "hover:bg-[#1B1919]",
                          )}
                        >
                          <td className="px-3 py-2 text-[#FAF7F7]">
                            {p.objective.replace(/_/g, " ")}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-[#FAF7F7]">
                            {formatUsd(p.estimated_cost_usd)}
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-[#FAF7F7]">
                            {p.completion_hours}h
                          </td>
                          <td className="px-3 py-2 font-mono tabular-nums text-[#61DF84]">
                            {p.orders_protected_count}
                          </td>
                          <td
                            className={cn(
                              "px-3 py-2 font-mono tabular-nums",
                              p.orders_at_risk_count > 0 ? "text-[#FF676F]" : "text-[#8A8384]",
                            )}
                          >
                            {p.orders_at_risk_count}
                          </td>
                          <td className="px-3 py-2">
                            <StatusPill
                              label={p.constraint_status}
                              tone={p.is_relaxed ? "warning" : "success"}
                              showDot={false}
                            />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            <div
              className={cn(
                "grid grid-cols-1 gap-4",
                plansResult.plans.length === 1 && "md:grid-cols-1",
                plansResult.plans.length === 2 && "md:grid-cols-2",
                plansResult.plans.length >= 3 && "md:grid-cols-2 2xl:grid-cols-3",
              )}
            >
              {plansResult.plans.map((plan) => {
                const isSelected = selectedPlan?.id === plan.id;
                const exceedsLimit =
                  plan.requires_manager_override ||
                  plan.estimated_cost_usd > plansResult.approval_threshold_usd;

                return (
                  <div
                    key={plan.id}
                    className={cn(
                      "min-w-0 flex flex-col justify-between rounded-xl border p-4 text-left transition-all duration-150",
                      isSelected
                        ? "border-[#FF4571] bg-[#461921]/35 shadow-[0_4px_14px_rgba(23,105,170,0.1)]"
                        : "border-[#2D2929] bg-[#1B1919] hover:border-[#FF4571]/45 hover:shadow-sm",
                    )}
                  >
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="truncate font-mono text-[10px] text-[#8A8384]">{plan.id}</p>
                          <h3 className="text-sm font-bold text-[#FAF7F7]">
                            {plan.objective.replace(/_/g, " ")}
                          </h3>
                        </div>
                        <StatusPill
                          label={plan.status}
                          tone={
                            plan.status === "VERIFIED"
                              ? "success"
                              : plan.is_relaxed
                                ? "warning"
                                : "primary"
                          }
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-2 border-y border-[#2D2929] py-2.5 text-xs">
                        <div>
                          <span className="flex items-center gap-1 text-[10px] text-[#B2ACAD]">
                            <DollarSign className="h-3 w-3 text-[#FF4571]" aria-hidden="true" />
                            Estimated Cost
                          </span>
                          <span className="mt-0.5 block text-base font-bold tabular-nums text-[#FAF7F7]">
                            {formatUsd(plan.estimated_cost_usd)}
                          </span>
                        </div>
                        <div>
                          <span className="flex items-center gap-1 text-[10px] text-[#B2ACAD]">
                            <Clock className="h-3 w-3 text-[#FF4571]" aria-hidden="true" />
                            Completion
                          </span>
                          <span className="mt-0.5 block text-base font-bold tabular-nums text-[#FAF7F7]">
                            {plan.completion_hours} hours
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-[11px] font-medium">
                        <span className="flex items-center gap-1 text-[#61DF84]">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {plan.orders_protected_count} Protected
                        </span>
                        <span
                          className={
                            plan.orders_at_risk_count > 0 ? "text-[#FF676F]" : "text-[#8A8384]"
                          }
                        >
                          {plan.orders_at_risk_count} At Risk
                        </span>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <StatusPill
                          label={plan.constraint_status}
                          tone={plan.is_relaxed ? "warning" : "success"}
                          showDot={false}
                        />
                        {exceedsLimit && (
                          <StatusPill
                            label={`Override > ${formatUsd(plansResult.approval_threshold_usd)}`}
                            tone="warning"
                            showDot={false}
                          />
                        )}
                      </div>

                      <p className="text-[11px] leading-relaxed text-[#B2ACAD] line-clamp-2">
                        {plan.actions.length} action(s):{" "}
                        {plan.actions.map((a) => `${a.quantity}x ${a.source}→${a.dest}`).join(", ")}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 pt-2.5 border-t border-[#2D2929]">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="px-2 text-[11px] text-[#FF4571]"
                        onClick={() => setInspectedPlan(plan)}
                      >
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        Why This Plan?
                      </Button>
                      <Button
                        type="button"
                        variant={isSelected ? "primary" : "outline"}
                        size="sm"
                        className="h-7 px-3 text-[11px]"
                        onClick={() => setSelectedPlanId(plan.id)}
                      >
                        {isSelected ? "Selected" : "Select Plan"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>

            {plansResult.baseline_comparison && (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#2D2929] bg-[#060606] px-4 py-2.5 text-[11px]">
                <span className="flex items-center gap-1.5 text-[#B2ACAD]">
                  <Info className="h-3.5 w-3.5 text-[#FF4571]" aria-hidden="true" />
                  Manual Naive Baseline:{" "}
                  <strong className="text-[#FAF7F7]">
                    {formatUsd(plansResult.baseline_comparison.manual_naive_expedite_cost_usd)}
                  </strong>{" "}
                  ({plansResult.baseline_comparison.manual_completion_hours}h)
                </span>
                <div className="flex flex-wrap items-center gap-4 tabular-nums">
                  <span className="text-[#61DF84]">
                    Est. Savings:{" "}
                    <strong>
                      {formatUsd(plansResult.baseline_comparison.estimated_savings_usd)}
                    </strong>
                  </span>
                  <span className="text-[#FF4571]">
                    SLA Penalties Avoided:{" "}
                    <strong>
                      {formatUsd(plansResult.baseline_comparison.sla_penalties_avoided_usd)}
                    </strong>
                  </span>
                </div>
              </div>
            )}

            {selectedPlan && (
              <ExecutionLifecycleBar
                disruptionId={disruption?.id ?? null}
                plan={selectedPlan}
                approvalThresholdUsd={plansResult.approval_threshold_usd}
                hasStaleInventory={hasStaleInventory}
                onPlanStatusUpdated={handlePlanStatusUpdated}
                onRegenerateRequested={() => void handleGenerate()}
                onSelectReplanDisruption={onSelectReplanDisruption}
              />
            )}
          </>
        )}
      </CardContent>

      <WhyPlanDrawer
        plan={inspectedPlan}
        approvalThresholdUsd={plansResult?.approval_threshold_usd ?? 2500}
        onClose={() => setInspectedPlan(null)}
      />
    </Card>
  );
}
