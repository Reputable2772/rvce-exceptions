import { FileText, Upload } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { NormalizedApiError } from "@/api/client";
import { useIngestDisruptionMutation } from "@/api/disruptions";
import { IncidentSubNav } from "@/components/incidents/IncidentSubNav";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";

export function DisruptionIntakePage() {
  const navigate = useNavigate();
  const { notify } = useToast();
  const ingestMutation = useIngestDisruptionMutation();
  const { handleDisruptionResult } = useIncidentContext();

  const [supplierId, setSupplierId] = useState("SUP-01");
  const [poNumber, setPoNumber] = useState("PO-2026-104");
  const [sku, setSku] = useState("SKU-A4-WHT");
  const [affectedQty, setAffectedQty] = useState("1000");
  const [revisedDelivery, setRevisedDelivery] = useState("2026-12-25");
  const reason = "Rail freight congestion in Erie delaying shipment by 5 days.";
  const [rawEmail, setRawEmail] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);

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
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[var(--text-primary)]">Supplier ID</span>
              <span className="text-[11px] text-[var(--text-muted)]">Assigned vendor code</span>
              <Input value={supplierId} onChange={(e) => setSupplierId(e.target.value)} />
            </label>
            <label className="flex flex-col gap-1 text-xs">
              <span className="font-medium text-[var(--text-primary)]">Purchase Order</span>
              <span className="text-[11px] text-[var(--text-muted)]">Linked procurement document</span>
              <Input value={poNumber} onChange={(e) => setPoNumber(e.target.value)} />
            </label>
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
