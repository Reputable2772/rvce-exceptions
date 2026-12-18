import { Boxes, Info, PackageCheck, ShieldCheck, Truck } from "lucide-react";
import { useMemo } from "react";
import { isEndpointUnavailableError } from "@/api/client";
import type {
  AffectedOrder,
  AuditLogEntry,
  BaselineComparison,
  NetworkInventoryItem,
} from "@/api/types";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatQuantity, formatUsd } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface DistributorEfficiencyPanelProps {
  warehouses: NetworkInventoryItem[] | undefined;
  orders: AffectedOrder[] | undefined;
  auditLogs: AuditLogEntry[] | undefined;
  baseline: BaselineComparison | null;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

interface WarehouseEfficiencyRow {
  warehouseCode: string;
  warehouseName: string;
  physicalBoxes: number;
  reservedBoxes: number;
  atpBoxes: number;
  utilisationPct: number | null;
  totalOrders: number;
  protectedOrders: number;
  atRiskOrDelayedOrders: number;
  orderedBoxes: number;
  allocatedBoxes: number;
  allocationPct: number | null;
}

export function DistributorEfficiencyPanel({
  warehouses,
  orders,
  auditLogs,
  baseline,
  isLoading,
  error,
  onRetry,
}: DistributorEfficiencyPanelProps) {
  const rows = useMemo<WarehouseEfficiencyRow[]>(() => {
    const byWh = new Map<string, WarehouseEfficiencyRow>();

    for (const w of warehouses ?? []) {
      const existing = byWh.get(w.warehouse_code) ?? {
        warehouseCode: w.warehouse_code,
        warehouseName: w.warehouse_name ?? w.warehouse_code,
        physicalBoxes: 0,
        reservedBoxes: 0,
        atpBoxes: 0,
        utilisationPct: null,
        totalOrders: 0,
        protectedOrders: 0,
        atRiskOrDelayedOrders: 0,
        orderedBoxes: 0,
        allocatedBoxes: 0,
        allocationPct: null,
      };
      existing.physicalBoxes += w.physical;
      existing.reservedBoxes += w.reserved;
      existing.atpBoxes += w.available_to_promise;
      byWh.set(w.warehouse_code, existing);
    }

    for (const o of orders ?? []) {
      const whCode = o.warehouse_code || "UNASSIGNED";
      const existing = byWh.get(whCode) ?? {
        warehouseCode: whCode,
        warehouseName: whCode,
        physicalBoxes: 0,
        reservedBoxes: 0,
        atpBoxes: 0,
        utilisationPct: null,
        totalOrders: 0,
        protectedOrders: 0,
        atRiskOrDelayedOrders: 0,
        orderedBoxes: 0,
        allocatedBoxes: 0,
        allocationPct: null,
      };
      existing.totalOrders += 1;
      existing.orderedBoxes += o.quantity;
      existing.allocatedBoxes += o.allocated_qty ?? 0;

      const status = (o.risk_status ?? o.status ?? "").toUpperCase();
      if (status === "AT_RISK" || status === "NEWLY_AT_RISK" || status === "DELAYED" || status === "SHORTAGE") {
        existing.atRiskOrDelayedOrders += 1;
      } else if (status === "ON_TRACK" || status === "PROTECTED" || status === "SAFE") {
        existing.protectedOrders += 1;
      }
      byWh.set(whCode, existing);
    }

    return Array.from(byWh.values())
      .map((r) => ({
        ...r,
        utilisationPct:
          r.physicalBoxes > 0 ? Math.round((r.reservedBoxes / r.physicalBoxes) * 100) : null,
        allocationPct:
          r.orderedBoxes > 0 ? Math.round((r.allocatedBoxes / r.orderedBoxes) * 100) : null,
      }))
      .sort((a, b) => a.warehouseCode.localeCompare(b.warehouseCode));
  }, [warehouses, orders]);

  const verifiedRecoveries = useMemo(
    () =>
      (auditLogs ?? []).filter(
        (l) => l.action.toUpperCase().includes("VERIFY") || l.action.toUpperCase().includes("VERIFIED"),
      ).length,
    [auditLogs],
  );

  const totalOrders = orders?.length ?? 0;
  const protectedCount = rows.reduce((sum, r) => sum + r.protectedOrders, 0);
  const delayedOrRiskCount = rows.reduce((sum, r) => sum + r.atRiskOrDelayedOrders, 0);

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-primary)]">
            <Truck className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div>
            <CardTitle>Distributor Efficiency &amp; Warehouse Fulfilment</CardTitle>
            <CardDescription>
              Warehouse inventory utilisation, order allocation, and recovery protection computed strictly from live overview and audit data.
            </CardDescription>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill
            label={`${verifiedRecoveries} Verified Recoveries`}
            tone={verifiedRecoveries > 0 ? "success" : "neutral"}
            showDot={false}
          />
          {baseline && (
            <StatusPill
              label={`MILP Savings: ${formatUsd(baseline.estimated_savings_usd)}`}
              tone="primary"
              showDot={false}
            />
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {isLoading ? (
          <Skeleton className="h-44 w-full" />
        ) : error ? (
          <EndpointUnavailableState
            endpoint="GET /api/v1/overview"
            title="Distributor Efficiency Data Unavailable"
            description="Warehouse fulfilment and allocation metrics require GET /api/v1/overview."
            isUnavailable={isEndpointUnavailableError(error)}
            errorMessage={error instanceof Error ? error.message : undefined}
            onRetry={onRetry}
          />
        ) : rows.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-6 py-8 text-center text-xs text-[var(--text-secondary)]">
            No warehouse or customer order records returned by the backend.
          </div>
        ) : (
          <>
            {/* Summary Metrics (Strict API-backed only) */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <PackageCheck className="h-3 w-3 text-[var(--brand-primary)]" aria-hidden="true" />
                  Total Orders Handled
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums text-[var(--text-primary)]">{totalOrders}</p>
                <p className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                  {protectedCount} on-track/protected • {delayedOrRiskCount} at-risk/delayed
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <ShieldCheck className="h-3 w-3 text-[var(--status-success)]" aria-hidden="true" />
                  Optimised Baseline Delta
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums text-[var(--status-success)]">
                  {baseline ? formatUsd(baseline.estimated_savings_usd) : "Unavailable"}
                </p>
                <p className="mt-0.5 text-[10px] text-[var(--text-secondary)]">
                  {baseline
                    ? `SLA penalties avoided: ${formatUsd(baseline.sla_penalties_avoided_usd)}`
                    : "Run Generate Plans on / to compute"}
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <Boxes className="h-3 w-3 text-[var(--brand-primary)]" aria-hidden="true" />
                  Avg Fulfilment Time &amp; Cost/Order
                </p>
                <p className="mt-1 text-sm font-semibold text-[var(--text-secondary)]">Unavailable</p>
                <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  Requires order delivery timestamps &amp; cost telemetry
                </p>
              </div>

              <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                <p className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <Info className="h-3 w-3 text-[var(--text-secondary)]" aria-hidden="true" />
                  Warehouse Transfer Ledger
                </p>
                <p className="mt-1 text-sm font-semibold text-[var(--text-secondary)]">Unavailable</p>
                <p className="mt-0.5 text-[10px] text-[var(--text-muted)]">
                  Requires dedicated executed-transfers endpoint
                </p>
              </div>
            </div>

            {/* Warehouse Breakdown Table */}
            <div className="overflow-x-auto rounded-xl border border-[var(--border-subtle)]">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] bg-[var(--bg-elevated)]/65 text-[10px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                  <tr>
                    <th className="px-3.5 py-2.5">Warehouse</th>
                    <th className="px-3.5 py-2.5">Orders</th>
                    <th className="px-3.5 py-2.5">Protected / At-Risk</th>
                    <th className="px-3.5 py-2.5">Allocated / Ordered</th>
                    <th className="px-3.5 py-2.5">Inv. Utilisation</th>
                    <th className="px-3.5 py-2.5">Available (ATP)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]/70 bg-[var(--bg-card)]">
                  {rows.map((r) => (
                    <tr key={r.warehouseCode} className="hover:bg-[var(--bg-elevated)]">
                      <td className="px-3.5 py-2.5">
                        <span className="font-mono font-bold text-[var(--text-primary)]">
                          {r.warehouseCode}
                        </span>
                        <span className="ml-1.5 text-[11px] text-[var(--text-secondary)]">{r.warehouseName}</span>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono tabular-nums text-[var(--text-primary)]">
                        {r.totalOrders}
                      </td>
                      <td className="px-3.5 py-2.5 text-[11px] tabular-nums">
                        <span className="font-semibold text-[var(--status-success)]">
                          {r.protectedOrders} safe
                        </span>
                        {" / "}
                        <span
                          className={cn(
                            "font-semibold",
                            r.atRiskOrDelayedOrders > 0 ? "text-[var(--status-danger)]" : "text-[var(--text-muted)]",
                          )}
                        >
                          {r.atRiskOrDelayedOrders} risk
                        </span>
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px] tabular-nums text-[var(--text-primary)]">
                        {r.orderedBoxes > 0
                          ? `${formatQuantity(r.allocatedBoxes)} / ${formatQuantity(r.orderedBoxes)} (${r.allocationPct}%)`
                          : "—"}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px] tabular-nums text-[var(--text-primary)]">
                        {r.utilisationPct !== null ? `${r.utilisationPct}%` : "Unavailable"}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-[11px] font-semibold tabular-nums text-[var(--brand-primary)]">
                        {formatQuantity(r.atpBoxes)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
