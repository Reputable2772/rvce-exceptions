import { AlertOctagon, ArrowRight, Box, CalendarClock, CheckCircle2, FileWarning, ShieldAlert, Truck } from "lucide-react";
import type { DisruptionRecord, ImpactSummary } from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { formatQuantity } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface IncidentHeroBannerProps {
  disruption: DisruptionRecord | null;
  impactSummary: ImpactSummary | null;
  ordersAtRiskCount: number;
}

function getSeverityInfo(disruption: DisruptionRecord | null, ordersAtRiskCount: number) {
  if (!disruption) {
    return { label: "NOMINAL", color: "text-[#61DF84]", border: "border-[#61DF84]/30", bg: "bg-[#61DF84]/15" };
  }
  const delay = disruption.delay_days ?? 0;
  if (disruption.status === "RESOLVED") {
    return { label: "RESOLVED", color: "text-[#61DF84]", border: "border-[#61DF84]/30", bg: "bg-[#61DF84]/15" };
  }
  if (delay >= 7 || ordersAtRiskCount >= 3 || disruption.status === "NEEDS_CONFIRMATION") {
    return { label: "CRITICAL", color: "text-[#FC1D95]", border: "border-[#FC1D95]/40", bg: "bg-[#FC1D95]/15" };
  }
  if (delay >= 4 || ordersAtRiskCount >= 1) {
    return { label: "HIGH", color: "text-[#FFC047]", border: "border-[#FFC047]/40", bg: "bg-[#FFC047]/15" };
  }
  return { label: "MODERATE", color: "text-[#00A3FE]", border: "border-[#00A3FE]/40", bg: "bg-[#00A3FE]/15" };
}

export function IncidentHeroBanner({ disruption, impactSummary, ordersAtRiskCount }: IncidentHeroBannerProps) {
  const severity = getSeverityInfo(disruption, ordersAtRiskCount);

  if (!disruption) {
    return (
      <div className="rounded-xl border border-[#2D2929] bg-[#071426] p-5 text-white shadow-[0_6px_24px_rgba(7,20,38,0.12)]">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#61DF84]/15 text-[#61DF84] ring-1 ring-[#61DF84]/30">
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[10px] font-bold uppercase tracking-widest text-[#00A3FE]">
                  Incident Briefing
                </span>
                <span className="rounded-full border border-[#61DF84]/35 bg-[#61DF84]/15 px-2 py-0.5 text-[10px] font-semibold text-[#61DF84]">
                  NO ACTIVE DISRUPTION
                </span>
              </div>
              <h2 className="mt-1 text-base font-bold text-white">
                Supply Network Nominal — Ready for Disruption Intake
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                Ingest a supplier delay notice via email, selectable-text PDF, or preset below to activate blast-radius tracing and MILP recovery planning.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const isConfirmationPending =
    disruption.status === "NEEDS_CONFIRMATION" || disruption.requires_confirmation;

  return (
    <div className="relative overflow-hidden rounded-xl border border-[#00A3FE]/30 bg-[#071426] p-5 text-white shadow-[0_10px_30px_rgba(7,20,38,0.2)]">
      {/* Subtle top incident accent bar */}
      <div
        aria-hidden="true"
        className={cn(
          "absolute inset-x-0 top-0 h-1",
          isConfirmationPending || severity.label === "CRITICAL"
            ? "bg-gradient-to-r from-[#FC1D95] via-[#00A3FE] to-[#FC1D95]"
            : "bg-gradient-to-r from-[#00A3FE] to-[#61DF84]",
        )}
      />

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-widest text-[#00A3FE]">
              <AlertOctagon className="h-3.5 w-3.5" aria-hidden="true" />
              Active Incident Briefing
            </span>
            <span className="font-mono text-[11px] font-semibold text-slate-300">
              {disruption.id}
            </span>
            <span
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                severity.border,
                severity.bg,
                severity.color,
              )}
            >
              Severity: {severity.label}
            </span>
            <StatusPill
              label={disruption.status.replace(/_/g, " ")}
              tone={
                disruption.status === "RESOLVED"
                  ? "success"
                  : isConfirmationPending
                    ? "warning"
                    : "primary"
              }
            />
          </div>

          <h2 className="text-lg font-bold tracking-tight text-white">
            {disruption.supplier_name ?? disruption.supplier_id ?? "Unresolved Supplier"} —{" "}
            {disruption.po_number ?? "Pending PO"} ({disruption.sku ?? "Pending SKU"})
          </h2>
          {disruption.reason && (
            <p className="text-xs text-slate-300 max-w-3xl">{disruption.reason}</p>
          )}
        </div>

        {isConfirmationPending && (
          <div className="flex items-center gap-2 rounded-lg border border-[#FFC047]/45 bg-[#FFC047]/15 px-3 py-2 text-xs text-[#FFC047]">
            <FileWarning className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>Human confirmation required in Disruption Intake before solver planning.</span>
          </div>
        )}
      </div>

      {/* Key Incident Telemetry Grid */}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <div className="rounded-lg border border-white/10 bg-[#1B1919]/5 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <Truck className="h-3 w-3 text-[#00A3FE]" aria-hidden="true" />
            Supplier
          </p>
          <p className="mt-1 truncate text-xs font-bold text-white">
            {disruption.supplier_id ?? "Pending"}
          </p>
          <p className="truncate text-[10px] text-slate-400">
            {disruption.supplier_name ?? disruption.source_type}
          </p>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#1B1919]/5 px-3 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Purchase Order
          </p>
          <p className="mt-1 font-mono text-xs font-bold text-white">
            {disruption.po_number ?? "Pending"}
          </p>
          <p className="text-[10px] text-slate-400">Source: {disruption.source_type}</p>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#1B1919]/5 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <Box className="h-3 w-3 text-[#00A3FE]" aria-hidden="true" />
            Product &amp; Qty
          </p>
          <p className="mt-1 font-mono text-xs font-bold text-white">
            {disruption.sku ?? "Pending"}
          </p>
          <p className="text-[10px] text-slate-300 tabular-nums">
            {disruption.affected_qty !== null ? formatQuantity(disruption.affected_qty) : "—"}
          </p>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#1B1919]/5 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <CalendarClock className="h-3 w-3 text-[#FFC047]" aria-hidden="true" />
            Expected Delay
          </p>
          <p className="mt-1 text-sm font-bold tabular-nums text-[#FFC047]">
            {disruption.delay_days !== null ? `+${disruption.delay_days} days` : "Pending"}
          </p>
          <p className="flex items-center gap-1 truncate font-mono text-[10px] text-slate-400">
            <span>{disruption.original_delivery ?? "—"}</span>
            <ArrowRight className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
            <span>{disruption.revised_delivery ?? "—"}</span>
          </p>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#1B1919]/5 px-3 py-2.5">
          <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            <ShieldAlert className="h-3 w-3 text-[#FC1D95]" aria-hidden="true" />
            Orders At Risk
          </p>
          <p
            className={cn(
              "mt-1 text-sm font-bold tabular-nums",
              ordersAtRiskCount > 0 ? "text-[#FC1D95]" : "text-white",
            )}
          >
            {impactSummary ? ordersAtRiskCount : "—"}
          </p>
          <p className="text-[10px] text-slate-400">
            {impactSummary ? "Impacted orders" : "Awaiting impact"}
          </p>
        </div>

        <div className="rounded-lg border border-white/10 bg-[#1B1919]/5 px-3 py-2.5">
          <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Net Shortfall
          </p>
          <p className="mt-1 text-sm font-bold tabular-nums text-white">
            {impactSummary ? formatQuantity(impactSummary.net_shortfall_boxes) : "—"}
          </p>
          <p className="text-[10px] text-slate-400">
            {impactSummary ? "After warehouse ATP" : "Awaiting analysis"}
          </p>
        </div>
      </div>
    </div>
  );
}
