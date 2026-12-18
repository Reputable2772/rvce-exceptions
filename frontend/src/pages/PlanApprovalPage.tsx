import { Shield } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { NormalizedApiError } from "@/api/client";
import { usePlanDecisionMutation } from "@/api/plans";
import { IncidentSubNav } from "@/components/incidents/IncidentSubNav";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";
import { formatUsd } from "@/lib/formatters";
import { idempotencyStore } from "@/lib/idempotency";

export function PlanApprovalPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const {
    disruption,
    plansResult,
    selectedPlan,
    hasStaleInventory,
    updatePlanStatus,
    setDecisionResult,
  } = useIncidentContext();
  const decisionMutation = usePlanDecisionMutation(disruption?.id ?? null);

  const [confirmStaleStock, setConfirmStaleStock] = useState(false);
  const [overrideConfirmed, setOverrideConfirmed] = useState(false);
  const [notes, setNotes] = useState("");

  const threshold = plansResult?.approval_threshold_usd ?? 2500;
  const needsOverride =
    Boolean(selectedPlan?.requires_manager_override) ||
    (selectedPlan?.estimated_cost_usd ?? 0) > threshold ||
    Boolean(selectedPlan?.is_relaxed);

  const submitDecision = async (decision: "APPROVE" | "REJECT") => {
    if (!selectedPlan) return;
    const key = idempotencyStore.getOrCreate(`decision-${selectedPlan.id}-${decision}`);
    try {
      const res = await decisionMutation.mutateAsync({
        planId: selectedPlan.id,
        payload: {
          idempotency_key: key,
          decision,
          approver_name: "Michael Scott",
          override_confirmed: decision === "APPROVE" ? overrideConfirmed : false,
          confirm_stale_stock: decision === "APPROVE" ? confirmStaleStock : false,
          notes: notes.trim() || undefined,
        },
      });
      setDecisionResult(res);
      updatePlanStatus(selectedPlan.id, res.plan_status);
      notify({
        tone: decision === "APPROVE" ? "success" : "info",
        title: `Plan ${res.plan_status}`,
        description: `Recorded by ${res.approval.approver_name} (${res.approval.auth_mode}).`,
      });
      if (decision === "APPROVE") {
        navigate("/incidents/execution");
      }
    } catch (err) {
      if (err instanceof NormalizedApiError && err.code === "STALE_PLAN") {
        updatePlanStatus(selectedPlan.id, "STALE");
        notify({
          tone: "warning",
          title: "409 STALE_PLAN",
          description: "Snapshot changed since generation. Regenerate plans before approving.",
        });
        return;
      }
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Approval failed.";
      notify({ tone: "error", title: "Decision Error", description: msg });
    }
  };

  return (
    <div className="flex max-w-[1040px] flex-col gap-6">
      <IncidentSubNav />

      {!selectedPlan ? (
        <div className="rounded-[8px] border border-[#2D2929] bg-[#1B1919] p-6 text-xs text-[#B2ACAD]">
          No recovery plan selected.{" "}
          <Link to="/incidents/planning" className="text-[#FF4571] underline">
            Generate and select a plan first
          </Link>
          .
        </div>
      ) : (
        <>
          <section className="rounded-[8px] border border-[#2D2929] bg-[#1B1919] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-headline text-lg font-semibold text-[#FAF7F7]">
                Plan Approval Criteria and Threshold Summary
              </h2>
              <StatusPill label={selectedPlan.status} tone="primary" />
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-[4px] border border-[#2D2929] bg-[#232020] p-4">
                <span className="text-xs text-[#8A8384]">Selected Strategy</span>
                <p className="mt-1 font-headline text-base font-semibold text-[#FAF7F7]">
                  {selectedPlan.objective}
                </p>
              </div>
              <div className="rounded-[4px] border border-[#2D2929] bg-[#232020] p-4">
                <span className="text-xs text-[#8A8384]">Estimated Cost vs Threshold</span>
                <p className="mt-1 font-mono text-base font-semibold text-[#FAF7F7]">
                  {formatUsd(selectedPlan.estimated_cost_usd)} / {formatUsd(threshold)}
                </p>
              </div>
              <div className="rounded-[4px] border border-[#2D2929] bg-[#232020] p-4">
                <span className="text-xs text-[#8A8384]">Orders Protected</span>
                <p className="mt-1 font-mono text-base font-semibold text-[#61DF84]">
                  {selectedPlan.orders_protected_count} orders
                </p>
              </div>
            </div>
          </section>

          <section className="flex flex-col gap-4 rounded-[8px] border border-[#2D2929] bg-[#1B1919] p-6">
            <h3 className="font-headline text-base font-semibold text-[#FAF7F7]">
              Managerial Approval and Override Authorization
            </h3>

            {hasStaleInventory && (
              <label className="flex items-start gap-2.5 rounded-[6px] border border-[#FFC047]/50 bg-[#232020] p-3.5 text-xs">
                <input
                  type="checkbox"
                  checked={confirmStaleStock}
                  onChange={(e) => setConfirmStaleStock(e.target.checked)}
                  className="mt-0.5 accent-[#FFC047]"
                />
                <span className="text-[#FAF7F7]">
                  Stale Inventory Confirmation · Confirm physical stock freshness audit before executing transfers.
                </span>
              </label>
            )}

            {needsOverride && (
              <label className="flex items-start gap-2.5 rounded-[6px] border border-[#FF4571]/50 bg-[#461921]/35 p-3.5 text-xs">
                <input
                  type="checkbox"
                  checked={overrideConfirmed}
                  onChange={(e) => setOverrideConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[#FF4571]"
                />
                <span className="text-[#FAF7F7]">
                  Managerial Override Confirmed · Plan exceeds {formatUsd(threshold)} threshold or uses relaxed constraints.
                </span>
              </label>
            )}

            <label className="flex flex-col gap-1.5 text-xs">
              <span className="font-medium text-[#FAF7F7]">Justification and Override Notes</span>
              <textarea
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Entering managerial override for recovery plan execution..."
                className="w-full rounded-[6px] border border-[#2D2929] bg-[#232020] p-3 text-xs text-[#FAF7F7] placeholder:text-[#8A8384] focus:border-[#FF4571] focus:outline-none"
              />
            </label>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => void submitDecision("REJECT")}
                disabled={decisionMutation.isPending}
              >
                Reject Plan
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => void submitDecision("APPROVE")}
                disabled={
                  decisionMutation.isPending ||
                  (needsOverride && !overrideConfirmed) ||
                  (hasStaleInventory && !confirmStaleStock)
                }
              >
                <Shield className="h-4 w-4" aria-hidden="true" />
                Approve {selectedPlan.objective} Plan
              </Button>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
