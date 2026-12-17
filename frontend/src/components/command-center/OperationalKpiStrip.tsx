import { motion } from "framer-motion";
import { AlertTriangle, Boxes, Cpu, Database, ShieldAlert, TrendingUp } from "lucide-react";
import { isEndpointUnavailableError } from "@/api/client";
import type { DisruptionRecord, HealthResponse, OverviewResponse } from "@/api/types";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatQuantity } from "@/lib/formatters";

interface OperationalKpiStripProps {
  health: HealthResponse | undefined;
  healthLoading: boolean;
  overview: OverviewResponse | undefined;
  overviewLoading: boolean;
  overviewError: unknown;
  activeDisruption: DisruptionRecord | null;
}

export function OperationalKpiStrip({
  health,
  healthLoading,
  overview,
  overviewLoading,
  overviewError,
  activeDisruption,
}: OperationalKpiStripProps) {
  const overviewUnavailable = isEndpointUnavailableError(overviewError);

  const activeDisruptionCount = overview?.active_disruptions?.length ?? (activeDisruption ? 1 : 0);
  const atRiskOrdersCount =
    overview?.customer_orders?.filter((o) => o.risk_status === "AT_RISK").length ?? 0;
  const totalNetworkAtp =
    overview?.warehouses?.reduce((sum, w) => sum + (w.available_to_promise ?? 0), 0) ?? null;

  const avgReliability =
    overview?.suppliers && overview.suppliers.length > 0
      ? Math.round(
          (overview.suppliers.reduce((sum, s) => sum + s.reliability_score, 0) /
            overview.suppliers.length) *
            100,
        )
      : null;

  return (
    <section
      aria-label="Operational overview"
      className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-5"
    >
      {/* 1. Active Disruptions */}
      <Card>
        <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
          <CardTitle className="text-xs font-medium text-[#52627A]">Active Disruptions</CardTitle>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E45B6B]/10 text-[#E45B6B]">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {overviewLoading ? (
            <Skeleton className="h-8 w-24" />
          ) : overviewUnavailable && !activeDisruption ? (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-base font-semibold text-[#8290A3]">Unavailable</span>
              <StatusPill label="Awaiting API" tone="neutral" showDot={false} />
            </div>
          ) : (
            <motion.div
              key={activeDisruptionCount}
              initial={{ opacity: 0.6, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="flex items-baseline justify-between gap-2"
            >
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[#172338]">
                {activeDisruptionCount}
              </span>
              <StatusPill
                label={activeDisruption?.status ?? (activeDisruptionCount > 0 ? "Active" : "Clear")}
                tone={
                  activeDisruption?.status === "NEEDS_CONFIRMATION"
                    ? "warning"
                    : activeDisruptionCount > 0
                      ? "critical"
                      : "success"
                }
              />
            </motion.div>
          )}
          <p className="mt-1.5 text-[11px] text-[#8290A3]">
            {activeDisruption?.po_number
              ? `Tracking ${activeDisruption.po_number}`
              : "Disruption events under triage"}
          </p>
        </CardContent>
      </Card>

      {/* 2. Customer Orders At Risk */}
      <Card>
        <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
          <CardTitle className="text-xs font-medium text-[#52627A]">Orders At Risk</CardTitle>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E9A23B]/12 text-[#B87414]">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {overviewLoading ? (
            <Skeleton className="h-8 w-24" />
          ) : overviewUnavailable ? (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-base font-semibold text-[#8290A3]">Unavailable</span>
              <StatusPill label="Awaiting API" tone="neutral" showDot={false} />
            </div>
          ) : (
            <motion.div
              key={atRiskOrdersCount}
              initial={{ opacity: 0.6, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="flex items-baseline justify-between gap-2"
            >
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[#172338]">
                {atRiskOrdersCount}{" "}
                <span className="text-xs font-normal text-[#8290A3]">
                  / {overview?.customer_orders?.length ?? 0}
                </span>
              </span>
              <StatusPill
                label={atRiskOrdersCount > 0 ? "At Risk" : "Protected"}
                tone={atRiskOrdersCount > 0 ? "critical" : "success"}
              />
            </motion.div>
          )}
          <p className="mt-1.5 text-[11px] text-[#8290A3]">
            Orders impacted before revised ETA
          </p>
        </CardContent>
      </Card>

      {/* 3. Available Inventory / ATP */}
      <Card>
        <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
          <CardTitle className="text-xs font-medium text-[#52627A] flex items-center gap-1.5">
            <span>Network ATP</span>
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="cursor-help underline decoration-dotted text-[11px] text-[#1769AA]">
                  (Info)
                </span>
              </TooltipTrigger>
              <TooltipContent>
                Available to Promise (ATP) = max(0, Physical Stock - Reserved Stock - Safety Buffer).
              </TooltipContent>
            </Tooltip>
          </CardTitle>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E5F2FC] text-[#1769AA]">
            <Boxes className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {overviewLoading ? (
            <Skeleton className="h-8 w-28" />
          ) : totalNetworkAtp === null ? (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-base font-semibold text-[#8290A3]">Unavailable</span>
              <StatusPill label="Awaiting API" tone="neutral" showDot={false} />
            </div>
          ) : (
            <motion.div
              key={totalNetworkAtp}
              initial={{ opacity: 0.6, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="flex items-baseline justify-between gap-2"
            >
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[#172338]">
                {formatQuantity(totalNetworkAtp)}
              </span>
              <StatusPill
                label={`${overview?.warehouses?.length ?? 0} Hubs`}
                tone="primary"
                showDot={false}
              />
            </motion.div>
          )}
          <p className="mt-1.5 text-[11px] text-[#8290A3]">
            Available to Promise across warehouses
          </p>
        </CardContent>
      </Card>

      {/* 4. Supplier Reliability */}
      <Card>
        <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
          <CardTitle className="text-xs font-medium text-[#52627A]">
            Supplier Reliability
          </CardTitle>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#159B72]/10 text-[#159B72]">
            <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {overviewLoading ? (
            <Skeleton className="h-8 w-24" />
          ) : avgReliability === null ? (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-base font-semibold text-[#8290A3]">Unavailable</span>
              <StatusPill label="Awaiting API" tone="neutral" showDot={false} />
            </div>
          ) : (
            <motion.div
              key={avgReliability}
              initial={{ opacity: 0.6, y: 3 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2 }}
              className="flex items-baseline justify-between gap-2"
            >
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[#172338]">
                {avgReliability}%
              </span>
              <StatusPill
                label={`${overview?.suppliers.length ?? 0} Suppliers`}
                tone={avgReliability >= 85 ? "success" : "warning"}
                showDot={false}
              />
            </motion.div>
          )}
          <p className="mt-1.5 text-[11px] text-[#8290A3]">
            Mean on-time score across active vendors
          </p>
        </CardContent>
      </Card>

      {/* 5. Solver & Database Status */}
      <Card>
        <CardHeader className="flex-row items-center justify-between border-b-0 pb-1">
          <CardTitle className="text-xs font-medium text-[#52627A]">
            Solver &amp; DB Status
          </CardTitle>
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E5F2FC] text-[#1769AA]">
            <Cpu className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
        </CardHeader>
        <CardContent className="pt-0">
          {healthLoading ? (
            <Skeleton className="h-8 w-28" />
          ) : (
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-2xl font-bold tracking-tight tabular-nums text-[#172338]">
                {health?.components.milp_solver === "up" ? "HiGHS Up" : "Solver Down"}
              </span>
              <StatusPill
                label={health?.components.database === "up" ? "DB Reported" : "DB Down"}
                tone={health?.components.database === "up" ? "warning" : "critical"}
                tooltip="HiGHS MILP is live-checked; database status is a placeholder string until DB routes are wired."
              />
            </div>
          )}
          <p className="mt-1.5 flex items-center gap-1 text-[11px] text-[#8290A3]">
            <Database className="h-3 w-3" aria-hidden="true" />
            <span>Live `/api/v1/health` telemetry</span>
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
