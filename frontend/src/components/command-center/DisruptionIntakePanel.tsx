import { AlertTriangle, CheckCircle2, FileText, Mail, ShieldCheck, Sparkles, Upload } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { isEndpointUnavailableError, NormalizedApiError } from "@/api/client";
import { useConfirmDisruptionMutation, useIngestDisruptionMutation } from "@/api/disruptions";
import type { DisruptionIngestResponse, DisruptionRecord } from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Textarea } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { formatQuantity } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface DisruptionIntakePanelProps {
  activeDisruption: DisruptionRecord | null;
  onDisruptionResult: (response: DisruptionIngestResponse) => void;
}

const SAMPLE_PRESETS = [
  {
    key: "dunder_mifflin_5d" as const,
    label: "Seeded 5-Day Delay (Clear)",
    description: "Loads the canonical backend delay notice preset for validation.",
  },
  {
    key: "dunder_mifflin_ambiguous" as const,
    label: "Ambiguous Notice (Gate Test)",
    description: "Loads an incomplete message to exercise the human confirmation gate.",
  },
];

export function DisruptionIntakePanel({
  activeDisruption,
  onDisruptionResult,
}: DisruptionIntakePanelProps) {
  const { notify } = useToast();
  const ingestMutation = useIngestDisruptionMutation();
  const confirmMutation = useConfirmDisruptionMutation();

  const [tab, setTab] = useState<"email" | "pdf" | "preset">("email");
  const [rawText, setRawText] = useState("");
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [isDraggingPdf, setIsDraggingPdf] = useState(false);
  const [lastError, setLastError] = useState<string | null>(null);
  const [endpointMissing, setEndpointMissing] = useState(false);

  const [confirmForm, setConfirmForm] = useState({
    supplier_id: "",
    po_number: "",
    sku: "",
    affected_qty: "",
    original_delivery: "",
    revised_delivery: "",
    confirmed_by: "Michael Scott",
  });

  useEffect(() => {
    if (!activeDisruption) return;
    setConfirmForm({
      supplier_id: activeDisruption.supplier_id ?? "",
      po_number: activeDisruption.po_number ?? "",
      sku: activeDisruption.sku ?? "",
      affected_qty:
        activeDisruption.affected_qty !== null && activeDisruption.affected_qty !== undefined
          ? String(activeDisruption.affected_qty)
          : "",
      original_delivery: activeDisruption.original_delivery ?? "",
      revised_delivery: activeDisruption.revised_delivery ?? "",
      confirmed_by: activeDisruption.confirmed_by ?? "Michael Scott",
    });
  }, [activeDisruption]);

  const handleIngestError = (err: unknown) => {
    if (isEndpointUnavailableError(err)) {
      setEndpointMissing(true);
      const msg =
        "POST /api/v1/disruptions/ingest is not yet implemented on the backend server.";
      setLastError(msg);
      notify({ tone: "warning", title: "Ingest Endpoint Unavailable", description: msg });
      return;
    }
    setEndpointMissing(false);
    const message =
      err instanceof NormalizedApiError
        ? `${err.code}: ${err.message}`
        : err instanceof Error
          ? err.message
          : "Failed to ingest disruption.";
    setLastError(message);
    notify({ tone: "error", title: "Disruption Intake Failed", description: message });
  };

  const handleEmailSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!rawText.trim()) return;
    setLastError(null);
    try {
      const res = await ingestMutation.mutateAsync({
        source_type: "EMAIL",
        raw_text: rawText.trim(),
        preset_key: null,
      });
      setEndpointMissing(false);
      onDisruptionResult(res);
      notify({
        tone: res.disruption.requires_confirmation ? "warning" : "success",
        title: res.disruption.requires_confirmation
          ? "Confirmation Required"
          : "Disruption Analyzed",
        description: res.disruption.requires_confirmation
          ? "Critical fields have low confidence or failed lookup. Confirm before planning."
          : `Disruption ${res.disruption.id} analyzed and blast radius computed.`,
      });
    } catch (err) {
      handleIngestError(err);
    }
  };

  const handlePdfSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!pdfFile) return;
    setLastError(null);
    const formData = new FormData();
    formData.append("source_type", "PDF");
    formData.append("file", pdfFile);
    try {
      const res = await ingestMutation.mutateAsync(formData);
      setEndpointMissing(false);
      onDisruptionResult(res);
      notify({
        tone: res.disruption.requires_confirmation ? "warning" : "success",
        title: "PDF Disruption Processed",
        description: `Extracted from ${pdfFile.name} (${res.disruption.status}).`,
      });
    } catch (err) {
      handleIngestError(err);
    }
  };

  const handlePresetTrigger = async (
    presetKey: "dunder_mifflin_5d" | "dunder_mifflin_ambiguous",
  ) => {
    setLastError(null);
    try {
      const res = await ingestMutation.mutateAsync({
        source_type: "EMAIL",
        preset_key: presetKey,
      });
      setEndpointMissing(false);
      onDisruptionResult(res);
      notify({
        tone: res.disruption.requires_confirmation ? "warning" : "success",
        title: `Loaded Preset: ${presetKey}`,
        description: `Status: ${res.disruption.status}`,
      });
    } catch (err) {
      handleIngestError(err);
    }
  };

  const handleConfirmSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeDisruption) return;
    setLastError(null);
    try {
      const res = await confirmMutation.mutateAsync({
        disruptionId: activeDisruption.id,
        payload: {
          supplier_id: confirmForm.supplier_id.trim(),
          po_number: confirmForm.po_number.trim(),
          sku: confirmForm.sku.trim(),
          affected_qty: Number(confirmForm.affected_qty),
          original_delivery: confirmForm.original_delivery.trim(),
          revised_delivery: confirmForm.revised_delivery.trim(),
          confirmed_by: confirmForm.confirmed_by.trim() || "Michael Scott",
        },
      });
      onDisruptionResult(res);
      notify({
        tone: "success",
        title: "Disruption Confirmed",
        description: `Disruption ${res.disruption.id} validated and moved to ANALYZED.`,
      });
    } catch (err) {
      const message =
        err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}`
          : err instanceof Error
            ? err.message
            : "Confirmation failed.";
      setLastError(message);
      notify({ tone: "error", title: "Confirmation Failed", description: message });
    }
  };

  const needsConfirmation =
    activeDisruption?.status === "NEEDS_CONFIRMATION" ||
    activeDisruption?.requires_confirmation === true;

  const confidenceBadge = (field: string) => {
    const score = activeDisruption?.field_confidences?.[field];
    if (score === undefined || score === null) return null;
    const pct = Math.round(score * 100);
    const low = score < 0.8;
    return (
      <span
        className={cn(
          "rounded-full px-2 py-0.5 font-mono text-[10px] font-medium tabular-nums border",
          low
            ? "bg-[#E9A23B]/12 text-[#B87414] border-[#E9A23B]/35"
            : "bg-[#159B72]/10 text-[#159B72] border-[#159B72]/25",
        )}
      >
        {pct}% conf
      </span>
    );
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <CardTitle>Disruption Intake</CardTitle>
          {activeDisruption && (
            <StatusPill
              label={activeDisruption.status}
              tone={needsConfirmation ? "warning" : "success"}
            />
          )}
        </div>
        <CardDescription>
          Ingest supplier delay notices via email text, selectable-text PDF, or backend presets.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-4">
        <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
          <TabsList className="w-full grid grid-cols-3">
            <TabsTrigger value="email">
              <Mail className="h-3 w-3" aria-hidden="true" />
              Email
            </TabsTrigger>
            <TabsTrigger value="pdf">
              <FileText className="h-3 w-3" aria-hidden="true" />
              PDF
            </TabsTrigger>
            <TabsTrigger value="preset">
              <Sparkles className="h-3 w-3" aria-hidden="true" />
              Presets
            </TabsTrigger>
          </TabsList>

          <TabsContent value="email">
            <form onSubmit={handleEmailSubmit} className="space-y-2.5">
              <Textarea
                aria-label="Supplier delay message"
                placeholder="Paste supplier email or delay notice (PO number, SKU, quantity, original & revised ETA)..."
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
              />
              <Button
                type="submit"
                variant="primary"
                size="sm"
                className="w-full"
                isLoading={ingestMutation.isPending}
                disabled={!rawText.trim()}
              >
                Analyze Disruption Message
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="pdf">
            <form onSubmit={handlePdfSubmit} className="space-y-2.5">
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDraggingPdf(true);
                }}
                onDragLeave={() => setIsDraggingPdf(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDraggingPdf(false);
                  const dropped = e.dataTransfer.files?.[0];
                  if (dropped) setPdfFile(dropped);
                }}
                className={cn(
                  "flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed px-3 py-5 text-center transition-all duration-150",
                  isDraggingPdf
                    ? "border-[#0877D1] bg-[#E4F1FF]/70 scale-[1.01]"
                    : "border-[#DCE6F2] bg-[#F8FBFF] hover:border-[#0877D1] hover:bg-[#E4F1FF]/40",
                )}
              >
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-white border border-[#DCE6F2] text-[#0877D1] shadow-2xs">
                  <Upload className="h-4 w-4" aria-hidden="true" />
                </div>
                <span className="mt-2 text-xs font-medium text-[#102747]">
                  {pdfFile ? pdfFile.name : "Select or drop selectable-text .pdf notice"}
                </span>
                <span className="mt-0.5 text-[10px] text-[#8290A3]">
                  Parsed via backend unpdf pipeline
                </span>
                <input
                  type="file"
                  accept="application/pdf,.pdf"
                  className="sr-only"
                  onChange={(e) => setPdfFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                className="w-full"
                isLoading={ingestMutation.isPending}
                disabled={!pdfFile}
              >
                Upload &amp; Extract PDF
              </Button>
            </form>
          </TabsContent>

          <TabsContent value="preset" className="space-y-2">
            {SAMPLE_PRESETS.map((preset) => (
              <div
                key={preset.key}
                className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB]/70 p-3"
              >
                <p className="text-xs font-semibold text-[#172338]">{preset.label}</p>
                <p className="mt-0.5 text-[11px] text-[#52627A]">{preset.description}</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-2.5 w-full"
                  isLoading={ingestMutation.isPending}
                  onClick={() => void handlePresetTrigger(preset.key)}
                >
                  Trigger Backend Preset
                </Button>
              </div>
            ))}
          </TabsContent>
        </Tabs>

        {/* Inline Error / Unavailable Notice */}
        {lastError && (
          <div
            role="alert"
            className={cn(
              "rounded-lg border px-3 py-2.5 text-[11px] leading-relaxed",
              endpointMissing
                ? "border-[#E9A23B]/40 bg-[#E9A23B]/10 text-[#B87414]"
                : "border-[#E45B6B]/40 bg-[#E45B6B]/10 text-[#E45B6B]",
            )}
          >
            <p className="font-semibold">
              {endpointMissing ? "Backend Route Not Yet Available" : "Intake Error"}
            </p>
            <p className="mt-0.5 text-[#172338]">{lastError}</p>
          </div>
        )}

        {/* Extracted Disruption Summary & Human Confirmation Gate */}
        {activeDisruption && (
          <div className="space-y-3 rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-3.5">
            <div className="flex items-center justify-between gap-2 border-b border-[#DCE4EE] pb-2">
              <div className="flex items-center gap-1.5">
                {needsConfirmation ? (
                  <AlertTriangle className="h-3.5 w-3.5 text-[#E9A23B]" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5 text-[#159B72]" aria-hidden="true" />
                )}
                <span className="text-xs font-semibold text-[#172338]">
                  {needsConfirmation ? "Human Confirmation Required" : "Extracted Disruption"}
                </span>
              </div>
              <span className="font-mono text-[10px] text-[#52627A]">
                {activeDisruption.extraction_mode ?? activeDisruption.source_type}
              </span>
            </div>

            {needsConfirmation ? (
              <form onSubmit={handleConfirmSubmit} className="space-y-2.5">
                <p className="text-[11px] font-medium text-[#B87414]">
                  Planning is blocked until flagged fields are verified against database records.
                </p>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="cf-supplier" className="text-[#52627A]">
                      Supplier ID
                    </label>
                    {confidenceBadge("supplier_id")}
                  </div>
                  <Input
                    id="cf-supplier"
                    value={confirmForm.supplier_id}
                    onChange={(e) =>
                      setConfirmForm((p) => ({ ...p, supplier_id: e.target.value }))
                    }
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="cf-po" className="text-[#52627A]">
                        PO Number
                      </label>
                      {confidenceBadge("po_number")}
                    </div>
                    <Input
                      id="cf-po"
                      value={confirmForm.po_number}
                      onChange={(e) =>
                        setConfirmForm((p) => ({ ...p, po_number: e.target.value }))
                      }
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <label htmlFor="cf-sku" className="text-[#52627A]">
                        Product SKU
                      </label>
                      {confidenceBadge("sku")}
                    </div>
                    <Input
                      id="cf-sku"
                      value={confirmForm.sku}
                      onChange={(e) => setConfirmForm((p) => ({ ...p, sku: e.target.value }))}
                      required
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <label htmlFor="cf-qty" className="text-[#52627A]">
                      Affected Quantity (boxes)
                    </label>
                    {confidenceBadge("affected_qty")}
                  </div>
                  <Input
                    id="cf-qty"
                    type="number"
                    min={1}
                    value={confirmForm.affected_qty}
                    onChange={(e) =>
                      setConfirmForm((p) => ({ ...p, affected_qty: e.target.value }))
                    }
                    required
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <label htmlFor="cf-orig" className="text-[11px] text-[#52627A]">
                      Original ETA
                    </label>
                    <Input
                      id="cf-orig"
                      type="date"
                      value={confirmForm.original_delivery}
                      onChange={(e) =>
                        setConfirmForm((p) => ({ ...p, original_delivery: e.target.value }))
                      }
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="cf-rev" className="text-[11px] text-[#52627A]">
                      Revised ETA
                    </label>
                    <Input
                      id="cf-rev"
                      type="date"
                      value={confirmForm.revised_delivery}
                      onChange={(e) =>
                        setConfirmForm((p) => ({ ...p, revised_delivery: e.target.value }))
                      }
                      required
                    />
                  </div>
                </div>

                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  className="w-full"
                  isLoading={confirmMutation.isPending}
                >
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  Confirm &amp; Unlock Analysis
                </Button>
              </form>
            ) : (
              <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-[11px]">
                <div>
                  <dt className="text-[#8290A3]">Supplier</dt>
                  <dd className="font-medium text-[#172338]">
                    {activeDisruption.supplier_name ?? activeDisruption.supplier_id ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#8290A3]">Purchase Order</dt>
                  <dd className="font-mono font-medium text-[#172338]">
                    {activeDisruption.po_number ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#8290A3]">Product SKU</dt>
                  <dd className="font-mono text-[#172338]">{activeDisruption.sku ?? "—"}</dd>
                </div>
                <div>
                  <dt className="text-[#8290A3]">Delayed Qty</dt>
                  <dd className="font-medium tabular-nums text-[#172338]">
                    {formatQuantity(activeDisruption.affected_qty)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#8290A3]">Original ETA</dt>
                  <dd className="tabular-nums text-[#172338]">
                    {activeDisruption.original_delivery ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#8290A3]">Revised ETA</dt>
                  <dd className="tabular-nums text-[#E45B6B] font-semibold">
                    {activeDisruption.revised_delivery ?? "—"}
                    {activeDisruption.delay_days !== null &&
                      ` (+${activeDisruption.delay_days}d)`}
                  </dd>
                </div>
              </dl>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
