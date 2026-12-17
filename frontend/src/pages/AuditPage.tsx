import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, ShieldCheck, TrendingUp } from "lucide-react";
import { useAuditLogsQuery } from "@/api/audit";
import { BASELINE_CACHE_KEY, useOverviewQuery } from "@/api/overview";
import type { BaselineComparison } from "@/api/types";
import { AuditTimelineTable } from "@/components/audit/AuditTimelineTable";
import { DistributorEfficiencyPanel } from "@/components/audit/DistributorEfficiencyPanel";
import { ManualVsMilpChart } from "@/components/audit/ManualVsMilpChart";
import { RecoveryPerformanceChart } from "@/components/audit/RecoveryPerformanceChart";
import { SupplierReliabilityChart } from "@/components/audit/SupplierReliabilityChart";
import { WarehouseInventoryChart } from "@/components/audit/WarehouseInventoryChart";
import { PageHeaderGlobe } from "@/components/layout/PageHeaderGlobe";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatUsd } from "@/lib/formatters";

const CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.04 },
  },
};

const ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 6 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.18, ease: [0.16, 1, 0.3, 1] as const },
  },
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
  const plansGeneratedCount = logs
    ? logs.filter((l) => l.action.includes("PLAN") || l.entity_type === "RECOVERY_PLAN").length
    : null;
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
      {/* Light Enterprise Operational Intelligence Header */}
      <motion.section
        variants={ITEM_VARIANTS}
        className="relative overflow-hidden flex flex-wrap items-end justify-between gap-4 border-b border-[#DCE6F2] pb-4"
      >
        <PageHeaderGlobe />
        <div className="relative z-10">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#102747]">
              Audit, Reliability &amp; Baseline
            </h1>
            <StatusPill label="Governance & Analytics" tone="primary" showDot={false} />
          </div>
          <p className="mt-1 text-xs font-medium text-[#5F7390]">
            Supplier reliability, warehouse inventory health, Manual vs. MILP baseline comparison, and append-only audit timeline.
          </p>
        </div>
      </motion.section>

      {/* Row 1: 4 KPI Cards */}
      <motion.section
        variants={ITEM_VARIANTS}
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-semibold text-[#172338]">
              Active Disruptions
            </CardTitle>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E45B6B]/10 text-[#E45B6B]">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-tight tabular-nums text-[#172338]">
                  {totalDisruptions ?? "Unavailable"}
                </span>
                <StatusPill
                  label={totalDisruptions === 0 ? "Clear" : totalDisruptions ? "Active" : "N/A"}
                  tone={totalDisruptions === 0 ? "success" : totalDisruptions ? "critical" : "neutral"}
                />
              </div>
            )}
            <p className="mt-1.5 text-[11px] text-[#8290A3]">From GET /api/v1/overview</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-semibold text-[#172338]">
              Audit Events / Verified
            </CardTitle>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#159B72]/10 text-[#159B72]">
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            {auditLoading ? (
              <Skeleton className="h-8 w-28" />
            ) : (
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-tight tabular-nums text-[#172338]">
                  {plansGeneratedCount !== null
                    ? `${plansGeneratedCount} / ${plansVerifiedCount ?? 0}`
                    : "Unavailable"}
                </span>
                <StatusPill
                  label={plansVerifiedCount ? "Verified" : "Monitoring"}
                  tone={plansVerifiedCount ? "success" : "warning"}
                />
              </div>
            )}
            <p className="mt-1.5 text-[11px] text-[#8290A3]">From GET /api/v1/audit-logs</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-semibold text-[#172338]">
              Orders Protected
            </CardTitle>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E5F2FC] text-[#1769AA]">
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            {overviewLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-2xl font-bold tracking-tight tabular-nums text-[#172338]">
                  {ordersProtectedCount !== null
                    ? `${ordersProtectedCount} / ${overview?.customer_orders?.length ?? 0}`
                    : "Unavailable"}
                </span>
                <StatusPill
                  label={ordersProtectedCount !== null ? "Tracked" : "N/A"}
                  tone={ordersProtectedCount !== null ? "primary" : "neutral"}
                  showDot={false}
                />
              </div>
            )}
            <p className="mt-1.5 text-[11px] text-[#8290A3]">Safe or protected orders</p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
            <CardTitle className="text-xs font-semibold text-[#172338]">
              Latest Recovery Cost / Time
            </CardTitle>
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E5F2FC] text-[#1769AA]">
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
          </CardHeader>
          <CardContent className="pt-0">
            <span className="text-2xl font-bold tracking-tight tabular-nums text-[#172338]">
              {baseline
                ? `${formatUsd(baseline.recommended_plan_cost_usd)} • ${baseline.recommended_completion_hours}h`
                : "Not computed"}
            </span>
            <p className="mt-1.5 text-[11px] text-[#8290A3]">
              {baseline ? "Estimated from latest MILP run" : "Run plans/generate on /"}
            </p>
          </CardContent>
        </Card>
      </motion.section>

      {/* Row 2 & Row 3: Two Rows of Two Panels */}
      <motion.section variants={ITEM_VARIANTS} className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <ManualVsMilpChart baseline={baseline} />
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

      {/* Distributor Efficiency & Warehouse Fulfilment */}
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
