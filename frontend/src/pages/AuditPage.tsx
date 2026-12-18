import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Download, Leaf, ShieldCheck, TrendingUp } from "lucide-react";
import { useEffect, useState } from "react";
import { useSdgAlignmentQuery } from "@/api/analytics";
import { useAuditLogsQuery } from "@/api/audit";
import { BASELINE_CACHE_KEY, useOverviewQuery } from "@/api/overview";
import type { BaselineComparison } from "@/api/types";
import { AuditTimelineTable } from "@/components/audit/AuditTimelineTable";
import { DistributorEfficiencyPanel } from "@/components/audit/DistributorEfficiencyPanel";
import { ManualVsMilpChart } from "@/components/audit/ManualVsMilpChart";
import { RecoveryPerformanceChart } from "@/components/audit/RecoveryPerformanceChart";
import { SupplierReliabilityChart } from "@/components/audit/SupplierReliabilityChart";
import { WarehouseInventoryChart } from "@/components/audit/WarehouseInventoryChart";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatUsd } from "@/lib/formatters";

const CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.04 } },
};

const ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.16, ease: [0.16, 1, 0.3, 1] as const } },
};

export function AuditPage({
  defaultTab = "ledger",
}: {
  defaultTab?: "ledger" | "analytics";
}) {
  const {
    data: overview,
    isLoading: overviewLoading,
    error: overviewError,
    refetch: refetchOverview,
  } = useOverviewQuery();

  const {
    data: auditData,
    isLoading: auditLoading,
    error: auditError,
    refetch: refetchAudit,
  } = useAuditLogsQuery();

  const { data: sdgData, isLoading: sdgLoading } = useSdgAlignmentQuery();

  const { data: baseline } = useQuery<BaselineComparison | null>({
    queryKey: BASELINE_CACHE_KEY,
    queryFn: () => null,
    enabled: false,
  });

  const [activeTab, setActiveTab] = useState<"ledger" | "analytics">(defaultTab);
  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);

  const logs = auditData?.audit_logs;
  const totalDisruptions = overview?.active_disruptions?.length ?? null;
  const plansVerifiedCount = logs
    ? logs.filter((l) => l.action.includes("VERIF")).length
    : null;
  const ordersProtectedCount = overview?.customer_orders
    ? overview.customer_orders.filter((o) => {
        const s = o.risk_status ?? o.status;
        return s === "PROTECTED" || s === "SAFE" || s === "ON_TRACK";
      }).length
    : null;

  const handleExportAuditJson = () => {
    const payload = {
      exported_at: new Date().toISOString(),
      audit_logs: logs ?? [],
      sdg_alignment: sdgData ?? null,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `resilience-audit-package-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <motion.div
      variants={CONTAINER_VARIANTS}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-5"
    >
      {/* Row 1: 4 KPI Cards */}
      <motion.section
        variants={ITEM_VARIANTS}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Active Disruptions</CardTitle>
            <AlertTriangle className="h-4 w-4 text-[var(--status-danger)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {totalDisruptions !== null ? totalDisruptions : "Unavailable"}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Plans Verified</CardTitle>
            <ShieldCheck className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {auditLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--status-success)]">
                {plansVerifiedCount !== null
                  ? plansVerifiedCount
                  : sdgData?.sdg_9.measured_outcomes.verified_recovery_plans_count ?? "Unavailable"}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Orders Protected</CardTitle>
            <CheckCircle2 className="h-4 w-4 text-[var(--brand-tertiary)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {ordersProtectedCount !== null
                  ? `${ordersProtectedCount} / ${overview?.customer_orders?.length ?? 0}`
                  : "Unavailable"}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">MILP Cost Savings</CardTitle>
            <TrendingUp className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            <p className="font-headline text-2xl font-bold tabular-nums text-[var(--brand-primary)]">
              {baseline ? formatUsd(baseline.estimated_savings_usd) : "Run Plan"}
            </p>
          </CardContent>
        </Card>
      </motion.section>

      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as "ledger" | "analytics")}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="ledger">Audit Ledger</TabsTrigger>
            <TabsTrigger value="analytics">Summary &amp; Analytics</TabsTrigger>
          </TabsList>

          <Button type="button" size="sm" variant="outline" onClick={handleExportAuditJson}>
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            Export Audit Package
          </Button>
        </div>

        <TabsContent value="ledger" className="mt-4 flex flex-col gap-5">
          <AuditTimelineTable
            logs={auditData?.audit_logs}
            isLoading={auditLoading}
            error={auditError}
            onRetry={() => void refetchAudit()}
          />
        </TabsContent>

        <TabsContent value="analytics" className="mt-4 flex flex-col gap-5">
          {/* Row 2: Manual vs MILP Baseline & Sustainability / SDG 9-12-13 Breakdown */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <ManualVsMilpChart baseline={baseline ?? null} />
            </div>

            <div className="lg:col-span-6">
              <Card className="h-full">
                <CardHeader>
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <div className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--status-success)]/15 text-[var(--status-success)]">
                        <Leaf className="h-3.5 w-3.5" aria-hidden="true" />
                      </div>
                      <CardTitle>Sustainability &amp; SDG 9 / 12 / 13</CardTitle>
                    </div>
                    <StatusPill label="Measured vs Estimated" tone="neutral" showDot={false} />
                  </div>
                  <CardDescription>
                    Measured execution outcomes explicitly separated from modeled environmental estimates.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3 text-xs">
                  {sdgLoading ? (
                    <Skeleton className="h-40 w-full" />
                  ) : sdgData ? (
                    <>
                      <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[var(--text-primary)]">{sdgData.sdg_9.title}</span>
                          <StatusPill label="Measured" tone="success" showDot={false} />
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                          Verified plans:{" "}
                          <span className="font-mono text-[var(--text-primary)]">
                            {sdgData.sdg_9.measured_outcomes.verified_recovery_plans_count}
                          </span>{" "}
                          • Executed actions:{" "}
                          <span className="font-mono text-[var(--text-primary)]">
                            {sdgData.sdg_9.measured_outcomes.executed_actions_count}
                          </span>{" "}
                          • Human confirmed:{" "}
                          <span className="font-mono text-[var(--text-primary)]">
                            {sdgData.sdg_9.measured_outcomes.human_confirmed_disruptions_count}
                          </span>
                        </p>
                      </div>

                      <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[var(--text-primary)]">{sdgData.sdg_12.title}</span>
                          <StatusPill label="Measured + Estimate" tone="warning" showDot={false} />
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                          Recovered boxes (measured):{" "}
                          <span className="font-mono text-[var(--text-primary)]">
                            {sdgData.sdg_12.measured_outcomes.boxes_recovered_executed}
                          </span>{" "}
                          • Inventory freshness:{" "}
                          <span className="font-mono text-[var(--status-success)]">
                            {sdgData.sdg_12.measured_outcomes.inventory_freshness_pct.toFixed(0)}%
                          </span>{" "}
                          • Est. waste avoided:{" "}
                          <span className="font-mono text-[var(--status-warning)]">
                            {sdgData.sdg_12.estimates.restock_waste_avoided_units_estimate} units
                          </span>
                        </p>
                      </div>

                      <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3">
                        <div className="flex items-center justify-between">
                          <span className="font-semibold text-[var(--text-primary)]">{sdgData.sdg_13.title}</span>
                          <StatusPill label="Modeled Estimate" tone="primary" showDot={false} />
                        </div>
                        <p className="mt-1 text-[11px] text-[var(--text-secondary)]">
                          Transfer share (measured):{" "}
                          <span className="font-mono text-[var(--text-primary)]">
                            {sdgData.sdg_13.measured_outcomes.executed_transfer_share_pct !== null
                              ? `${sdgData.sdg_13.measured_outcomes.executed_transfer_share_pct.toFixed(1)}%`
                              : "—"}
                          </span>{" "}
                          • Est. CO2 avoided:{" "}
                          <span className="font-mono text-[var(--status-success)]">
                            {sdgData.sdg_13.estimates.estimated_co2_avoided_kg.toFixed(1)} kg
                          </span>{" "}
                          (vs {sdgData.sdg_13.estimates.naive_hotshot_baseline_co2_kg.toFixed(1)} kg hotshot)
                        </p>
                      </div>
                    </>
                  ) : (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      SDG alignment endpoint unavailable.
                    </p>
                  )}
                </CardContent>
              </Card>
            </div>
          </div>

          <DistributorEfficiencyPanel
            warehouses={overview?.warehouses}
            orders={overview?.customer_orders}
            auditLogs={auditData?.audit_logs}
            baseline={baseline ?? null}
            isLoading={overviewLoading || auditLoading}
            error={overviewError ?? auditError}
            onRetry={() => {
              void refetchOverview();
              void refetchAudit();
            }}
          />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <RecoveryPerformanceChart
                auditLogs={auditData?.audit_logs}
                orders={overview?.customer_orders}
                isLoading={auditLoading || overviewLoading}
                error={auditError ?? overviewError}
                onRetry={() => {
                  void refetchAudit();
                  void refetchOverview();
                }}
              />
            </div>

            <div className="lg:col-span-6">
              <WarehouseInventoryChart
                warehouses={overview?.warehouses}
                isLoading={overviewLoading}
                error={overviewError}
                onRetry={() => void refetchOverview()}
              />
            </div>
          </div>

          <SupplierReliabilityChart
            suppliers={overview?.suppliers}
            disruptions={overview?.active_disruptions}
            isLoading={overviewLoading}
            error={overviewError}
            onRetry={() => void refetchOverview()}
          />
        </TabsContent>
      </Tabs>
    </motion.div>
  );
}
