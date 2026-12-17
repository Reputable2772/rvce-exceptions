import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Leaf, ShieldCheck, TrendingUp } from "lucide-react";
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatUsd } from "@/lib/formatters";

const CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.04 } },
};

const ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.16, ease: [0.16, 1, 0.3, 1] as const } },
};

export function AuditPage() {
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

  const { data: baseline } = useQuery<BaselineComparison | null>({
    queryKey: BASELINE_CACHE_KEY,
    queryFn: () => null,
    enabled: false,
  });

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
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">Active Disruptions</CardTitle>
            <AlertTriangle className="h-4 w-4 text-[#FF676F]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                  {totalDisruptions ?? "Unavailable"}
                </span>
                <StatusPill
                  label={totalDisruptions ? "Tracked" : "Clear"}
                  tone={totalDisruptions ? "critical" : "success"}
                />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">
              Audit Events / Verified
            </CardTitle>
            <CheckCircle2 className="h-4 w-4 text-[#61DF84]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {auditLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                  {logs ? `${logs.length} / ${plansVerifiedCount ?? 0}` : "Unavailable"}
                </span>
                <StatusPill
                  label={plansVerifiedCount ? "Verified" : "Monitoring"}
                  tone={plansVerifiedCount ? "success" : "warning"}
                />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">Orders Protected</CardTitle>
            <ShieldCheck className="h-4 w-4 text-[#28D5D1]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                  {ordersProtectedCount !== null
                    ? `${ordersProtectedCount} / ${overview?.customer_orders?.length ?? 0}`
                    : "Unavailable"}
                </span>
                <StatusPill
                  label={ordersProtectedCount !== null ? "Tracked" : "N/A"}
                  tone={ordersProtectedCount !== null ? "secondary" : "neutral"}
                  showDot={false}
                />
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-medium text-[#B2ACAD]">
              Latest Recovery Cost / Time
            </CardTitle>
            <TrendingUp className="h-4 w-4 text-[#FF4571]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            <span className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
              {baseline
                ? `${formatUsd(baseline.recommended_plan_cost_usd)} • ${baseline.recommended_completion_hours}h`
                : "Not computed"}
            </span>
          </CardContent>
        </Card>
      </motion.section>

      {/* Row 2: Manual vs. Optimised Baseline (8 cols) + Sustainability & SDG Estimates (4 cols) */}
      <motion.section
        variants={ITEM_VARIANTS}
        className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch"
      >
        <div className="lg:col-span-8">
          <ManualVsMilpChart baseline={baseline} />
        </div>

        <Card className="lg:col-span-4">
          <CardHeader>
            <div className="flex items-center justify-between gap-2">
              <CardTitle className="flex items-center gap-2">
                <Leaf className="h-4 w-4 text-[#61DF84]" aria-hidden="true" />
                SDG Impact Breakdown
              </CardTitle>
              <StatusPill label="Estimates" tone="warning" showDot={false} />
            </div>
            <CardDescription>
              Advisory SDG 9, 12, and 13 alignment — distinguished from measured telemetry.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="rounded-[6px] border border-[#2D2929] bg-[#232020] p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#FAF7F7]">SDG 9 — Resilient Infrastructure</span>
                <span className="font-mono text-[11px] text-[#28D5D1]">
                  {plansVerifiedCount ? `${plansVerifiedCount} Verified` : "Active"}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-[#B2ACAD]">
                HiGHS MILP recovery planning with deterministic human confirmation gates.
              </p>
            </div>
            <div className="rounded-[6px] border border-[#2D2929] bg-[#232020] p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#FAF7F7]">SDG 12 — Estimated Waste Avoided</span>
                <span className="font-mono text-[11px] text-[#61DF84]">
                  {baseline ? formatUsd(baseline.estimated_savings_usd) : "Run MILP"}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-[#B2ACAD]">
                Lateral warehouse transfers avoid emergency over-ordering (estimate, not measured).
              </p>
            </div>
            <div className="rounded-[6px] border border-[#2D2929] bg-[#232020] p-3">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#FAF7F7]">SDG 13 — Estimated CO₂ Avoided</span>
                <span className="font-mono text-[11px] text-[#FFC047]">Estimate Only</span>
              </div>
              <p className="mt-1 text-[11px] text-[#B2ACAD]">
                Air-freight expedite avoidance compared against manual baseline.
              </p>
            </div>
          </CardContent>
        </Card>
      </motion.section>

      {/* Row 3: Warehouse Inventory, Supplier Reliability & Recovery Performance */}
      <motion.section variants={ITEM_VARIANTS} className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <WarehouseInventoryChart
          warehouses={overview?.warehouses}
          isLoading={overviewLoading}
          error={overviewError}
          onRetry={() => void refetchOverview()}
        />
        <SupplierReliabilityChart
          suppliers={overview?.suppliers}
          disruptions={overview?.active_disruptions}
          isLoading={overviewLoading}
          error={overviewError}
          onRetry={() => void refetchOverview()}
        />
      </motion.section>

      <motion.section variants={ITEM_VARIANTS}>
        <RecoveryPerformanceChart
          orders={overview?.customer_orders}
          auditLogs={logs}
          isLoading={overviewLoading || auditLoading}
          error={overviewError || auditError}
          onRetry={() => {
            void refetchOverview();
            void refetchAudit();
          }}
        />
      </motion.section>

      {/* Distributor Efficiency */}
      <motion.section variants={ITEM_VARIANTS}>
        <DistributorEfficiencyPanel
          warehouses={overview?.warehouses}
          orders={overview?.customer_orders}
          auditLogs={logs}
          baseline={baseline ?? null}
          isLoading={overviewLoading || auditLoading}
          error={overviewError || auditError}
          onRetry={() => {
            void refetchOverview();
            void refetchAudit();
          }}
        />
      </motion.section>

      {/* Audit Timeline */}
      <motion.section variants={ITEM_VARIANTS}>
        <AuditTimelineTable
          logs={logs}
          isLoading={auditLoading}
          error={auditError}
          onRetry={() => void refetchAudit()}
        />
      </motion.section>
    </motion.div>
  );
}
