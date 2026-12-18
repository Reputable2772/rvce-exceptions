import { motion } from "framer-motion";
import { Factory, Search, ShieldCheck, Timer, Truck, Zap } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import {
  useDistributorEfficiencyQuery,
  useSupplierReliabilityQuery,
} from "@/api/analytics";
import { useOverviewQuery } from "@/api/overview";
import { SupplierReliabilityChart } from "@/components/audit/SupplierReliabilityChart";
import { StatusPill } from "@/components/layout/StatusPill";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatQuantity, formatUsd } from "@/lib/formatters";

export function SuppliersPage({
  defaultTab = "performance",
}: {
  defaultTab?: "performance" | "efficiency";
}) {
  const {
    data: overview,
    isLoading,
    error,
    refetch,
  } = useOverviewQuery();
  const { data: reliability, isLoading: relLoading } = useSupplierReliabilityQuery();
  const { data: efficiency, isLoading: effLoading } = useDistributorEfficiencyQuery();

  const [activeTab, setActiveTab] = useState<"performance" | "efficiency">(defaultTab);
  useEffect(() => {
    setActiveTab(defaultTab);
  }, [defaultTab]);
  const [searchQuery, setSearchQuery] = useState("");

  const suppliers = overview?.suppliers ?? [];
  const perfItems = reliability?.suppliers ?? [];

  const filteredPerf = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return perfItems;
    return perfItems.filter(
      (s) => s.code.toLowerCase().includes(q) || s.name.toLowerCase().includes(q),
    );
  }, [perfItems, searchQuery]);

  const avgReliability =
    reliability?.summary?.avg_configured_reliability_pct !== undefined
      ? Math.round(reliability.summary.avg_configured_reliability_pct)
      : suppliers.length > 0
        ? Math.round(
            (suppliers.reduce((s, sup) => s + sup.reliability_score, 0) / suppliers.length) * 100,
          )
        : null;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-5"
    >
      <Tabs
        value={activeTab}
        onValueChange={(v) => setActiveTab(v as "performance" | "efficiency")}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="performance">Supplier Performance</TabsTrigger>
            <TabsTrigger value="efficiency">Distributor Efficiency</TabsTrigger>
          </TabsList>

          {activeTab === "performance" && (
            <div className="relative w-64">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search suppliers or mill IDs"
                aria-label="Search suppliers or mill IDs"
                className="h-8 pl-8 text-xs"
              />
            </div>
          )}
        </div>

        <TabsContent value="performance" className="mt-4 flex flex-col gap-5">
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Card>
              <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
                <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">Tracked Suppliers</CardTitle>
                <Factory className="h-4 w-4 text-[var(--brand-tertiary)]" aria-hidden="true" />
              </CardHeader>
              <CardContent className="pt-0">
                {isLoading || relLoading ? (
                  <Skeleton className="h-8 w-20" />
                ) : (
                  <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                    {reliability?.summary.total_suppliers ?? suppliers.length}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
                <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
                  Observed On-Time Rate
                </CardTitle>
                <ShieldCheck className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
              </CardHeader>
              <CardContent className="pt-0">
                {relLoading ? (
                  <Skeleton className="h-8 w-20" />
                ) : (
                  <p className="font-headline text-2xl font-bold tabular-nums text-[var(--status-success)]">
                    {reliability?.summary.observed_network_on_time_rate_pct !== null &&
                    reliability?.summary.observed_network_on_time_rate_pct !== undefined
                      ? `${reliability.summary.observed_network_on_time_rate_pct.toFixed(1)}%`
                      : avgReliability !== null
                        ? `${avgReliability}%`
                        : "Unavailable"}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
                <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
                  Observed Delay Events
                </CardTitle>
                <Zap className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
              </CardHeader>
              <CardContent className="pt-0">
                {relLoading ? (
                  <Skeleton className="h-8 w-20" />
                ) : (
                  <p className="font-headline text-2xl font-bold tabular-nums text-[var(--status-warning)]">
                    {reliability?.summary.total_observed_delay_events ?? 0}
                  </p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
                <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
                  Historical Trend Data
                </CardTitle>
                <Timer className="h-4 w-4 text-[var(--brand-tertiary)]" aria-hidden="true" />
              </CardHeader>
              <CardContent className="pt-0">
                <StatusPill
                  label={
                    reliability?.summary.trend_available
                      ? "Trend Series Active"
                      : "Insufficient Observations (trend_available: false)"
                  }
                  tone={reliability?.summary.trend_available ? "success" : "neutral"}
                />
              </CardContent>
            </Card>
          </section>

          {reliability?.summary.data_note && (
            <div className="rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] px-4 py-2.5 text-[11px] text-[var(--text-secondary)]">
              {reliability.summary.data_note}
            </div>
          )}

          {filteredPerf.length > 0 && (
            <Card>
              <CardHeader>
                <CardTitle>Observed Supplier Reliability Matrix</CardTitle>
                <CardDescription>
                  Observed PO delivery rates, delay frequencies, and expedite SLA terms (zero fabricated history).
                </CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                    <tr>
                      <th className="py-2 pr-3 font-medium">Supplier</th>
                      <th className="py-2 pr-3 font-medium">Configured Score</th>
                      <th className="py-2 pr-3 font-medium">Observed On-Time Rate</th>
                      <th className="py-2 pr-3 font-medium">Delay Freq</th>
                      <th className="py-2 pr-3 font-medium">Avg Delay</th>
                      <th className="py-2 text-right font-medium">Expedite Terms</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {filteredPerf.map((s) => (
                      <tr key={s.code} className="hover:bg-[var(--bg-elevated)]">
                        <td className="py-2.5 pr-3">
                          <span className="font-semibold text-[var(--text-primary)]">{s.name}</span>
                          <span className="ml-2 font-mono text-[11px] text-[var(--brand-tertiary)]">{s.code}</span>
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--text-secondary)]">
                          {Math.round(s.configured_reliability_score * 100)}%
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--status-success)]">
                          {s.observed_on_time_delivery_rate_pct !== null
                            ? `${s.observed_on_time_delivery_rate_pct.toFixed(1)}%`
                            : "—"}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--text-primary)]">
                          {s.observed_delay_frequency} / {s.total_purchase_orders} POs
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--status-warning)]">
                          {s.avg_delay_duration_days !== null
                            ? `${s.avg_delay_duration_days.toFixed(1)}d`
                            : "—"}
                        </td>
                        <td className="py-2.5 text-right font-mono text-[11px] text-[var(--text-primary)]">
                          {s.expedite_lead_hours !== null
                            ? `${s.expedite_lead_hours}h • ${formatUsd(s.expedite_surcharge_usd ?? 0)}/box`
                            : "Standard only"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}

          <SupplierReliabilityChart
            suppliers={overview?.suppliers}
            disruptions={overview?.active_disruptions}
            isLoading={isLoading}
            error={error}
            onRetry={() => void refetch()}
          />
        </TabsContent>

        <TabsContent value="efficiency" className="mt-4 flex flex-col gap-5">
          {effLoading ? (
            <Skeleton className="h-64 w-full" />
          ) : efficiency ? (
            <>
              <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                <Card>
                  <CardHeader className="border-b-0 pb-1">
                    <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
                      Warehouse Utilisation
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                      {efficiency.summary.warehouse_utilisation_pct.toFixed(1)}%
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {formatQuantity(efficiency.summary.total_available_to_promise, "boxes")} ATP
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="border-b-0 pb-1">
                    <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
                      Overall Fill Rate
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="font-headline text-2xl font-bold tabular-nums text-[var(--status-success)]">
                      {efficiency.summary.overall_fill_rate_pct !== null
                        ? `${efficiency.summary.overall_fill_rate_pct.toFixed(1)}%`
                        : "—"}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {efficiency.summary.protected_orders} protected / {efficiency.summary.total_orders} orders
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="border-b-0 pb-1">
                    <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
                      Transfer Share
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="font-headline text-2xl font-bold tabular-nums text-[var(--brand-tertiary)]">
                      {efficiency.summary.transfer_share_pct !== null
                        ? `${efficiency.summary.transfer_share_pct.toFixed(1)}%`
                        : "—"}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {efficiency.summary.total_transfer_boxes} transfer vs {efficiency.summary.total_expedite_boxes} expedite
                    </p>
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader className="border-b-0 pb-1">
                    <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
                      Measured Fulfilment SLA
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                      {efficiency.summary.avg_fulfilment_hours_measured !== null
                        ? `${efficiency.summary.avg_fulfilment_hours_measured.toFixed(1)}h`
                        : "—"}
                    </p>
                    <p className="text-[11px] text-[var(--text-muted)]">
                      Cost/order:{" "}
                      {efficiency.summary.distribution_cost_per_order_measured_usd !== null
                        ? formatUsd(efficiency.summary.distribution_cost_per_order_measured_usd)
                        : "—"}
                    </p>
                  </CardContent>
                </Card>
              </section>

              <Card>
                <CardHeader>
                  <CardTitle>Facility Efficiency Breakdown</CardTitle>
                  <CardDescription>
                    Warehouse capacity utilisation, order fill rates, and inter-warehouse transfer volume.
                  </CardDescription>
                </CardHeader>
                <CardContent className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="py-2 pr-3 font-medium">Facility / Hub</th>
                        <th className="py-2 pr-3 font-medium">ATP / Physical</th>
                        <th className="py-2 pr-3 font-medium">Utilisation</th>
                        <th className="py-2 pr-3 font-medium">Fill Rate</th>
                        <th className="py-2 pr-3 font-medium">Avg Recovery</th>
                        <th className="py-2 text-right font-medium">Cost / Order</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {efficiency.warehouses.map((w) => (
                        <tr key={w.warehouse_code} className="hover:bg-[var(--bg-elevated)]">
                          <td className="py-2.5 pr-3">
                            <span className="font-semibold text-[var(--text-primary)]">{w.warehouse_name}</span>
                            <span className="ml-2 font-mono text-[11px] text-[var(--brand-tertiary)]">
                              {w.warehouse_code}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--text-primary)]">
                            {w.available_to_promise} / {w.physical_units}
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--text-secondary)]">
                            {w.utilisation_pct.toFixed(1)}%
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--status-success)]">
                            {w.fill_rate_pct !== null ? `${w.fill_rate_pct.toFixed(1)}%` : "—"}
                          </td>
                          <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--text-secondary)]">
                            {w.avg_recovery_completion_hours !== null
                              ? `${w.avg_recovery_completion_hours.toFixed(1)}h`
                              : "—"}
                          </td>
                          <td className="py-2.5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                            {w.distribution_cost_per_order_usd !== null
                              ? formatUsd(w.distribution_cost_per_order_usd)
                              : "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Truck className="h-4 w-4 text-[var(--brand-tertiary)]" aria-hidden="true" />
                    <CardTitle>Transfer Lane Benchmarks</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {efficiency.lane_benchmarks.map((lane) => (
                    <div
                      key={lane.lane_id}
                      className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 text-xs"
                    >
                      <div className="font-mono font-semibold text-[var(--text-primary)]">
                        {lane.source_warehouse_code} → {lane.dest_warehouse_code}
                      </div>
                      <div className="mt-1 flex items-center justify-between text-[11px] text-[var(--text-secondary)]">
                        <span>{formatUsd(lane.cost_per_unit_usd)} / box</span>
                        <span className="font-mono text-[var(--brand-tertiary)]">{lane.transit_hours}h transit</span>
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </>
          ) : (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              Distributor efficiency metrics unavailable.
            </p>
          )}
        </TabsContent>
      </Tabs>
    </motion.div>
  );
}
