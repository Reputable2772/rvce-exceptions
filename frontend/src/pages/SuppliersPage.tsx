import { motion } from "framer-motion";
import { Factory, Plus, Search, ShieldCheck, Timer, Truck, Zap } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  useDistributorEfficiencyQuery,
  useSupplierReliabilityQuery,
} from "@/api/analytics";
import { useCreatePurchaseOrderMutation, useCreateSupplierMutation, useProductsQuery } from "@/api/catalog";
import { NormalizedApiError } from "@/api/client";
import { useOverviewQuery } from "@/api/overview";
import { SupplierReliabilityChart } from "@/components/audit/SupplierReliabilityChart";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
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
  const { notify } = useToast();
  const createSupplier = useCreateSupplierMutation();
  const createPurchaseOrder = useCreatePurchaseOrderMutation();
  const { data: catalogProducts } = useProductsQuery();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedSupplierCode, setSelectedSupplierCode] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [supCode, setSupCode] = useState("");
  const [supName, setSupName] = useState("");
  const [supLocation, setSupLocation] = useState("Erie, PA");
  const [supReliability, setSupReliability] = useState("0.92");
  const [supLeadHours, setSupLeadHours] = useState("24");
  const [supSurcharge, setSupSurcharge] = useState("7.50");

  const [poOpen, setPoOpen] = useState(false);
  const [poNumber, setPoNumber] = useState("");
  const [poSku, setPoSku] = useState("SKU-A4-WHT");
  const [poQty, setPoQty] = useState("500");
  const [poWarehouse, setPoWarehouse] = useState("WH-SCR");
  const [poDelivery, setPoDelivery] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 4);
    return d.toISOString().slice(0, 10);
  });
  const [poCreateShipment, setPoCreateShipment] = useState(true);
  const [poCarrier, setPoCarrier] = useState("Dunder Freight");
  const [poShipmentCode, setPoShipmentCode] = useState("");

  const handleAddSupplier = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await createSupplier.mutateAsync({
        code: supCode.trim(),
        name: supName.trim(),
        location: supLocation.trim() || undefined,
        reliability_score: Number(supReliability),
        expedite_lead_hours: supLeadHours.trim() ? Number(supLeadHours) : null,
        expedite_surcharge_usd: supSurcharge.trim() ? Number(supSurcharge) : null,
      });
      notify({
        tone: "success",
        title: "Supplier Added",
        description: `${res.code} (${res.name}) added to supplier directory.`,
      });
      setAddOpen(false);
      setSupCode("");
      setSupName("");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Failed to add supplier.";
      notify({ tone: "error", title: "Create Supplier Failed", description: msg });
    }
  };

  const handleCreatePurchaseOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedSupplier) return;
    try {
      const res = await createPurchaseOrder.mutateAsync({
        supplier_code: selectedSupplier.code,
        po_number: poNumber.trim(),
        sku: poSku,
        quantity: Number(poQty),
        warehouse_code: poWarehouse,
        expected_delivery: poDelivery,
        create_shipment: poCreateShipment,
        carrier: poCreateShipment ? poCarrier.trim() || "Dunder Freight" : undefined,
        shipment_code: poCreateShipment && poShipmentCode.trim() ? poShipmentCode.trim() : undefined,
      });
      notify({
        tone: "success",
        title: "Purchase Order Created",
        description: res.shipment_code
          ? `${res.po_number} (${res.quantity} ${res.sku} → ${res.warehouse_code}) dispatched as ${res.shipment_code}.`
          : `${res.po_number} (${res.quantity} ${res.sku} → ${res.warehouse_code}) registered.`,
      });
      setPoOpen(false);
      setPoNumber("");
      setPoShipmentCode("");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Failed to create purchase order.";
      notify({ tone: "error", title: "Create PO Failed", description: msg });
    }
  };

  const suppliers = overview?.suppliers ?? [];
  const perfItems = reliability?.suppliers ?? [];
  const selectedSupplier = useMemo(
    () => perfItems.find((s) => s.code === selectedSupplierCode) ?? null,
    [perfItems, selectedSupplierCode],
  );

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
            <div className="flex flex-wrap items-center gap-2">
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
              <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                Add Supplier
              </Button>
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
                      Observed PO delivery rates, delay frequencies, and expedite SLA terms. Click any supplier row to inspect all purchase orders placed with them.
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                        <tr>
                          <th className="py-2 pr-3 font-medium">Supplier</th>
                          <th className="py-2 pr-3 font-medium">Location</th>
                          <th className="py-2 pr-3 font-medium">Configured Score</th>
                          <th className="py-2 pr-3 font-medium">Observed On-Time Rate</th>
                          <th className="py-2 pr-3 font-medium">Delay Freq</th>
                          <th className="py-2 pr-3 font-medium">Avg Delay</th>
                          <th className="py-2 text-right font-medium">Expedite Terms</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-subtle)]">
                        {filteredPerf.map((s) => {
                          const isSelected = selectedSupplierCode === s.code;
                          return (
                            <tr
                              key={s.code}
                              onClick={() =>
                                setSelectedSupplierCode((prev) => (prev === s.code ? null : s.code))
                              }
                              className={
                                isSelected
                                  ? "cursor-pointer bg-[var(--brand-soft)] text-[var(--text-primary)]"
                                  : "cursor-pointer hover:bg-[var(--bg-elevated)]"
                              }
                            >
                              <td className="py-2.5 pr-3">
                                <span className="font-semibold text-[var(--text-primary)]">{s.name}</span>
                                <span className="ml-2 font-mono text-[11px] text-[var(--brand-tertiary)]">{s.code}</span>
                              </td>
                              <td className="py-2.5 pr-3 text-[11px] text-[var(--text-secondary)]">
                                {suppliers.find((sup) => sup.code === s.code)?.location ??
                                  suppliers.find((sup) => sup.code === s.code)?.city ??
                                  "—"}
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
                          );
                        })}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          )}

          {selectedSupplier && (
            <Card>
              <CardHeader className="flex-row items-center justify-between gap-2">
                <div>
                  <CardTitle>
                    Purchase Orders with {selectedSupplier.name} ({selectedSupplier.code})
                  </CardTitle>
                  <CardDescription>
                    All recorded purchase orders and delivery schedules for this supplier.
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      setPoNumber(`PO-2026-${Math.floor(200 + Math.random() * 799)}`);
                      setPoSku(catalogProducts?.[0]?.sku ?? "SKU-A4-WHT");
                      setPoWarehouse(overview?.warehouses?.[0]?.warehouse_code ?? "WH-SCR");
                      setPoOpen(true);
                    }}
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    Add PO / Shipment
                  </Button>
                  <button
                    type="button"
                    onClick={() => setSelectedSupplierCode(null)}
                    className="rounded border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
                  >
                    Close
                  </button>
                </div>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                {!selectedSupplier.purchase_orders || selectedSupplier.purchase_orders.length === 0 ? (
                  <p className="py-4 text-xs text-[var(--text-muted)]">
                    No purchase orders recorded for {selectedSupplier.name}.
                  </p>
                ) : (
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                      <tr>
                        <th className="py-2 pr-3 font-medium">PO Number</th>
                        <th className="py-2 pr-3 font-medium">SKU</th>
                        <th className="py-2 pr-3 font-medium">Quantity</th>
                        <th className="py-2 pr-3 font-medium">Warehouse</th>
                        <th className="py-2 pr-3 font-medium">Status</th>
                        <th className="py-2 pr-3 font-medium">Expected</th>
                        <th className="py-2 text-right font-medium">Revised</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[var(--border-subtle)]">
                      {selectedSupplier.purchase_orders.map((po) => (
                        <tr key={`${po.po_number}-${po.sku}`} className="hover:bg-[var(--bg-elevated)]">
                          <td className="py-2 pr-3 font-mono font-semibold text-[var(--text-primary)]">
                            {po.po_number}
                          </td>
                          <td className="py-2 pr-3 font-mono text-[var(--text-secondary)]">{po.sku}</td>
                          <td className="py-2 pr-3 font-mono tabular-nums text-[var(--text-primary)]">
                            {formatQuantity(po.quantity, "boxes")}
                          </td>
                          <td className="py-2 pr-3 font-mono text-[var(--brand-tertiary)]">
                            {po.warehouse_code}
                          </td>
                          <td className="py-2 pr-3">
                            <StatusPill
                              label={po.status}
                              tone={
                                po.status === "DELAYED"
                                  ? "critical"
                                  : po.status === "DELIVERED"
                                    ? "success"
                                    : "warning"
                              }
                            />
                          </td>
                          <td className="py-2 pr-3 font-mono text-[11px] text-[var(--text-secondary)]">
                            {po.expected_delivery}
                          </td>
                          <td className="py-2 text-right font-mono text-[11px] text-[var(--status-warning)]">
                            {po.revised_delivery ?? "—"}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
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

      <Dialog open={poOpen} onOpenChange={setPoOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Create Purchase Order {selectedSupplier ? `for ${selectedSupplier.name} (${selectedSupplier.code})` : ""}
            </DialogTitle>
            <DialogDescription>
              Specify what this supplier is providing, destination warehouse, delivery date, and optional live shipment dispatch.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreatePurchaseOrder(e)} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">PO Number</span>
                <Input
                  required
                  placeholder="PO-2026-201"
                  value={poNumber}
                  onChange={(e) => setPoNumber(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Product SKU</span>
                <select
                  value={poSku}
                  onChange={(e) => setPoSku(e.target.value)}
                  className="h-9 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  {(catalogProducts && catalogProducts.length > 0
                    ? catalogProducts
                    : [{ sku: "SKU-A4-WHT", name: "A4 White Copy Paper" }]
                  ).map((p) => (
                    <option key={p.sku} value={p.sku}>
                      {p.sku} — {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Quantity (boxes)</span>
                <Input
                  required
                  type="number"
                  min="1"
                  value={poQty}
                  onChange={(e) => setPoQty(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Dest Warehouse</span>
                <select
                  value={poWarehouse}
                  onChange={(e) => setPoWarehouse(e.target.value)}
                  className="h-9 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  {(overview?.warehouses ?? [{ warehouse_code: "WH-SCR", warehouse_name: "Scranton" }]).map((w) => (
                    <option key={w.warehouse_code} value={w.warehouse_code}>
                      {w.warehouse_code} — {w.warehouse_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Expected Delivery</span>
                <Input
                  required
                  type="date"
                  value={poDelivery}
                  onChange={(e) => setPoDelivery(e.target.value)}
                />
              </label>
            </div>
            <div className="rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-3 space-y-2.5">
              <label className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={poCreateShipment}
                  onChange={(e) => setPoCreateShipment(e.target.checked)}
                />
                <span className="font-medium text-[var(--text-primary)]">
                  Dispatch as live transit shipment (shows on Shipments map)
                </span>
              </label>
              {poCreateShipment && (
                <div className="grid grid-cols-2 gap-3 pt-1">
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[var(--text-secondary)]">Carrier</span>
                    <Input
                      placeholder="Dunder Freight"
                      value={poCarrier}
                      onChange={(e) => setPoCarrier(e.target.value)}
                    />
                  </label>
                  <label className="flex flex-col gap-1">
                    <span className="text-[11px] text-[var(--text-secondary)]">Shipment Code (optional)</span>
                    <Input
                      placeholder="Auto-generated (SHP-...)"
                      value={poShipmentCode}
                      onChange={(e) => setPoShipmentCode(e.target.value)}
                    />
                  </label>
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setPoOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createPurchaseOrder.isPending}>
                {createPurchaseOrder.isPending ? "Saving..." : "Create PO"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add New Supplier</DialogTitle>
            <DialogDescription>
              Register a vendor in the operational database with optional expedite SLA terms.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleAddSupplier(e)} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Supplier Code</span>
                <Input
                  required
                  placeholder="SUP-06"
                  value={supCode}
                  onChange={(e) => setSupCode(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Reliability (0.05–1.0)</span>
                <Input
                  required
                  type="number"
                  step="0.01"
                  min="0.05"
                  max="1"
                  value={supReliability}
                  onChange={(e) => setSupReliability(e.target.value)}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Supplier Name</span>
                <Input
                  required
                  placeholder="Weyerhaeuser Paper Co."
                  value={supName}
                  onChange={(e) => setSupName(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Location</span>
                <Input
                  required
                  placeholder="Erie, PA"
                  value={supLocation}
                  onChange={(e) => setSupLocation(e.target.value)}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Expedite Lead (hrs)</span>
                <Input
                  type="number"
                  min="1"
                  value={supLeadHours}
                  onChange={(e) => setSupLeadHours(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Expedite Surcharge ($)</span>
                <Input
                  type="number"
                  step="0.5"
                  min="0"
                  value={supSurcharge}
                  onChange={(e) => setSupSurcharge(e.target.value)}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createSupplier.isPending}>
                {createSupplier.isPending ? "Saving..." : "Create Supplier"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
