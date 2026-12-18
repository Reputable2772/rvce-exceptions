import { Search, ShieldAlert } from "lucide-react";
import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip as RechartsTooltip,
  XAxis,
  YAxis,
} from "recharts";
import { isEndpointUnavailableError } from "@/api/client";
import type { DisruptionRecord, SupplierSummary } from "@/api/types";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatUsd } from "@/lib/formatters";

interface SupplierReliabilityChartProps {
  suppliers: SupplierSummary[] | undefined;
  disruptions: DisruptionRecord[] | undefined;
  isLoading: boolean;
  error: unknown;
  onRetry: () => void;
}

export function SupplierReliabilityChart({
  suppliers,
  disruptions,
  isLoading,
  error,
  onRetry,
}: SupplierReliabilityChartProps) {
  const [search, setSearch] = useState("");
  const [sortBy, setSortBy] = useState<"score_desc" | "score_asc" | "lead_asc">("score_desc");

  const disruptionCounts = useMemo(() => {
    const counts = new Map<string, { count: number; totalDelay: number }>();
    for (const d of disruptions ?? []) {
      if (!d.supplier_id) continue;
      const prev = counts.get(d.supplier_id) ?? { count: 0, totalDelay: 0 };
      counts.set(d.supplier_id, {
        count: prev.count + 1,
        totalDelay: prev.totalDelay + (d.delay_days ?? 0),
      });
    }
    return counts;
  }, [disruptions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (suppliers ?? []).filter(
      (s) =>
        !q ||
        s.code.toLowerCase().includes(q) ||
        s.name.toLowerCase().includes(q),
    );
    return [...list].sort((a, b) => {
      if (sortBy === "score_asc") return a.reliability_score - b.reliability_score;
      if (sortBy === "lead_asc") {
        return (a.expedite_lead_hours ?? 999) - (b.expedite_lead_hours ?? 999);
      }
      return b.reliability_score - a.reliability_score;
    });
  }, [suppliers, search, sortBy]);

  const chartData = filtered.map((s) => ({
    supplier: s.code,
    reliabilityPct: Math.round(s.reliability_score * 100),
  }));

  return (
    <Card>
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--status-warning)]/12 text-[#B87414]">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
          </div>
          <div>
            <CardTitle>Supplier Reliability</CardTitle>
            <CardDescription>
              On-time reliability scores, expedite lead times, and active disruption counts.
            </CardDescription>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative w-40">
            <Search
              className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]"
              aria-hidden="true"
            />
            <Input
              aria-label="Search suppliers"
              placeholder="Search supplier..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="h-8 pl-8 text-xs"
            />
          </div>
          <select
            aria-label="Sort suppliers"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="h-8 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2 text-xs text-[var(--text-primary)]"
          >
            <option value="score_desc">Reliability: High → Low</option>
            <option value="score_asc">Reliability: Low → High</option>
            <option value="lead_asc">Fastest Expedite Lead</option>
          </select>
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
                ? "Supplier Reliability Endpoint Unavailable"
                : "Failed to Load Supplier Reliability"
            }
            description="Supplier scores and expedite terms will populate once GET /api/v1/overview is wired."
            isUnavailable={isEndpointUnavailableError(error)}
            errorMessage={error instanceof Error ? error.message : undefined}
            onRetry={onRetry}
          />
        ) : filtered.length === 0 ? (
          <div className="py-12 text-center text-xs text-[var(--text-muted)]">
            No suppliers match your search.
          </div>
        ) : (
          <div className="space-y-4">
            <div className="h-[200px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} layout="vertical" margin={{ top: 5, right: 20, left: 10, bottom: 0 }}>
                  <CartesianGrid stroke="var(--chart-grid)" strokeDasharray="3 3" horizontal={false} />
                  <XAxis type="number" domain={[0, 100]} stroke="var(--chart-axis)" fontSize={11} unit="%" />
                  <YAxis type="category" dataKey="supplier" stroke="var(--chart-axis)" fontSize={11} width={65} />
                  <RechartsTooltip
                    contentStyle={{
                      backgroundColor: "var(--chart-tooltip-bg)",
                      borderColor: "var(--chart-tooltip-border)",
                      color: "var(--text-primary)",
                      borderRadius: "8px",
                      fontSize: "12px",
                    }}
                  />
                  <Bar dataKey="reliabilityPct" name="Reliability (%)" fill="var(--brand-primary)" radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-[11px]">
                <thead>
                  <tr className="border-b border-[var(--border-subtle)] text-[10px] uppercase text-[var(--text-muted)]">
                    <th className="py-2 pr-2 font-semibold">Supplier</th>
                    <th className="py-2 px-2 font-semibold text-right">Score</th>
                    <th className="py-2 px-2 font-semibold text-right">Disruptions</th>
                    <th className="py-2 px-2 font-semibold text-right">Expedite Lead</th>
                    <th className="py-2 pl-2 font-semibold text-right">Surcharge</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filtered.map((s) => {
                    const stats = disruptionCounts.get(s.code);
                    const pct = Math.round(s.reliability_score * 100);
                    return (
                      <tr key={s.code}>
                        <td className="py-2 pr-2 text-[var(--text-primary)]">
                          <span className="font-mono font-semibold">{s.code}</span>{" "}
                          <span className="text-[var(--text-secondary)]">{s.name}</span>
                        </td>
                        <td className="py-2 px-2 text-right">
                          <StatusPill
                            label={`${pct}%`}
                            tone={pct >= 90 ? "success" : pct >= 85 ? "primary" : "warning"}
                            showDot={false}
                          />
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                          {stats ? `${stats.count} (${stats.totalDelay}d)` : "0"}
                        </td>
                        <td className="py-2 px-2 text-right tabular-nums text-[var(--text-secondary)]">
                          {s.expedite_lead_hours !== null && s.expedite_lead_hours !== undefined
                            ? `${s.expedite_lead_hours}h`
                            : "—"}
                        </td>
                        <td className="py-2 pl-2 text-right tabular-nums text-[var(--text-secondary)]">
                          {s.expedite_surcharge_usd !== null && s.expedite_surcharge_usd !== undefined
                            ? `${formatUsd(s.expedite_surcharge_usd)}/box`
                            : "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="mt-2.5 text-[10px] text-[var(--text-muted)]">
                Historical multi-period supplier delay trends are unavailable from GET /api/v1/overview; displaying live reliability scores and active disruption counts only.
              </p>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
