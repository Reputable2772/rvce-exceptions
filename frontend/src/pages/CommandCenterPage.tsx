import { useQuery } from "@tanstack/react-query";
import { ArrowRight, BarChart3, ChevronRight, Shield } from "lucide-react";
import { Link } from "react-router-dom";
import { useSdgAlignmentQuery } from "@/api/analytics";
import { isEndpointUnavailableError } from "@/api/client";
import { BASELINE_CACHE_KEY, useOverviewQuery } from "@/api/overview";
import type { BaselineComparison } from "@/api/types";
import { ManualVsMilpChart } from "@/components/audit/ManualVsMilpChart";
import { SdgAlignmentSummaryCard } from "@/components/audit/SdgAlignmentSummaryCard";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Skeleton } from "@/components/ui/skeleton";
import { useIncidentContext } from "@/context/IncidentContext";
import { formatQuantity, formatUsd } from "@/lib/formatters";

export function CommandCenterPage() {
  const {
    data: overview,
    isLoading,
    error,
    refetch,
  } = useOverviewQuery();
  const { disruption: contextDisruption, selectedPlan, impactSummary } = useIncidentContext();
  const { data: sdgData, isLoading: sdgLoading } = useSdgAlignmentQuery();
  const { data: baseline } = useQuery<BaselineComparison | null>({
    queryKey: BASELINE_CACHE_KEY,
    queryFn: () => null,
    enabled: false,
  });

  if (isEndpointUnavailableError(error)) {
    return (
      <EndpointUnavailableState
        title="Overview Endpoint Unavailable"
        endpoint="GET /api/v1/overview"
        isUnavailable
        description="GET /api/v1/overview is unreachable. Ensure the Fastify backend is running on port 8000."
        onRetry={() => void refetch()}
      />
    );
  }

  const primaryDisruption = contextDisruption ?? overview?.active_disruptions?.[0] ?? null;
  const warehouses = overview?.warehouses ?? [];
  const orders = overview?.customer_orders ?? [];

  const scrantonRow =
    warehouses.find((w) => w.warehouse_code === (primaryDisruption?.warehouse_code ?? "WH-SCR")) ??
    warehouses[0];

  const totalPhysical = scrantonRow?.physical ?? warehouses.reduce((s, w) => s + w.physical, 0);
  const totalReserved = scrantonRow?.reserved ?? warehouses.reduce((s, w) => s + w.reserved, 0);
  const totalAtp =
    scrantonRow?.available_to_promise ??
    warehouses.reduce((s, w) => s + w.available_to_promise, 0);

  const atRiskOrders = orders.filter((o) => {
    const st = o.risk_status ?? o.status;
    return st === "AT_RISK" || st === "DELAYED";
  });

  const shortfallBoxes = impactSummary?.net_shortfall_boxes ?? 0;

  return (
    <div className="flex max-w-[1200px] flex-col gap-6">
      {/* 1. Non-dismissible Warning / Strategy Banner */}
      <div
        role="region"
        aria-label="Recovery Strategy Evaluated"
        className="flex flex-wrap items-center justify-between gap-4 rounded-[8px] border border-[var(--brand-primary)] bg-[#41141D] px-6 py-4"
      >
        <div className="flex items-start gap-4">
          <Shield className="mt-0.5 h-6 w-6 shrink-0 text-[var(--status-warning)]" aria-hidden="true" />
          <div className="flex flex-col gap-1">
            <h2 className="text-sm font-semibold text-[var(--text-primary)]">
              {selectedPlan
                ? `Recovery Strategy Evaluated (${selectedPlan.objective})`
                : primaryDisruption
                  ? `Active Disruption: ${primaryDisruption.po_number ?? primaryDisruption.id}`
                  : "Supply Chain Nominal — Ready for Disruption Intake"}
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              {selectedPlan
                ? `Recommended ${selectedPlan.objective} plan requires ${formatUsd(selectedPlan.estimated_cost_usd)} across ${selectedPlan.completion_hours} hours to safeguard ${selectedPlan.orders_protected_count} affected orders.`
                : primaryDisruption
                  ? `${primaryDisruption.supplier_name ?? primaryDisruption.supplier_id ?? "Supplier"} reported a ${primaryDisruption.delay_days ?? 0}d delay on ${primaryDisruption.sku ?? "SKU"}.`
                  : "Ingest a supplier delay notice, confirm uncertain fields, and run HiGHS MILP recovery optimization."}
            </p>
          </div>
        </div>
        <Link
          to={selectedPlan ? "/incidents/approval" : primaryDisruption ? "/incidents/planning" : "/incidents/intake"}
          className="inline-flex shrink-0 items-center justify-center rounded-[4px] border border-[var(--brand-primary)] bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-[var(--brand-primary-fg)] transition-opacity hover:opacity-90"
        >
          {selectedPlan ? "Review Plan" : primaryDisruption ? "Generate Plans" : "Register Disruption"}
        </Link>
      </div>

      {/* 1b. Differentiated Summary & Analytics: Manual vs MILP Baseline & Sustainability / SDG */}
      <section
        aria-label="Summary and Analytics"
        className="rounded-[8px] border border-[var(--brand-tertiary)]/35 bg-[var(--bg-elevated)]/65 p-5 flex flex-col gap-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--brand-tertiary)]/15 text-[var(--brand-tertiary)]">
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <h2 className="font-headline text-sm font-semibold text-[var(--text-primary)]">
                Summary &amp; Analytics · Baseline &amp; SDG Impact
              </h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                Manual vs. MILP recovery comparison and SDG 9 / 12 / 13 measured vs. estimated outcomes.
              </p>
            </div>
          </div>
          <Link
            to="/audit/analytics"
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-tertiary)] hover:underline"
          >
            Full Audit &amp; Analytics
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          <div className="lg:col-span-6">
            <ManualVsMilpChart baseline={baseline ?? overview?.baseline_comparison ?? null} />
          </div>
          <div className="lg:col-span-6">
            <SdgAlignmentSummaryCard sdgData={sdgData} isLoading={sdgLoading} />
          </div>
        </div>
      </section>

      {/* 2. Live Status Card: Critical Incident Workspace */}
      <article className="flex flex-col gap-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex flex-col gap-1">
            <div className="flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${primaryDisruption ? "bg-[var(--status-danger)]" : "bg-[var(--status-success)]"}`}
                aria-hidden="true"
              />
              <span className="text-xs font-medium uppercase tracking-wider text-[var(--status-danger)]">
                Critical Incident Workspace
              </span>
            </div>
            {isLoading ? (
              <Skeleton className="mt-1 h-7 w-72" />
            ) : (
              <h2 className="font-headline text-xl font-semibold text-[var(--text-primary)]">
                {primaryDisruption
                  ? `${primaryDisruption.supplier_name ?? primaryDisruption.supplier_id ?? "Active Supplier"} — ${primaryDisruption.reason ?? "Transit Delay"}`
                  : "No Active Critical Disruptions"}
              </h2>
            )}
            <p className="font-mono text-xs text-[var(--text-secondary)]">
              {primaryDisruption
                ? `${primaryDisruption.warehouse_code ?? "WH-SCR"} · ${primaryDisruption.sku ?? "SKU-A4-WHT"} · ${primaryDisruption.po_number ?? primaryDisruption.id}`
                : "Dunder Mifflin Paper Distribution Network (WH-SCR, WH-STM, WH-NSH)"}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {primaryDisruption && (
              <span className="inline-flex items-center rounded-[4px] border border-[var(--status-danger)] bg-[var(--brand-soft)] px-2.5 py-1 text-xs font-medium text-[var(--status-danger)]">
                {primaryDisruption.status} · Revised ETA{" "}
                {primaryDisruption.revised_delivery ?? "Pending"}
              </span>
            )}
            <Link
              to="/incidents/intake"
              className="inline-flex items-center justify-center rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-4 py-2 text-sm font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-card)]"
            >
              Register Disruption
            </Link>
            <Link
              to="/incidents"
              className="inline-flex items-center justify-center rounded-[4px] border border-[var(--brand-primary)] bg-[var(--brand-primary)] px-4 py-2 text-sm font-medium text-[var(--brand-primary-fg)] transition-opacity hover:opacity-90"
            >
              Open Workspace
            </Link>
          </div>
        </header>

        <div className="grid grid-cols-1 gap-4 border-t border-[var(--border-subtle)] pt-4 md:grid-cols-3">
          <div className="flex flex-col gap-1 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Affected Quantity</span>
            <span className="font-headline text-xl font-semibold tabular-nums text-[var(--text-primary)]">
              {primaryDisruption?.affected_qty != null
                ? formatQuantity(primaryDisruption.affected_qty, "boxes")
                : "0 boxes"}
            </span>
          </div>
          <div className="flex flex-col gap-1 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
            <span className="text-xs font-medium text-[var(--text-secondary)]">At-Risk Orders</span>
            <span className="font-headline text-xl font-semibold tabular-nums text-[var(--status-danger)]">
              {atRiskOrders.length} orders
            </span>
          </div>
          <div className="flex flex-col gap-1 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4">
            <span className="text-xs font-medium text-[var(--text-secondary)]">Net Shortfall</span>
            <span className="font-headline text-xl font-semibold tabular-nums text-[var(--status-warning)]">
              {formatQuantity(shortfallBoxes, "boxes")}
            </span>
          </div>
        </div>
      </article>

      {/* 3. Four Stat Tiles */}
      <section aria-label="Operational Indicators" className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <article className="flex flex-col gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <header className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-[var(--text-secondary)]">Physical Stock</h3>
            <span className="font-mono text-xs text-[var(--brand-tertiary)]">
              {scrantonRow?.warehouse_code ?? "ALL"}
            </span>
          </header>
          <div className="flex items-baseline gap-2">
            <span className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {totalPhysical.toLocaleString()}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">Boxes</span>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            Source: {scrantonRow?.stock_source ?? "SEED_DEMO"}
          </p>
        </article>

        <article className="flex flex-col gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <header className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-[var(--text-secondary)]">Reserved Stock</h3>
            <span className="font-mono text-xs text-[var(--status-warning)]">COMMITTED</span>
          </header>
          <div className="flex items-baseline gap-2">
            <span className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {totalReserved.toLocaleString()}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">Committed stock</span>
          </div>
          <p className="text-xs text-[var(--text-muted)]">allocated to open orders</p>
        </article>

        <article className="flex flex-col gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <header className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-[var(--text-secondary)]">Available to Promise</h3>
            <span className="font-mono text-xs text-[var(--brand-primary)]">ATP</span>
          </header>
          <div className="flex items-baseline gap-2">
            <span className="font-headline text-2xl font-bold tabular-nums text-[var(--brand-primary)]">
              {totalAtp.toLocaleString()}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">ATP threshold</span>
          </div>
          <p className="text-xs text-[var(--text-muted)]">net after safety buffer</p>
        </article>

        <article className="flex flex-col gap-2 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4">
          <header className="flex items-center justify-between">
            <h3 className="text-xs font-medium text-[var(--text-secondary)]">Active Disruption</h3>
            <span className="font-mono text-xs text-[var(--status-warning)]">
              {primaryDisruption?.supplier_id ?? "NONE"}
            </span>
          </header>
          <div className="flex items-baseline gap-2">
            <span className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
              {primaryDisruption?.delay_days ?? 0}
            </span>
            <span className="text-xs text-[var(--text-secondary)]">Days</span>
          </div>
          <p className="text-xs text-[var(--text-muted)]">
            {primaryDisruption?.po_number ?? "No active delay"}
          </p>
        </article>
      </section>

      {/* 4. At-Risk Customer Orders Table */}
      <section className="flex flex-col gap-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6">
        <header className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <h3 className="font-headline text-base font-semibold text-[var(--text-primary)]">
              At-Risk Customer Orders
            </h3>
            <StatusPill
              label={`${atRiskOrders.length} Exposed`}
              tone={atRiskOrders.length > 0 ? "critical" : "success"}
              showDot={false}
            />
          </div>
          <Link
            to="/incidents"
            className="inline-flex items-center gap-1 text-xs font-medium text-[var(--brand-primary)] hover:underline"
          >
            View all orders
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </header>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
              <tr>
                <th className="py-2 pr-3 font-medium">Order</th>
                <th className="py-2 pr-3 font-medium">Customer</th>
                <th className="py-2 pr-3 font-medium">Warehouse / SKU</th>
                <th className="py-2 pr-3 font-medium">Qty</th>
                <th className="py-2 pr-3 font-medium">Deadline</th>
                <th className="py-2 text-right font-medium">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {(atRiskOrders.length > 0 ? atRiskOrders : orders.slice(0, 5)).map((o) => {
                const st = o.risk_status ?? o.status ?? "ON_TRACK";
                return (
                  <tr key={o.order_number} className="hover:bg-[var(--bg-elevated)]">
                    <td className="py-2.5 pr-3 font-mono font-semibold text-[var(--text-primary)]">
                      {o.order_number}
                    </td>
                    <td className="py-2.5 pr-3 text-[var(--text-primary)]">{o.customer_name}</td>
                    <td className="py-2.5 pr-3 font-mono text-[var(--text-secondary)]">
                      {o.warehouse_code ?? "WH-SCR"} · {o.sku}
                    </td>
                    <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--text-primary)]">
                      {o.quantity} boxes
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[var(--text-secondary)]">
                      {o.delivery_deadline}
                    </td>
                    <td className="py-2.5 text-right">
                      <StatusPill
                        label={st}
                        tone={
                          st === "AT_RISK" || st === "DELAYED"
                            ? "critical"
                            : st === "PROTECTED" || st === "SAFE"
                              ? "success"
                              : "neutral"
                        }
                      />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-secondary)]">
          <span>Need to test a custom delay scenario or upload a carrier PDF?</span>
          <Link
            to="/incidents/intake"
            className="inline-flex items-center gap-1 font-medium text-[var(--brand-tertiary)] hover:underline"
          >
            Go to Disruption Intake
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>
    </div>
  );
}
