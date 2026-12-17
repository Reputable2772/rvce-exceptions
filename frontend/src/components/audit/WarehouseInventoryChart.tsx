import { Warehouse } from "lucide-react";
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
import type { NetworkInventoryItem } from "@/api/types";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatQuantity, formatTimestamp } from "@/lib/formatters";

interface WarehouseInventoryChartProps {
  warehouses: NetworkInventoryItem[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

function getInventoryHealth(item: NetworkInventoryItem): {
  label: string;
  tone: "success" | "warning" | "critical";
} {
  if (item.available_to_promise === 0) {
    return { label: "Critical (0 ATP)", tone: "critical" };
  }
  if (item.is_stale) {
    return { label: "Stale", tone: "warning" };
  }
  if (item.available_to_promise <= 150) {
    return { label: "Low ATP", tone: "warning" };
  }
  return { label: "Healthy", tone: "success" };
}

export function WarehouseInventoryChart({
  warehouses,
  isLoading,
  error,
  onRetry,
}: WarehouseInventoryChartProps) {
  const chartData = (warehouses ?? []).map((w) => ({
    warehouse: w.warehouse_code,
    ATP: w.available_to_promise,
    Reserved: w.reserved,
    SafetyBuffer: w.safety_buffer_qty,
  }));

  return (
    <Card>
      <CardHeader className="flex-row items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#E5F2FC] text-[#1769AA]">
            <Warehouse className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div>
            <CardTitle>Warehouse Inventory &amp; Freshness</CardTitle>
            <CardDescription>
              Available to Promise (ATP), Reserved, and Safety Buffer (boxes) with verification timestamps.
            </CardDescription>
          </div>
        </div>
      </CardHeader>

      <CardContent>
        {isLoading ? (
          <Skeleton className="h-[280px] w-full" />
        ) : error ? (
          <EndpointUnavailableState
            endpoint="GET /api/v1/overview"
            title={
              isEndpointUnavailableError(error)
                ? "Warehouse Inventory Endpoint Unavailable"
                : "Failed to Load Inventory Analytics"
            }
            description="Warehouse stock levels and freshness metrics will render once GET /api/v1/overview is wired."
            isUnavailable={isEndpointUnavailableError(error)}
            errorMessage={error instanceof Error ? error.message : undefined}
            onRetry={onRetry}
          />
        ) : !warehouses || warehouses.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#8290A3]">
            No warehouse inventory records returned.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 16, left: 0, bottom: 0 }}>
                  <CartesianGrid stroke="#E6EBF2" strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="warehouse" stroke="#52627A" fontSize={11} tickLine={false} />
                  <YAxis stroke="#52627A" fontSize={11} tickLine={false} />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: "#FFFFFF",
                      borderColor: "#DCE4EE",
                      color: "#172338",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Legend wrapperStyle={{ fontSize: "11px" }} />
                  <Bar dataKey="ATP" name="Available to Promise (boxes)" stackId="a" fill="#1769AA" />
                  <Bar dataKey="Reserved" name="Reserved (boxes)" stackId="a" fill="#E45B6B" />
                  <Bar dataKey="SafetyBuffer" name="Safety Buffer (boxes)" stackId="a" fill="#E9A23B" />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
              {warehouses.map((w) => {
                const health = getInventoryHealth(w);
                return (
                  <div
                    key={`${w.warehouse_code}-${w.sku ?? "all"}`}
                    className="rounded-xl border border-[#DCE4EE] bg-[#F4F7FB] p-2.5 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-[#172338]">
                        {w.warehouse_code}
                      </span>
                      <StatusPill label={health.label} tone={health.tone} />
                    </div>
                    <p className="text-[#52627A] tabular-nums">
                      Physical: {formatQuantity(w.physical)} • ATP:{" "}
                      <strong className="text-[#1769AA]">
                        {formatQuantity(w.available_to_promise)}
                      </strong>
                    </p>
                    <p className="font-mono text-[10px] text-[#8290A3]">
                      {w.stock_source} • {formatTimestamp(w.last_verified_at)}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
