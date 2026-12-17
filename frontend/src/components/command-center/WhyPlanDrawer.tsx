import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Copy, Info, Mail, ShieldAlert, Sparkles, X } from "lucide-react";
import { useEffect, useState } from "react";
import { useCreateCustomerDraftsMutation } from "@/api/plans";
import type { CustomerDraft, RecoveryPlan } from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { formatQuantity, formatUsd } from "@/lib/formatters";

interface WhyPlanDrawerProps {
  plan: RecoveryPlan | null;
  approvalThresholdUsd: number;
  onClose: () => void;
}

export function WhyPlanDrawer({ plan, approvalThresholdUsd, onClose }: WhyPlanDrawerProps) {
  const { notify } = useToast();
  const draftsMutation = useCreateCustomerDraftsMutation();
  const [drafts, setDrafts] = useState<CustomerDraft[] | null>(null);

  useEffect(() => {
    setDrafts(null);
  }, [plan?.id]);

  const handleGenerateDrafts = async () => {
    if (!plan) return;
    try {
      const res = await draftsMutation.mutateAsync(plan.id);
      setDrafts(res.drafts);
      notify({
        tone: "success",
        title: "Customer Drafts Generated",
        description: `Prepared ${res.drafts.length} draft notification${res.drafts.length === 1 ? "" : "s"} (status: DRAFT).`,
      });
    } catch (err) {
      notify({
        tone: "error",
        title: "Failed to Generate Drafts",
        description: err instanceof Error ? err.message : "Could not generate customer drafts.",
      });
    }
  };

  const handleCopyDraft = async (draft: CustomerDraft) => {
    try {
      await navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`);
      notify({
        tone: "success",
        title: "Draft Copied",
        description: `Copied message for ${draft.order_number} to clipboard.`,
      });
    } catch {
      notify({
        tone: "warning",
        title: "Copy Unavailable",
        description: "Clipboard access was blocked by the browser.",
      });
    }
  };

  return (
    <AnimatePresence>
      {plan && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 z-50 bg-[#172338]/35 backdrop-blur-[2px]"
            aria-hidden="true"
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label={`Plan inspection: ${plan.objective}`}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed right-0 top-0 bottom-0 z-50 flex w-full max-w-xl flex-col border-l border-[#DCE4EE] bg-white text-[#172338] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[#E6EBF2] px-6 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-semibold text-[#1769AA]">{plan.id}</span>
                  <StatusPill
                    label={plan.constraint_status}
                    tone={plan.is_relaxed ? "warning" : "success"}
                  />
                </div>
                <h2 className="mt-1 text-base font-semibold text-[#172338]">
                  {plan.objective.replace(/_/g, " ")} — Plan Breakdown
                </h2>
              </div>
              <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close plan drawer">
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5 text-xs">
              <section className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#52627A]">
                    Deterministic HiGHS MILP Output
                  </h3>
                  <span className="text-[10px] font-semibold text-[#159B72]">
                    Mathematically Validated
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-3">
                    <p className="text-[10px] text-[#52627A]">Total Cost</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-[#172338]">
                      {formatUsd(plan.estimated_cost_usd)}
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-3">
                    <p className="text-[10px] text-[#52627A]">Completion</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-[#172338]">
                      {plan.completion_hours} hrs
                    </p>
                  </div>
                  <div className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-3">
                    <p className="text-[10px] text-[#52627A]">Orders Protected</p>
                    <p className="mt-1 text-base font-bold tabular-nums text-[#1769AA]">
                      {plan.orders_protected_count} /{" "}
                      {plan.orders_protected_count + plan.orders_at_risk_count}
                    </p>
                  </div>
                </div>

                {plan.requires_manager_override && (
                  <div className="flex items-start gap-2 rounded-xl border border-[#E9A23B]/40 bg-[#E9A23B]/10 p-3 text-[11px] text-[#B87414]">
                    <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <div>
                      <p className="font-semibold">Manager Override Required</p>
                      <p className="mt-0.5 text-[#172338]">
                        Estimated cost ({formatUsd(plan.estimated_cost_usd)}) exceeds the{" "}
                        {formatUsd(approvalThresholdUsd)} approval limit or uses relaxed constraints.
                      </p>
                    </div>
                  </div>
                )}

                {plan.is_relaxed && plan.relaxed_constraints.length > 0 && (
                  <div className="rounded-xl border border-[#E45B6B]/35 bg-[#E45B6B]/10 p-3 text-[11px]">
                    <p className="flex items-center gap-1.5 font-semibold text-[#E45B6B]">
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      Relaxed Constraints
                    </p>
                    <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[#172338]">
                      {plan.relaxed_constraints.map((c) => (
                        <li key={c} className="font-mono text-[10px]">
                          {c}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <section className="space-y-2">
                <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[#52627A]">
                  Solver-Computed Actions ({plan.actions.length})
                </h3>
                <div className="overflow-x-auto rounded-xl border border-[#DCE4EE] bg-white">
                  <table className="w-full text-left text-[11px]">
                    <thead>
                      <tr className="border-b border-[#E6EBF2] bg-[#F4F7FB] text-[10px] uppercase text-[#52627A]">
                        <th className="px-3 py-2 font-semibold">Action</th>
                        <th className="px-3 py-2 font-semibold">Route</th>
                        <th className="px-3 py-2 font-semibold text-right">Qty</th>
                        <th className="px-3 py-2 font-semibold text-right">ETA</th>
                        <th className="px-3 py-2 font-semibold text-right">Cost</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E6EBF2]">
                      {plan.actions.map((act, idx) => (
                        <tr key={`${act.action_type}-${act.source}-${act.dest}-${idx}`}>
                          <td className="px-3 py-2 font-medium text-[#172338]">
                            {act.action_type.replace(/_/g, " ")}
                            <span className="block font-mono text-[10px] text-[#8290A3]">
                              {act.sku}
                            </span>
                          </td>
                          <td className="px-3 py-2 font-mono text-[#172338]">
                            {act.source} → {act.dest}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums">
                            {formatQuantity(act.quantity)}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums text-[#52627A]">
                            {act.eta_hours}h
                          </td>
                          <td className="px-3 py-2 text-right font-semibold tabular-nums text-[#172338]">
                            {formatUsd(act.cost_usd)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>

              <section className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#159B72]">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    Protected Orders ({plan.protected_order_numbers.length})
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {plan.protected_order_numbers.length > 0 ? (
                      plan.protected_order_numbers.map((ord) => (
                        <span
                          key={ord}
                          className="rounded-md border border-[#159B72]/30 bg-[#159B72]/10 px-2 py-0.5 font-mono text-[10px] font-medium text-[#159B72]"
                        >
                          {ord}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-[#8290A3]">None</span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-3">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold text-[#E45B6B]">
                    <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                    Still At Risk ({plan.at_risk_order_numbers.length})
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {plan.at_risk_order_numbers.length > 0 ? (
                      plan.at_risk_order_numbers.map((ord) => (
                        <span
                          key={ord}
                          className="rounded-md border border-[#E45B6B]/30 bg-[#E45B6B]/10 px-2 py-0.5 font-mono text-[10px] font-medium text-[#E45B6B]"
                        >
                          {ord}
                        </span>
                      ))
                    ) : (
                      <span className="text-[11px] text-[#8290A3]">0 orders at risk</span>
                    )}
                  </div>
                </div>
              </section>

              <section className="space-y-2 rounded-xl border border-[#1769AA]/25 bg-[#E5F2FC]/55 p-4">
                <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#1769AA]">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  Why This Plan? (Narrative Summary)
                </h3>
                <p className="text-xs leading-relaxed text-[#172338]">{plan.why_explanation}</p>
                <p className="flex items-start gap-1.5 pt-1 text-[10px] text-[#52627A]">
                  <Info className="mt-0.5 h-3 w-3 shrink-0 text-[#1769AA]" aria-hidden="true" />
                  <span>
                    This narrative summarizes the solver&apos;s numeric outputs. Mathematical feasibility is determined strictly by the HiGHS MILP constraints above, not by text generation.
                  </span>
                </p>
              </section>

              <section className="space-y-3 rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[#172338]">
                      <Mail className="h-3.5 w-3.5 text-[#1769AA]" aria-hidden="true" />
                      Customer Notification Drafts
                    </h3>
                    <p className="mt-0.5 text-[10px] text-[#52627A]">
                      Generate review-ready DRAFT updates for impacted customer orders. Nothing is sent automatically.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleGenerateDrafts}
                    disabled={draftsMutation.isPending}
                  >
                    {draftsMutation.isPending ? "Generating..." : "Generate Drafts"}
                  </Button>
                </div>

                {drafts && drafts.length === 0 && (
                  <p className="text-[11px] text-[#8290A3]">
                    No customer notification drafts were returned for this plan.
                  </p>
                )}

                {drafts && drafts.length > 0 && (
                  <div className="space-y-2.5">
                    {drafts.map((draft) => (
                      <div
                        key={draft.id}
                        className="space-y-1.5 rounded-lg border border-[#DCE4EE] bg-white p-3"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="font-mono font-semibold text-[#172338]">
                              {draft.order_number}
                            </span>
                            <span className="text-[#52627A]">{draft.customer_name}</span>
                            <StatusPill label={draft.status} tone="primary" showDot={false} />
                          </div>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-6 gap-1 px-2 text-[10px]"
                            onClick={() => void handleCopyDraft(draft)}
                          >
                            <Copy className="h-3 w-3" aria-hidden="true" />
                            Copy
                          </Button>
                        </div>
                        <p className="font-medium text-[#172338]">{draft.subject}</p>
                        <p className="whitespace-pre-line text-[11px] leading-relaxed text-[#52627A]">
                          {draft.body}
                        </p>
                        <p className="text-[10px] text-[#8290A3]">
                          Estimated delivery: <span className="font-mono">{draft.estimated_delivery}</span>
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
