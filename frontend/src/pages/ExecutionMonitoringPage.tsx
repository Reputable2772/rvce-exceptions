import { Play } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { NormalizedApiError } from "@/api/client";
import { useExecutePlanMutation } from "@/api/plans";
import { IncidentSubNav } from "@/components/incidents/IncidentSubNav";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";
import { formatUsd } from "@/lib/formatters";
import { idempotencyStore } from "@/lib/idempotency";

export function ExecutionMonitoringPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const {
    disruption,
    selectedPlan,
    updatePlanStatus,
    executeResult,
    setExecuteResult,
    selectReplanDisruption,
  } = useIncidentContext();
  const executeMutation = useExecutePlanMutation(disruption?.id ?? null);

  const [simulateFailureIndex, setSimulateFailureIndex] = useState("");

  const handleExecute = async () => {
    if (!selectedPlan) return;
    const key = idempotencyStore.getOrCreate(`execute-${selectedPlan.id}`);
    const parsedIdx =
      simulateFailureIndex.trim() === "" ? null : Number(simulateFailureIndex.trim());
    try {
      const res = await executeMutation.mutateAsync({
        planId: selectedPlan.id,
        payload: {
          idempotency_key: key,
          simulate_execution: true,
          simulate_failure_action_index:
            parsedIdx !== null && !Number.isNaN(parsedIdx) ? parsedIdx : null,
        },
      });
      setExecuteResult(res);
      updatePlanStatus(selectedPlan.id, res.plan_status);
      notify({
        tone: res.failed_actions > 0 ? "warning" : "success",
        title: `Execution: ${res.plan_status}`,
        description: `${res.executed_actions} executed, ${res.failed_actions} failed.`,
      });
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Execution failed.";
      notify({ tone: "error", title: "Execution Error", description: msg });
    }
  };

  return (
    <div className="flex max-w-[1040px] flex-col gap-6">
      <IncidentSubNav />

      {!selectedPlan ? (
        <div className="rounded-[8px] border border-[#2D2929] bg-[#1B1919] p-6 text-xs text-[#B2ACAD]">
          No approved plan selected.{" "}
          <Link to="/incidents/approval" className="text-[#FF4571] underline">
            Approve a plan first
          </Link>
          .
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[#2D2929] bg-[#1B1919] px-6 py-4">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-headline text-lg font-semibold text-[#FAF7F7]">
                  Execution Monitoring
                </h2>
                <StatusPill label={selectedPlan.status} tone="primary" />
              </div>
              <p className="text-xs text-[#B2ACAD]">
                Execute approved transfers and expedite purchase orders with idempotent state tracking.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="number"
                min={0}
                placeholder="Fail action # (opt)"
                value={simulateFailureIndex}
                onChange={(e) => setSimulateFailureIndex(e.target.value)}
                className="h-8 w-36 text-xs"
              />
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void handleExecute()}
                disabled={executeMutation.isPending || selectedPlan.status !== "APPROVED"}
              >
                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                {executeMutation.isPending ? "Executing..." : "Execute Plan"}
              </Button>
            </div>
          </div>

          <section className="rounded-[8px] border border-[#2D2929] bg-[#1B1919] p-6">
            <h3 className="font-headline text-base font-semibold text-[#FAF7F7]">
              Execution Actions
            </h3>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#2D2929] text-[11px] uppercase tracking-wider text-[#8A8384]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Action ID</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Action Type &amp; Source</th>
                    <th className="py-2 pr-3 font-medium">Assigned Facility</th>
                    <th className="py-2 text-right font-medium">Estimated Cost</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#2D2929]">
                  {selectedPlan.actions.map((act, idx) => (
                    <tr key={`${act.action_type}-${idx}`} className="hover:bg-[#232020]">
                      <td className="py-2.5 pr-3 font-mono text-[#FAF7F7]">ACT-{idx + 1}</td>
                      <td className="py-2.5 pr-3">
                        <StatusPill
                          label={
                            executeResult
                              ? executeResult.failed_actions > 0 &&
                                Number(simulateFailureIndex) === idx
                                ? "FAILED"
                                : "EXECUTED"
                              : act.status ?? "PLANNED"
                          }
                          tone={
                            executeResult
                              ? executeResult.failed_actions > 0 &&
                                Number(simulateFailureIndex) === idx
                                ? "critical"
                                : "success"
                              : "neutral"
                          }
                        />
                      </td>
                      <td className="py-2.5 pr-3 text-[#FAF7F7]">
                        {act.action_type} · {act.source} ({act.quantity} boxes)
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[#28D5D1]">{act.dest}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-[#FAF7F7]">
                        {formatUsd(act.cost_usd)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {executeResult?.replan_disruption_id && (
              <div className="mt-4 flex items-center justify-between rounded-[6px] border border-[#FFC047]/60 bg-[#232020] p-3 text-xs">
                <span className="text-[#FFC047]">
                  Partial failure created linked replan disruption:{" "}
                  <span className="font-mono">{executeResult.replan_disruption_id}</span>
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    selectReplanDisruption(executeResult.replan_disruption_id!);
                    navigate("/incidents");
                  }}
                >
                  Open Replan Disruption
                </Button>
              </div>
            )}
          </section>

          <div className="flex justify-end">
            <Button
              type="button"
              variant="primary"
              onClick={() => navigate("/incidents/verify")}
              disabled={
                selectedPlan.status !== "EXECUTING" &&
                selectedPlan.status !== "PARTIALLY_EXECUTED" &&
                selectedPlan.status !== "VERIFIED"
              }
            >
              Verify Recovery Outcome
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
