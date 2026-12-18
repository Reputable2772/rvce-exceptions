import { ClipboardList } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { isEndpointUnavailableError } from "@/api/client";
import type { AffectedOrder, AuditLogEntry } from "@/api/types";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

interface RecoveryPerformanceChartProps {
  orders: AffectedOrder[] | undefined;
  auditLogs: AuditLogEntry[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

export function RecoveryPerformanceChart({
  orders,
  auditLogs,
  isLoading,
  error,
  onRetry,
}: RecoveryPerformanceChartProps) {
  const safeOrProtected = (orders ?? []).filter((o) => {
    const s = o.risk_status ?? o.status;
    return s === "SAFE" || s === "PROTECTED" || s === "ON_TRACK";
  }).length;
  const atRiskOrDelayed = (orders ?? []).filter((o) => {
    const s = o.risk_status ?? o.status;
    return s === "AT_RISK" || s === "DELAYED" || s === "PARTIAL";
  }).length;

  const approvedCount = (auditLogs ?? []).filter((a) => a.action.includes("APPROV")).length;
  const executedCount = (auditLogs ?? []).filter((a) => a.action.includes("EXECUT")).length;
  const verifiedCount = (auditLogs ?? []).filter((a) => a.action.includes("VERIF")).length;

  const chartData = [
    { category: "Orders Safe / Protected", Count: safeOrProtected },
    { category: "Orders At Risk / Delayed", Count: atRiskOrDelayed },
    { category: "Approvals Logged", Count: approvedCount },
    { category: "Executions Logged", Count: executedCount },
    { category: "Verifications Logged", Count: verifiedCount },
  ];

  const hasAnyData = Boolean((orders && orders.length > 0) || (auditLogs && auditLogs.length > 0));

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-success)]/10 text-[var(--status-success)]">
            <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div>
            <CardTitle>Recovery Performance &amp; Order Coverage</CardTitle>
            <CardDescription>
              Customer order protection distribution and verified lifecycle milestones.
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <Skeleton className="h-[260px] w-full" />
        ) : error && !hasAnyData ? (
          <EndpointUnavailableState
            endpoint="GET /api/v1/overview + GET /api/v1/audit-logs"
            title={
              isEndpointUnavailableError(error)
                ? "Recovery Performance Endpoints Unavailable"
                : "Failed to Load Recovery Performance"
            }
            description="Order protection and lifecycle outcome counts will appear once overview and audit-logs endpoints are live."
            isUnavailable={isEndpointUnavailableError(error)}
            errorMessage={error instanceof Error ? error.message : undefined}
            onRetry={onRetry}
          />
        ) : !hasAnyData ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">
            No customer order or audit lifecycle records available yet.
          </div>
        ) : (
          <div className="h-[240px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="category" stroke="var(--chart-axis)" fontSize={10} tickLine={false} />
                <YAxis stroke="var(--chart-axis)" fontSize={11} tickLine={false} allowDecimals={false} />
                <RechartsTooltip
                  contentStyle={{
                    backgroundColor: "var(--chart-tooltip-bg)",
                    borderColor: "var(--chart-tooltip-border)",
                    color: "var(--text-primary)",
                    borderRadius: "8px",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "11px" }} />
                <Bar dataKey="Count" name="Operational Count" fill="var(--status-success)" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
