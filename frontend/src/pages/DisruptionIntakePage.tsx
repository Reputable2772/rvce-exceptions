import { FileText, Upload } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useSupplierReliabilityQuery } from "@/api/analytics";
import { NormalizedApiError } from "@/api/client";
import { useIngestDisruptionMutation } from "@/api/disruptions";
import type { SupplierPerformanceItem, SupplierPurchaseOrder } from "@/api/types";
import { IncidentSubNav } from "@/components/incidents/IncidentSubNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";
import { formatQuantity } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export function DisruptionIntakePage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const ingestMutation = useIngestDisruptionMutation();
  const { data: reliability } = useSupplierReliabilityQuery();
  const { handleDisruptionResult } = useIncidentContext();

  const [supplierId, setSupplierId] = useState("SUP-01");
  const [supplierFocused, setSupplierFocused] = useState(false);
  const [poNumber, setPoNumber] = useState("PO-2026-104");
  const [poFocused, setPoFocused] = useState(false);
  const [sku, setSku] = useState("SKU-A4-WHT");
  const [affectedQty, setAffectedQty] = useState("1000");
  const [revisedDelivery, setRevisedDelivery] = useState("2026-12-25");
  const reason = "Rail freight congestion in Erie delaying shipment by 5 days.";
  const [rawEmail, setRawEmail] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);

  const allSuppliers = reliability?.suppliers ?? [];
  const matchingSuppliers = useMemo(() => {
    const q = supplierId.trim().toLowerCase();
    if (!q) return allSuppliers;
    return allSuppliers.filter(
      (s) => s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q),
    );
  }, [allSuppliers, supplierId]);

  const activeSupplier = useMemo(
    () =>
      allSuppliers.find(
        (s) => s.code.toLowerCase() === supplierId.trim().toLowerCase(),
      ) ?? null,
    [allSuppliers, supplierId],
  );

  const applyPurchaseOrder = (po: SupplierPurchaseOrder, supCode?: string) => {
    if (supCode) setSupplierId(supCode);
    setPoNumber(po.po_number);
    setSku(po.sku);
    if (po.quantity > 0) setAffectedQty(String(po.quantity));
    setRevisedDelivery(po.revised_delivery ?? po.expected_delivery);
    setSupplierFocused(false);
    setPoFocused(false);
  };

  const supplierPos = useMemo(() => {
    const q = poNumber.trim().toLowerCase();
    const source = activeSupplier
      ? (activeSupplier.purchase_orders ?? []).map((po) => ({
          ...po,
          supplierCode: activeSupplier.code,
          supplierName: activeSupplier.name,
        }))
      : allSuppliers.flatMap((sup) =>
          (sup.purchase_orders ?? []).map((po) => ({
            ...po,
            supplierCode: sup.code,
            supplierName: sup.name,
          })),
        );
    if (!q || (activeSupplier && source.some((p) => p.po_number.toLowerCase() === q))) {
      return source;
    }
    return source.filter(
      (p) =>
        p.po_number.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.warehouse_code.toLowerCase().includes(q),
    );
  }, [activeSupplier, allSuppliers, poNumber]);

  const applySupplier = (sup: SupplierPerformanceItem) => {
    setSupplierId(sup.code);
    setSupplierFocused(false);
    const pos = sup.purchase_orders ?? [];
    const preferred = pos.find((p) => p.status === "DELAYED") ?? pos[0];
    if (preferred) {
      applyPurchaseOrder(preferred, sup.code);
    }
  };

  const runPreset = async (presetKey: "dunder_mifflin_5d" | "dunder_mifflin_ambiguous") => {
    try {
      const res = await ingestMutation.mutateAsync({
        source_type: "EMAIL",
        preset_key: presetKey,
      });
      handleDisruptionResult(res);
      notify({
        tone: res.disruption.requires_confirmation ? "warning" : "success",
        title: `Loaded Preset: ${presetKey}`,
        description: `Status: ${res.disruption.status}`,
      });
      navigate(res.disruption.requires_confirmation ? "/incidents/confirm" : "/incidents");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Preset ingest failed.";
      notify({ tone: "error", title: "Intake Failed", description: msg });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      let res;
      if (pdfFile) {
        const fd = new FormData();
        fd.append("source_type", "PDF");
        fd.append("file", pdfFile);
        res = await ingestMutation.mutateAsync(fd);
      } else {
        const composedText =
          rawEmail.trim() ||
          `Supplier ${supplierId} reports Purchase Order ${poNumber} for ${affectedQty} boxes of ${sku} is delayed; revised delivery ${revisedDelivery}. Reason: ${reason}`;
        res = await ingestMutation.mutateAsync({
          source_type: "EMAIL",
          raw_text: composedText,
          preset_key: null,
        });
      }
      handleDisruptionResult(res);
      notify({
        tone: res.disruption.requires_confirmation ? "warning" : "success",
        title: res.disruption.requires_confirmation
          ? "Confirmation Required"
          : "Disruption Analyzed",
        description: `Disruption ${res.disruption.id} (${res.disruption.status})`,
      });
      navigate(res.disruption.requires_confirmation ? "/incidents/confirm" : "/incidents");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Extraction failed.";
      notify({ tone: "error", title: "Extraction Engine Error", description: msg });
    }
  };

  return (
    <div className="flex max-w-[1040px] flex-col gap-6">
      <IncidentSubNav />

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] px-6 py-4">
        <div>
          <h2 className="font-headline text-lg font-semibold text-[var(--text-primary)]">
            Disruption Intake
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Paste a carrier notice, upload a selectable-text PDF manifest, or trigger a canonical Dunder Mifflin scenario.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void runPreset("dunder_mifflin_5d")}
            disabled={ingestMutation.isPending}
          >
            Dunder Mifflin 5d
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void runPreset("dunder_mifflin_ambiguous")}
            disabled={ingestMutation.isPending}
          >
            Ambiguous Preset
          </Button>
        </div>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-6">
        {/* Structured Parameters */}
        <section className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
          <h3 className="font-headline text-base font-semibold text-[var(--text-primary)]">
            Disruption Intake Parameters
          </h3>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="relative flex flex-col gap-1 text-xs">
              <label htmlFor="intake-supplier-id" className="font-medium text-[var(--text-primary)]">
                Supplier ID
              </label>
              <span className="text-[11px] text-[var(--text-muted)]">
                Type SUP- or vendor name to autofill supplier &amp; orders
              </span>
              <Input
                id="intake-supplier-id"
                value={supplierId}
                onFocus={() => setSupplierFocused(true)}
                onBlur={() => window.setTimeout(() => setSupplierFocused(false), 150)}
                onChange={(e) => {
                  setSupplierId(e.target.value);
                  setSupplierFocused(true);
                }}
                autoComplete="off"
              />
              {supplierFocused && matchingSuppliers.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Matching suppliers"
                  className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-72 overflow-y-auto rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xl"
                >
                  {matchingSuppliers.map((sup) => (
                    <div key={sup.code} className="border-b border-[var(--border-subtle)] last:border-b-0">
                      <button
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          applySupplier(sup);
                        }}
                        className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs hover:bg-[var(--bg-elevated)]"
                      >
                        <div>
                          <span className="font-mono font-semibold text-[var(--brand-tertiary)]">
                            {sup.code}
                          </span>
                          <span className="ml-2 font-medium text-[var(--text-primary)]">{sup.name}</span>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                          {sup.total_purchase_orders} POs •{" "}
                          {Math.round(sup.configured_reliability_score * 100)}%
                        </span>
                      </button>
                      {sup.purchase_orders && sup.purchase_orders.length > 0 && (
                        <div className="bg-[var(--bg-elevated)]/50 px-3 pb-2 pt-1 flex flex-col gap-1">
                          {sup.purchase_orders.map((po) => (
                            <button
                              key={`${sup.code}-${po.po_number}-${po.sku}`}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                applyPurchaseOrder(po, sup.code);
                              }}
                              className="flex w-full items-center justify-between rounded px-2 py-1 text-left font-mono text-[11px] text-[var(--text-secondary)] hover:bg-[var(--brand-soft)] hover:text-[var(--text-primary)]"
                            >
                              <span>
                                {po.po_number} · {po.sku} · {formatQuantity(po.quantity, "boxes")}
                              </span>
                              <span
                                className={cn(
                                  po.status === "DELAYED"
                                    ? "text-[var(--status-danger)]"
                                    : po.status === "DELIVERED"
                                      ? "text-[var(--status-success)]"
                                      : "text-[var(--status-warning)]",
                                )}
                              >
                                {po.warehouse_code} · {po.status}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="relative flex flex-col gap-1 text-xs">
              <label htmlFor="intake-po-number" className="font-medium text-[var(--text-primary)]">
                Purchase Order
              </label>
              <span className="text-[11px] text-[var(--text-muted)]">
                Select or type linked procurement document
              </span>
              <Input
                id="intake-po-number"
                value={poNumber}
                onFocus={() => setPoFocused(true)}
                onBlur={() => window.setTimeout(() => setPoFocused(false), 150)}
                onChange={(e) => {
                  setPoNumber(e.target.value);
                  setPoFocused(true);
                }}
                autoComplete="off"
              />
              {poFocused && supplierPos.length > 0 && (
                <div
                  role="listbox"
                  aria-label="Matching purchase orders"
                  className="absolute left-0 right-0 top-[calc(100%+4px)] z-30 max-h-60 overflow-y-auto rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-card)] shadow-xl"
                >
                  {supplierPos.map((po) => (
                    <button
                      key={`${po.supplierCode}-${po.po_number}-${po.sku}`}
                      type="button"
                      onMouseDown={(e) => {
                        e.preventDefault();
                        applyPurchaseOrder(po, po.supplierCode);
                      }}
                      className="flex w-full items-center justify-between gap-2 border-b border-[var(--border-subtle)] px-3 py-2 text-left text-xs last:border-b-0 hover:bg-[var(--bg-elevated)]"
                    >
                      <div className="font-mono">
                        <span className="font-semibold text-[var(--text-primary)]">{po.po_number}</span>
                        <span className="ml-2 text-[var(--text-secondary)]">
                          {po.sku} · {formatQuantity(po.quantity, "boxes")}
                        </span>
                      </div>
                      <span className="font-mono text-[11px] text-[var(--brand-tertiary)]">
                        {po.supplierCode} → {po.warehouse_code}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[var(--text-primary)]">Product SKU</span>
              <span className="text-[11px] text-[var(--text-muted)]">Catalog item identifier</span>
              <Input value={sku} onChange={(e) => setSku(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[var(--text-primary)]">Affected Quantity (boxes)</span>
              <span className="text-[11px] text-[var(--text-muted)]">Physical units impacted by delay</span>
              <Input
                type="number"
                min={1}
                value={affectedQty}
                onChange={(e) => setAffectedQty(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[var(--text-primary)]">Revised Delivery Date</span>
              <span className="text-[11px] text-[var(--text-muted)]">Updated carrier estimate</span>
              <Input
                value={revisedDelivery}
                onChange={(e) => setRevisedDelivery(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs md:col-span-2">
              <span className="font-medium text-[var(--text-primary)]">Disruption Reason / Raw Notice</span>
              <span className="text-[11px] text-[var(--text-muted)]">
                Optional raw email body (overrides structured fields above if provided)
              </span>
              <textarea
                rows={3}
                value={rawEmail}
                onChange={(e) => setRawEmail(e.target.value)}
                placeholder={reason}
                className="w-full rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--brand-primary)] focus:outline-none"
              />
            </label>
          </div>
        </section>

        {/* Carrier Notice / PDF Upload */}
        <section className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
          <h3 className="font-headline text-base font-semibold text-[var(--text-primary)]">
            Attach Carrier Notice, Email, or PDF Manifest
          </h3>
          <label className="mt-4 flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[6px] border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-8 text-center hover:border-[var(--brand-primary)]">
            <FileText className="h-7 w-7 text-[var(--brand-tertiary)]" aria-hidden="true" />
            <span className="text-xs font-medium text-[var(--text-primary)]">
              {pdfFile ? pdfFile.name : "Select a selectable-text PDF manifest (.pdf)"}
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              Leave empty to extract from the structured parameters or raw notice above.
            </span>
            <input
              type="file"
              accept="application/pdf"
              className="hidden"
              onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
            />
          </label>
        </section>

        <div className="flex items-center justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setRawEmail("");
              setPdfFile(null);
              navigate("/incidents");
            }}
          >
            Discard Draft
          </Button>
          <Button type="submit" variant="primary" disabled={ingestMutation.isPending}>
            <Upload className="h-4 w-4" aria-hidden="true" />
            {ingestMutation.isPending ? "Running Extraction..." : "Run Extraction Engine"}
          </Button>
        </div>
      </form>
    </div>
  );
}
