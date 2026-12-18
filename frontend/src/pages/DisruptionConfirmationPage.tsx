import { AlertTriangle, ShieldCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { NormalizedApiError } from "@/api/client";
import { useConfirmDisruptionMutation } from "@/api/disruptions";
import { IncidentSubNav } from "@/components/incidents/IncidentSubNav";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";

export function DisruptionConfirmationPage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const confirmMutation = useConfirmDisruptionMutation();
  const { disruption, handleDisruptionResult, networkInventory } = useIncidentContext();

  const [supplierId, setSupplierId] = useState(disruption?.supplier_id ?? "SUP-01");
  const [poNumber, setPoNumber] = useState(disruption?.po_number ?? "PO-2026-104");
  const [sku, setSku] = useState(disruption?.sku ?? "SKU-A4-WHT");
  const [affectedQty, setAffectedQty] = useState(String(disruption?.affected_qty ?? 1000));
  const [originalDelivery, setOriginalDelivery] = useState(
    disruption?.original_delivery ?? "2026-12-20",
  );
  const [revisedDelivery, setRevisedDelivery] = useState(
    disruption?.revised_delivery ?? "2026-12-25",
  );
  const [confirmedCheck, setConfirmedCheck] = useState(false);
  const [showRaw, setShowRaw] = useState(false);

  useEffect(() => {
    if (disruption) {
      if (disruption.supplier_id) setSupplierId(disruption.supplier_id);
      if (disruption.po_number) setPoNumber(disruption.po_number);
      if (disruption.sku) setSku(disruption.sku);
      if (disruption.affected_qty != null) setAffectedQty(String(disruption.affected_qty));
      if (disruption.original_delivery) setOriginalDelivery(disruption.original_delivery);
      if (disruption.revised_delivery) setRevisedDelivery(disruption.revised_delivery);
    }
  }, [disruption]);

  const handleConfirm = async (e: FormEvent) => {
    e.preventDefault();
    if (!disruption) return;
    try {
      const res = await confirmMutation.mutateAsync({
        disruptionId: disruption.id,
        payload: {
          supplier_id: supplierId.trim(),
          po_number: poNumber.trim(),
          sku: sku.trim(),
          affected_qty: Number(affectedQty),
          original_delivery: originalDelivery.trim(),
          revised_delivery: revisedDelivery.trim(),
          confirmed_by: "Michael Scott",
        },
      });
      handleDisruptionResult(res);
      notify({
        tone: "success",
        title: "Disruption Confirmed",
        description: `${res.disruption.id} is now ANALYZED and unlocked for planning.`,
      });
      navigate("/incidents");
    } catch (err) {
      const detailsErrors =
        err instanceof NormalizedApiError &&
        Array.isArray(err.details?.validation_errors) &&
        err.details.validation_errors.length > 0
          ? ` (${(err.details.validation_errors as string[]).join("; ")})`
          : "";
      const msg =
        err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}${detailsErrors}`
          : "Confirmation failed.";
      notify({ tone: "error", title: "Confirmation Failed", description: msg });
    }
  };

  const scrantonInv =
    networkInventory.find((w) => w.warehouse_code === (disruption?.warehouse_code ?? "WH-SCR")) ??
    networkInventory[0];

  return (
    <div className="flex max-w-[1040px] flex-col gap-6">
      <IncidentSubNav />

      {!disruption ? (
        <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 text-xs text-[var(--text-secondary)]">
          No disruption selected.{" "}
          <Link to="/incidents/intake" className="text-[var(--brand-primary)] underline">
            Go to Disruption Intake
          </Link>
          .
        </div>
      ) : (
        <>
          {/* Confidence Threshold Alert */}
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[var(--status-warning)]/60 bg-[var(--bg-card)] px-6 py-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="mt-0.5 h-5 w-5 text-[var(--status-warning)]" aria-hidden="true" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-sm font-semibold text-[var(--text-primary)]">
                    Confidence Threshold Alert · {disruption.status}
                  </h2>
                  <StatusPill
                    label={disruption.requires_confirmation ? "GATE BLOCKED" : "ANALYZED"}
                    tone={disruption.requires_confirmation ? "warning" : "success"}
                  />
                </div>
                <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                  Planning is blocked while status is NEEDS_CONFIRMATION. Verify extracted entities against ERP records.
                </p>
              </div>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => setShowRaw((v) => !v)}>
              {showRaw ? "Hide Raw Payload" : "View Raw Payload"}
            </Button>
          </div>

          {showRaw && disruption.raw_payload && (
            <pre className="overflow-x-auto rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 font-mono text-[11px] text-[var(--text-secondary)]">
              {disruption.raw_payload}
            </pre>
          )}

          {/* Warehouse Stock Baseline */}
          {scrantonInv && (
            <section className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                Warehouse Stock Baseline ({scrantonInv.warehouse_code})
              </h3>
              <div className="mt-3 grid grid-cols-3 gap-4 text-xs">
                <div>
                  <span className="text-[var(--text-muted)]">Physical</span>
                  <p className="font-mono text-base font-semibold text-[var(--text-primary)]">
                    {scrantonInv.physical} boxes
                  </p>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">Reserved</span>
                  <p className="font-mono text-base font-semibold text-[var(--text-primary)]">
                    {scrantonInv.reserved} boxes
                  </p>
                </div>
                <div>
                  <span className="text-[var(--text-muted)]">ATP</span>
                  <p className="font-mono text-base font-semibold text-[var(--status-success)]">
                    {scrantonInv.available_to_promise} boxes
                  </p>
                </div>
              </div>
            </section>
          )}

          {/* Extraction Review Form */}
          <form
            onSubmit={(e) => void handleConfirm(e)}
            className="flex flex-col gap-5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6"
          >
            <h3 className="font-headline text-base font-semibold text-[var(--text-primary)]">
              Disruption Extraction Review
            </h3>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-[var(--text-primary)]">Supplier ID</span>
                <Input value={supplierId} onChange={(e) => setSupplierId(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-[var(--text-primary)]">Purchase Order ID</span>
                <Input value={poNumber} onChange={(e) => setPoNumber(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-[var(--text-primary)]">Product SKU</span>
                <Input value={sku} onChange={(e) => setSku(e.target.value)} />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-[var(--text-primary)]">Affected Quantity (boxes)</span>
                <Input
                  type="number"
                  min={1}
                  value={affectedQty}
                  onChange={(e) => setAffectedQty(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-[var(--text-primary)]">Original Delivery Date</span>
                <Input
                  value={originalDelivery}
                  onChange={(e) => setOriginalDelivery(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1 text-xs">
                <span className="font-medium text-[var(--text-primary)]">Revised Delivery Date</span>
                <Input
                  value={revisedDelivery}
                  onChange={(e) => setRevisedDelivery(e.target.value)}
                />
              </label>
            </div>

            <label className="flex items-start gap-2.5 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3.5 text-xs">
              <input
                type="checkbox"
                checked={confirmedCheck}
                onChange={(e) => setConfirmedCheck(e.target.checked)}
                className="mt-0.5 accent-[var(--brand-primary)]"
              />
              <span className="text-[var(--text-primary)]">
                Extraction Confidence Override · Confirmed by Michael Scott (Operations Manager)
              </span>
            </label>

            <div className="flex items-center justify-end gap-3">
              <Button type="button" variant="outline" onClick={() => navigate("/incidents/intake")}>
                Reject Extraction
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={confirmMutation.isPending || !confirmedCheck}
              >
                <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                {confirmMutation.isPending ? "Confirming..." : "Confirm Disruption Data"}
              </Button>
            </div>
          </form>
        </>
      )}
    </div>
  );
}
