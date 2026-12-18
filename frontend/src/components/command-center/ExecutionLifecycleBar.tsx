import {
  AlertTriangle,
  CheckCircle2,
  PlayCircle,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { isEndpointUnavailableError, NormalizedApiError } from "@/api/client";
import {
  useExecutePlanMutation,
  usePlanDecisionMutation,
  useVerifyPlanMutation,
} from "@/api/plans";
import type {
  PlanDecisionResponse,
  PlanExecuteResponse,
  PlanStatus,
  PlanVerifyResponse,
  RecoveryPlan,
} from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { formatQuantity, formatTimestamp, formatUsd } from "@/lib/formatters";
import { idempotencyStore } from "@/lib/idempotency";
import { cn } from "@/lib/utils";

interface ExecutionLifecycleBarProps {
  disruptionId: string | null;
  plan: RecoveryPlan;
  approvalThresholdUsd: number;
  hasStaleInventory: boolean;
  onPlanStatusUpdated: (planId: string, nextStatus: PlanStatus) => void;
  onRegenerateRequested: () => void;
  onSelectReplanDisruption?: (replanId: string) => void;
}

function getPlanStatusTone(status: PlanStatus): "success" | "primary" | "warning" | "critical" | "neutral" {
  switch (status) {
    case "VERIFIED":
      return "success";
    case "APPROVED":
    case "EXECUTING":
      return "primary";
    case "PENDING_OVERRIDE":
    case "PARTIALLY_EXECUTED":
    case "STALE":
      return "warning";
    case "FAILED":
    case "REJECTED":
      return "critical";
    default:
      return "neutral";
  }
}

export function ExecutionLifecycleBar({
  disruptionId,
  plan,
  approvalThresholdUsd,
  hasStaleInventory,
  onPlanStatusUpdated,
  onRegenerateRequested,
  onSelectReplanDisruption,
}: ExecutionLifecycleBarProps) {
  const { notify } = useToast();
  const decisionMutation = usePlanDecisionMutation(disruptionId);
  const executeMutation = useExecutePlanMutation(disruptionId);
  const verifyMutation = useVerifyPlanMutation(disruptionId);

  const [approveDialogOpen, setApproveDialogOpen] = useState(false);
  const [executeDialogOpen, setExecuteDialogOpen] = useState(false);
  const [verifyDialogOpen, setVerifyDialogOpen] = useState(false);

  const [approverName, setApproverName] = useState("Michael Scott");
  const [approvalNotes, setApprovalNotes] = useState("");
  const [overrideConfirmed, setOverrideConfirmed] = useState(false);
  const [confirmStaleStock, setConfirmStaleStock] = useState(false);

  const [simulateFailureIndex, setSimulateFailureIndex] = useState<string>("");
  const [secondaryDisruption, setSecondaryDisruption] = useState(false);

  const [stalePlanError, setStalePlanError] = useState<string | null>(null);
  const [decisionResult, setDecisionResult] = useState<PlanDecisionResponse | null>(null);
  const [executeResult, setExecuteResult] = useState<PlanExecuteResponse | null>(null);
  const [verifyResult, setVerifyResult] = useState<PlanVerifyResponse | null>(null);

  const needsOverride =
    plan.requires_manager_override ||
    plan.estimated_cost_usd > approvalThresholdUsd ||
    plan.is_relaxed;

  const canApprove = plan.status === "PROPOSED" || plan.status === "PENDING_OVERRIDE";
  const canExecute = plan.status === "APPROVED";
  const canVerify =
    plan.status === "EXECUTING" || plan.status === "PARTIALLY_EXECUTED";

  const handleDecision = async (decision: "APPROVE" | "REJECT") => {
    setStalePlanError(null);
    const idempotencyKey = idempotencyStore.getOrCreate(`decision-${plan.id}-${decision}`);
    try {
      const res = await decisionMutation.mutateAsync({
        planId: plan.id,
        payload: {
          idempotency_key: idempotencyKey,
          decision,
          approver_name: approverName.trim() || "Michael Scott",
          override_confirmed: decision === "APPROVE" ? overrideConfirmed : false,
          confirm_stale_stock: decision === "APPROVE" ? confirmStaleStock : false,
          notes: approvalNotes.trim() || undefined,
        },
      });
      setDecisionResult(res);
      onPlanStatusUpdated(plan.id, res.plan_status);
      setApproveDialogOpen(false);
      notify({
        tone: decision === "APPROVE" ? "success" : "info",
        title: `Plan ${res.plan_status}`,
        description: res.idempotent_replay
          ? "Idempotent replay returned existing decision."
          : `Decision recorded by ${res.approval.approver_name} (${res.approval.auth_mode}).`,
      });
    } catch (err) {
      if (err instanceof NormalizedApiError && err.code === "STALE_PLAN") {
        onPlanStatusUpdated(plan.id, "STALE");
        setStalePlanError(err.message);
        setApproveDialogOpen(false);
        notify({
          tone: "warning",
          title: "409 STALE_PLAN",
          description: "Inventory or orders changed since generation. Regenerate plans before approving.",
        });
        return;
      }
      const msg = isEndpointUnavailableError(err)
        ? "POST /api/v1/plans/{id}/decision is not yet implemented on the backend."
        : err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}`
          : "Approval request failed.";
      notify({
        tone: isEndpointUnavailableError(err) ? "warning" : "error",
        title: "Decision Failed",
        description: msg,
      });
    }
  };

  const handleExecute = async () => {
    const idempotencyKey = idempotencyStore.getOrCreate(`execute-${plan.id}`);
    const parsedFailIdx =
      simulateFailureIndex.trim() === "" ? null : Number(simulateFailureIndex.trim());

    try {
      const res = await executeMutation.mutateAsync({
        planId: plan.id,
        payload: {
          idempotency_key: idempotencyKey,
          simulate_execution: true,
          simulate_failure_action_index:
            parsedFailIdx !== null && !Number.isNaN(parsedFailIdx) ? parsedFailIdx : null,
        },
      });
      setExecuteResult(res);
      onPlanStatusUpdated(plan.id, res.plan_status);
      setExecuteDialogOpen(false);
      notify({
        tone: res.failed_actions > 0 ? "warning" : "info",
        title: `Execution: ${res.plan_status}`,
        description: `Executed ${res.executed_actions} action(s), ${res.failed_actions} failed${res.is_simulated ? " (Simulated)" : ""}.`,
      });
    } catch (err) {
      const msg = isEndpointUnavailableError(err)
        ? "POST /api/v1/plans/{id}/execute is not yet implemented on the backend."
        : err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}`
          : "Execution request failed.";
      notify({
        tone: isEndpointUnavailableError(err) ? "warning" : "error",
        title: "Execution Failed",
        description: msg,
      });
    }
  };

  const handleVerify = async () => {
    try {
      const res = await verifyMutation.mutateAsync({
        planId: plan.id,
        payload: {
          simulate_delivery_confirmation: !secondaryDisruption,
          secondary_disruption: secondaryDisruption,
        },
      });
      setVerifyResult(res);
      onPlanStatusUpdated(plan.id, res.plan_status);
      setVerifyDialogOpen(false);
      notify({
        tone: res.recovery_status === "VERIFIED" ? "success" : "error",
        title:
          res.recovery_status === "VERIFIED"
            ? "Recovery Verified"
            : "Verification Failed — Replan Triggered",
        description: `Recovery status: ${res.recovery_status} (Audit: ${res.audit_log_id}).`,
      });
    } catch (err) {
      const msg = isEndpointUnavailableError(err)
        ? "POST /api/v1/plans/{id}/verify is not yet implemented on the backend."
        : err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}`
          : "Verification request failed.";
      notify({
        tone: isEndpointUnavailableError(err) ? "warning" : "error",
        title: "Verification Failed",
        description: msg,
      });
    }
  };

  return (
    <div className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-[var(--text-primary)]">
              Decision &amp; Execution Lifecycle
            </span>
            <StatusPill label={plan.status} tone={getPlanStatusTone(plan.status)} />
            {(executeResult?.is_simulated || verifyResult?.is_simulated) && (
              <StatusPill label="Simulated Execution" tone="warning" showDot={false} />
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--text-secondary)]">
            Selected: <span className="font-mono font-medium text-[var(--text-primary)]">{plan.id}</span> (
            {plan.objective}) • {formatUsd(plan.estimated_cost_usd)} • {plan.completion_hours}h
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant={canApprove ? "primary" : "outline"}
            size="sm"
            disabled={!canApprove || decisionMutation.isPending}
            onClick={() => setApproveDialogOpen(true)}
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            1. Approve / Reject
          </Button>

          <Button
            type="button"
            variant={canExecute ? "primary" : "outline"}
            size="sm"
            disabled={!canExecute || executeMutation.isPending}
            onClick={() => setExecuteDialogOpen(true)}
          >
            <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
            2. Execute Plan
          </Button>

          <Button
            type="button"
            variant={canVerify ? "primary" : "outline"}
            size="sm"
            disabled={!canVerify || verifyMutation.isPending}
            onClick={() => setVerifyDialogOpen(true)}
          >
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            3. Verify Recovery
          </Button>
        </div>
      </div>

      {stalePlanError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--status-warning)]/45 bg-[var(--status-warning)]/12 px-3.5 py-2.5 text-xs"
        >
          <div className="flex items-start gap-2 text-[#B87414]">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-semibold">Plan Stale (409 STALE_PLAN)</p>
              <p className="text-[11px] text-[var(--text-primary)]">{stalePlanError}</p>
            </div>
          </div>
          <Button type="button" variant="secondary" size="sm" onClick={onRegenerateRequested}>
            <RefreshCw className="h-3 w-3" aria-hidden="true" />
            Regenerate Plans
          </Button>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div
          className={cn(
            "rounded-xl border p-3 text-[11px]",
            decisionResult
              ? "border-[var(--brand-primary)]/35 bg-[var(--bg-card)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-card)]/70 text-[var(--text-muted)]",
          )}
        >
          <p className="font-semibold text-[var(--text-primary)]">Step 1: Approval</p>
          {decisionResult ? (
            <div className="mt-1 space-y-0.5 text-[var(--text-secondary)]">
              <p>
                Status: <span className="font-medium text-[var(--text-primary)]">{decisionResult.plan_status}</span>
              </p>
              <p>
                By: {decisionResult.approval.approver_name} ({decisionResult.approval.auth_mode})
              </p>
              <p className="font-mono text-[10px]">
                {formatTimestamp(decisionResult.approval.decided_at)}
              </p>
            </div>
          ) : (
            <p className="mt-1">Awaiting manager decision.</p>
          )}
        </div>

        <div
          className={cn(
            "rounded-xl border p-3 text-[11px]",
            executeResult
              ? "border-[var(--brand-primary)]/35 bg-[var(--bg-card)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-card)]/70 text-[var(--text-muted)]",
          )}
        >
          <p className="font-semibold text-[var(--text-primary)]">Step 2: Execution</p>
          {executeResult ? (
            <div className="mt-1 space-y-1 text-[var(--text-secondary)]">
              <p>
                Status: <span className="font-medium text-[var(--text-primary)]">{executeResult.plan_status}</span>{" "}
                • {executeResult.executed_actions} ok, {executeResult.failed_actions} failed
              </p>
              {executeResult.updated_inventory.length > 0 && (
                <p className="font-mono text-[10px] text-[var(--brand-primary)]">
                  Updated {executeResult.updated_inventory.length} warehouse ATP record(s)
                </p>
              )}
              {executeResult.replan_disruption_id && onSelectReplanDisruption && (
                <Button
                  type="button"
                  variant="critical"
                  size="sm"
                  className="mt-1 h-7 text-[10px]"
                  onClick={() => onSelectReplanDisruption(executeResult.replan_disruption_id!)}
                >
                  Re-plan Child Disruption ({executeResult.replan_disruption_id})
                </Button>
              )}
            </div>
          ) : (
            <p className="mt-1">Requires APPROVED state before execution.</p>
          )}
        </div>

        <div
          className={cn(
            "rounded-xl border p-3 text-[11px]",
            verifyResult?.recovery_status === "VERIFIED"
              ? "border-[var(--status-success)]/40 bg-[var(--status-success)]/5"
              : verifyResult
                ? "border-[var(--status-danger)]/40 bg-[var(--status-danger)]/5"
                : "border-[var(--border-subtle)] bg-[var(--bg-card)]/70 text-[var(--text-muted)]",
          )}
        >
          <p className="font-semibold text-[var(--text-primary)]">Step 3: Closed-Loop Verification</p>
          {verifyResult ? (
            <div className="mt-1 space-y-1 text-[var(--text-secondary)]">
              <p className="flex items-center gap-1">
                {verifyResult.recovery_status === "VERIFIED" ? (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[var(--status-success)]" aria-hidden="true" />
                ) : (
                  <XCircle className="h-3.5 w-3.5 text-[var(--status-danger)]" aria-hidden="true" />
                )}
                <span className="font-semibold text-[var(--text-primary)]">
                  {verifyResult.recovery_status}
                </span>
              </p>
              <p>
                Protected: {verifyResult.protected_orders.length} • Still at risk:{" "}
                {verifyResult.still_at_risk_orders.length}
              </p>
              <p className="font-mono text-[10px]">Audit: {verifyResult.audit_log_id}</p>
            </div>
          ) : (
            <p className="mt-1">Only verified when backend confirms recovery_status: VERIFIED.</p>
          )}
        </div>
      </div>

      {/* Confirmation Dialog 1: Approve / Reject */}
      <Dialog open={approveDialogOpen} onOpenChange={setApproveDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Recovery Plan Decision</DialogTitle>
            <DialogDescription>
              Review cost, actions, and override requirements before submitting to the backend. Retries reuse the same idempotency key.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 space-y-1">
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Strategy</span>
                <span className="font-semibold text-[var(--text-primary)]">{plan.objective}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Estimated Cost</span>
                <span className="font-semibold tabular-nums text-[var(--text-primary)]">
                  {formatUsd(plan.estimated_cost_usd)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Approval Threshold</span>
                <span className="tabular-nums text-[var(--text-secondary)]">
                  {formatUsd(approvalThresholdUsd)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--text-secondary)]">Orders Protected</span>
                <span className="tabular-nums font-medium text-[var(--brand-primary)]">
                  {plan.orders_protected_count} protected / {plan.orders_at_risk_count} at risk
                </span>
              </div>
            </div>

            <div className="space-y-1">
              <label htmlFor="approver-name" className="text-[11px] font-medium text-[var(--text-secondary)]">
                Approver Name
              </label>
              <Input
                id="approver-name"
                value={approverName}
                onChange={(e) => setApproverName(e.target.value)}
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="approval-notes" className="text-[11px] font-medium text-[var(--text-secondary)]">
                Decision Notes (Optional)
              </label>
              <Input
                id="approval-notes"
                placeholder="Rationale for audit log..."
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
              />
            </div>

            {needsOverride && (
              <label className="flex items-start gap-2 rounded-lg border border-[var(--status-warning)]/45 bg-[var(--status-warning)]/10 p-2.5 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={overrideConfirmed}
                  onChange={(e) => setOverrideConfirmed(e.target.checked)}
                  className="mt-0.5 accent-[var(--brand-primary)]"
                />
                <span className="text-[var(--text-primary)]">
                  Confirm Manager Override (cost exceeds {formatUsd(approvalThresholdUsd)} or plan uses relaxed constraints)
                </span>
              </label>
            )}

            {hasStaleInventory && (
              <label className="flex items-start gap-2 rounded-lg border border-[var(--status-danger)]/40 bg-[var(--status-danger)]/10 p-2.5 text-[11px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmStaleStock}
                  onChange={(e) => setConfirmStaleStock(e.target.checked)}
                  className="mt-0.5 accent-[var(--brand-primary)]"
                />
                <span className="text-[var(--text-primary)]">
                  Confirm transfer using stale/unverified warehouse inventory (`confirm_stale_stock`)
                </span>
              </label>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <Button
                type="button"
                variant="critical"
                size="sm"
                isLoading={decisionMutation.isPending}
                onClick={() => void handleDecision("REJECT")}
              >
                Reject Plan
              </Button>
              <Button
                type="button"
                variant="primary"
                size="sm"
                disabled={
                  (needsOverride && !overrideConfirmed) ||
                  (hasStaleInventory && !confirmStaleStock) ||
                  decisionMutation.isPending
                }
                isLoading={decisionMutation.isPending}
                onClick={() => void handleDecision("APPROVE")}
              >
                Approve Plan
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog 2: Execute */}
      <Dialog open={executeDialogOpen} onOpenChange={setExecuteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Plan Execution</DialogTitle>
            <DialogDescription>
              Executes {plan.actions.length} solver action(s) in an ACID transaction. Simulated executions are explicitly flagged.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <ul className="space-y-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[11px]">
              {plan.actions.map((a, idx) => (
                <li key={idx} className="flex justify-between gap-2">
                  <span className="font-mono text-[var(--text-primary)]">
                    #{idx}: {a.action_type} ({a.source} → {a.dest})
                  </span>
                  <span className="tabular-nums text-[var(--text-secondary)]">
                    {formatQuantity(a.quantity)}
                  </span>
                </li>
              ))}
            </ul>

            <div className="space-y-1">
              <label htmlFor="sim-fail-idx" className="text-[11px] font-medium text-[var(--text-secondary)]">
                Optional: Simulate Failure at Action Index (leave blank for normal run)
              </label>
              <Input
                id="sim-fail-idx"
                type="number"
                min={0}
                max={Math.max(0, plan.actions.length - 1)}
                placeholder="e.g., 1"
                value={simulateFailureIndex}
                onChange={(e) => setSimulateFailureIndex(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setExecuteDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={executeMutation.isPending}
                onClick={() => void handleExecute()}
              >
                Execute Actions
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirmation Dialog 3: Verify */}
      <Dialog open={verifyDialogOpen} onOpenChange={setVerifyDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Closed-Loop Verification</DialogTitle>
            <DialogDescription>
              Verifies shipment and customer order fulfillment independently from execution commit.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 text-xs">
            <label className="flex items-start gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-[11px] cursor-pointer">
              <input
                type="checkbox"
                checked={secondaryDisruption}
                onChange={(e) => setSecondaryDisruption(e.target.checked)}
                className="mt-0.5 accent-[var(--brand-primary)]"
              />
              <span className="text-[var(--text-primary)]">
                Simulate secondary disruption during verification (triggers FAILED + replan_disruption_id)
              </span>
            </label>

            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" size="sm" onClick={() => setVerifyDialogOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={verifyMutation.isPending}
                onClick={() => void handleVerify()}
              >
                Run Verification Check
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
