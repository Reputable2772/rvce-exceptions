import { CheckCircle2, Download, Mail } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { useAuditLogsQuery } from "@/api/audit";
import { NormalizedApiError } from "@/api/client";
import { useCreateCustomerDraftsMutation, useVerifyPlanMutation } from "@/api/plans";
import { IncidentSubNav } from "@/components/incidents/IncidentSubNav";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";

export function VerificationClosurePage() {
  const { notify } = useToast();
  const {
    disruption,
    selectedPlan,
    updatePlanStatus,
    verifyResult,
    setVerifyResult,
    draftsResult,
    setDraftsResult,
  } = useIncidentContext();

  const verifyMutation = useVerifyPlanMutation(disruption?.id ?? null);
  const draftsMutation = useCreateCustomerDraftsMutation();
  const { data: auditData } = useAuditLogsQuery();

  const [secondaryDisruption, setSecondaryDisruption] = useState(false);

  const handleVerify = async () => {
    if (!selectedPlan) return;
    try {
      const res = await verifyMutation.mutateAsync({
        planId: selectedPlan.id,
        payload: {
          simulate_delivery_confirmation: !secondaryDisruption,
          secondary_disruption: secondaryDisruption,
        },
      });
      setVerifyResult(res);
      updatePlanStatus(selectedPlan.id, res.plan_status);
      notify({
        tone: res.recovery_status === "VERIFIED" ? "success" : "warning",
        title: `Verification: ${res.recovery_status}`,
        description: `${res.protected_orders.length} protected, ${res.still_at_risk_orders.length} at risk.`,
      });
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Verification failed.";
      notify({ tone: "error", title: "Verification Error", description: msg });
    }
  };

  const handleGenerateDrafts = async () => {
    if (!selectedPlan) return;
    try {
      const res = await draftsMutation.mutateAsync(selectedPlan.id);
      setDraftsResult(res);
      notify({
        tone: "success",
        title: "Customer Drafts Generated",
        description: `${res.drafts.length} draft-only email(s) prepared.`,
      });
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Draft generation failed.";
      notify({ tone: "error", title: "Drafts Error", description: msg });
    }
  };

  const handleDownloadPackage = () => {
    const pkg = {
      disruption,
      plan: selectedPlan,
      verification: verifyResult,
      drafts: draftsResult?.drafts ?? [],
      audit_logs: auditData?.audit_logs ?? [],
    };
    const blob = new Blob([JSON.stringify(pkg, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `recovery-package-${disruption?.po_number ?? "incident"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex max-w-[1040px] flex-col gap-6">
      <IncidentSubNav />

      {!selectedPlan ? (
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 text-xs text-[var(--text-secondary)]">
          No recovery plan selected.{" "}
          <Link to="/incidents/execution" className="text-[var(--brand-primary)] underline">
            Execute a plan first
          </Link>
          .
        </div>
      ) : (
        <>
          <section className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-headline text-lg font-semibold text-[var(--text-primary)]">
                  {disruption?.po_number ?? selectedPlan.id} Recovery Verification
                </h2>
                <StatusPill
                  label={verifyResult?.recovery_status ?? selectedPlan.status}
                  tone={selectedPlan.status === "VERIFIED" ? "success" : "primary"}
                />
              </div>
              <p className="mt-1 text-xs text-[var(--text-secondary)]">
                Confirm delivery arrival, verify protected customer orders, and generate draft-only customer communications.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                <input
                  type="checkbox"
                  checked={secondaryDisruption}
                  onChange={(e) => setSecondaryDisruption(e.target.checked)}
                  className="accent-[var(--brand-primary)]"
                />
                Simulate secondary disruption
              </label>
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={() => void handleVerify()}
                disabled={verifyMutation.isPending}
              >
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                {verifyMutation.isPending ? "Verifying..." : "Verify Recovery"}
              </Button>
            </div>
          </section>

          <section className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-headline text-base font-semibold text-[var(--text-primary)]">
                Protected Customer Orders &amp; Drafts
              </h3>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleGenerateDrafts()}
                disabled={draftsMutation.isPending}
              >
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                {draftsMutation.isPending ? "Generating..." : "Generate Customer Drafts"}
              </Button>
            </div>

            <div className="mt-3 flex flex-wrap gap-2">
              {(verifyResult?.protected_orders ?? selectedPlan.protected_order_numbers).map((ord) => (
                <StatusPill key={ord} label={`${ord} · PROTECTED`} tone="success" />
              ))}
            </div>

            {draftsResult && draftsResult.drafts.length > 0 && (
              <div className="mt-4 space-y-3 border-t border-[var(--border-subtle)] pt-4">
                {draftsResult.drafts.map((d) => (
                  <div
                    key={d.id}
                    className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-[var(--text-primary)]">
                        {d.customer_name} ({d.order_number})
                      </span>
                      <StatusPill label={d.status} tone="neutral" showDot={false} />
                    </div>
                    <p className="mt-1 font-medium text-[var(--brand-tertiary)]">{d.subject}</p>
                    <p className="mt-1 whitespace-pre-line text-[var(--text-secondary)]">{d.body}</p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="outline" onClick={handleDownloadPackage}>
              <Download className="h-4 w-4" aria-hidden="true" />
              Download Audit Package
            </Button>
            <Button asChild variant="primary">
              <Link to="/audit/analytics">View Summary &amp; Analytics</Link>
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
