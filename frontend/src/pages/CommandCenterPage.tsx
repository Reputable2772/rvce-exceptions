import { motion } from "framer-motion";
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  PackageCheck,
  ShieldAlert,
  Truck,
} from "lucide-react";
import { Link } from "react-router-dom";
import { isEndpointUnavailableError } from "@/api/client";
import { useHealthQuery } from "@/api/health";
import { useOverviewQuery } from "@/api/overview";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatQuantity } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.04 } },
};

const ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.16, ease: [0.16, 1, 0.3, 1] as const } },
};

export function CommandCenterPage() {
  const { data: health } = useHealthQuery();
  const {
    data: overview,
    isLoading: overviewLoading,
    error: overviewError,
    refetch: refetchOverview,
  } = useOverviewQuery();

  const overviewUnavailable = isEndpointUnavailableError(overviewError);
  const activeDisruptions = overview?.active_disruptions ?? [];
  const primaryDisruption = activeDisruptions[0] ?? null;
  const warehouses = overview?.warehouses ?? [];
  const orders = overview?.customer_orders ?? [];

  const totalPhysical = warehouses.reduce((sum, w) => sum + (w.physical ?? 0), 0);
  const totalReserved = warehouses.reduce((sum, w) => sum + (w.reserved ?? 0), 0);
  const totalAtp = warehouses.reduce((sum, w) => sum + (w.available_to_promise ?? 0), 0);
  const atRiskOrders = orders.filter((o) => {
    const s = o.risk_status ?? o.status;
    return s === "AT_RISK" || s === "DELAYED";
  });

  return (
    <motion.div
      variants={CONTAINER_VARIANTS}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-6"
    >
      {/* Top Action Callout Banner */}
      <motion.section variants={ITEM_VARIANTS}>
        <div
          className={cn(
            "flex flex-col gap-4 rounded-[8px] border p-5 sm:flex-row sm:items-center sm:justify-between",
            primaryDisruption
              ? "border-[#FF4571]/60 bg-[#461921]/45"
              : "border-[#2D2929] bg-[#1B1919]",
          )}
        >
          <div className="flex items-start gap-3.5">
            <div
              className={cn(
                "flex h-10 w-10 shrink-0 items-center justify-center rounded-[8px] border",
                primaryDisruption
                  ? "border-[#FF4571]/50 bg-[#461921] text-[#FF4571]"
                  : "border-[#61DF84]/40 bg-[#61DF84]/10 text-[#61DF84]",
              )}
            >
              {primaryDisruption ? (
                <ShieldAlert className="h-5 w-5" aria-hidden="true" />
              ) : (
                <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              )}
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[#FF4571]">
                  {primaryDisruption ? "Active Disruption Recovery" : "Network Nominal"}
                </span>
                {primaryDisruption && (
                  <StatusPill
                    label={primaryDisruption.status}
                    tone={
                      primaryDisruption.status === "NEEDS_CONFIRMATION" ? "warning" : "primary"
                    }
                  />
                )}
                {health?.demo_mode && (
                  <StatusPill label="Dunder Mifflin Seed" tone="neutral" showDot={false} />
                )}
              </div>
              <h2 className="mt-1 font-headline text-lg font-bold text-[#FAF7F7]">
                {primaryDisruption
                  ? `${primaryDisruption.supplier_name ?? primaryDisruption.supplier_id ?? "Supplier"} — ${primaryDisruption.po_number ?? primaryDisruption.id}`
                  : "Supply Chain Nominal — Ready for Disruption Intake"}
              </h2>
              <p className="mt-0.5 text-xs text-[#B2ACAD]">
                {primaryDisruption
                  ? `${primaryDisruption.delay_days ?? 0}d delay on ${primaryDisruption.sku ?? "SKU"} (${formatQuantity(primaryDisruption.affected_qty, "boxes")}). ${atRiskOrders.length} customer order(s) currently at risk.`
                  : "Ingest a supplier delay notice, inspect blast-radius dependencies, and run HiGHS MILP recovery optimization."}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button asChild variant="primary" size="md">
              <Link to="/incidents">
                {primaryDisruption ? "Open Incident Workspace" : "Ingest Disruption"}
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </motion.section>

      {overviewError ? (
        <EndpointUnavailableState
          endpoint="GET /api/v1/overview"
          title={overviewUnavailable ? "Overview Endpoint Unavailable" : "Failed to Load Overview"}
          description="Connect the backend API to view live warehouse ATP, active disruptions, and customer orders."
          isUnavailable={overviewUnavailable}
          errorMessage={overviewError instanceof Error ? overviewError.message : undefined}
          onRetry={() => void refetchOverview()}
        />
      ) : (
        <>
          {/* 4-Card Onyx KPI Strip */}
          <motion.section
            variants={ITEM_VARIANTS}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
          >
            <Card>
              <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
                <CardTitle className="text-xs font-medium text-[#B2ACAD]">Physical Stock</CardTitle>
                <Boxes className="h-4 w-4 text-[#28D5D1]" aria-hidden="true" />
              </CardHeader>
              <CardContent className="pt-0">
                {overviewLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <p className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                    {formatQuantity(totalPhysical, "boxes")}
                  </p>
                )}
                <p className="mt-1 text-[11px] text-[#8A8384]">
                  Across {warehouses.length} warehouse(s)
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
                <CardTitle className="text-xs font-medium text-[#B2ACAD]">Reserved Stock</CardTitle>
                <PackageCheck className="h-4 w-4 text-[#FFC047]" aria-hidden="true" />
              </CardHeader>
              <CardContent className="pt-0">
                {overviewLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <p className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                    {formatQuantity(totalReserved, "boxes")}
                  </p>
                )}
                <p className="mt-1 text-[11px] text-[#8A8384]">Committed to open orders</p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
                <CardTitle className="text-xs font-medium text-[#B2ACAD]">
                  Available to Promise
                </CardTitle>
                <CheckCircle2 className="h-4 w-4 text-[#61DF84]" aria-hidden="true" />
              </CardHeader>
              <CardContent className="pt-0">
                {overviewLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <p className="font-headline text-2xl font-bold tabular-nums text-[#61DF84]">
                    {formatQuantity(totalAtp, "boxes")}
                  </p>
                )}
                <p className="mt-1 text-[11px] text-[#8A8384]">
                  Physical - Reserved - Safety Buffer
                </p>
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
                <CardTitle className="text-xs font-medium text-[#B2ACAD]">
                  Active Disruption
                </CardTitle>
                <AlertTriangle className="h-4 w-4 text-[#FF4571]" aria-hidden="true" />
              </CardHeader>
              <CardContent className="pt-0">
                {overviewLoading ? (
                  <Skeleton className="h-8 w-24" />
                ) : (
                  <div className="flex items-baseline justify-between gap-2">
                    <p className="font-headline text-2xl font-bold tabular-nums text-[#FAF7F7]">
                      {activeDisruptions.length}
                    </p>
                    <StatusPill
                      label={`${atRiskOrders.length} Orders At Risk`}
                      tone={atRiskOrders.length > 0 ? "critical" : "success"}
                    />
                  </div>
                )}
                <p className="mt-1 text-[11px] text-[#8A8384]">
                  {primaryDisruption?.po_number
                    ? `Primary: ${primaryDisruption.po_number}`
                    : "No open incidents"}
                </p>
              </CardContent>
            </Card>
          </motion.section>

          {/* Main 2-Column Overview: Active Disruption Details + At-Risk Customer Orders */}
          <motion.section
            variants={ITEM_VARIANTS}
            className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start"
          >
            {/* Active Disruption Detail Card */}
            <Card className="lg:col-span-5">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>Active Disruption</CardTitle>
                  <StatusPill
                    label={primaryDisruption ? primaryDisruption.status : "CLEAR"}
                    tone={primaryDisruption ? "primary" : "success"}
                  />
                </div>
                <CardDescription>
                  Latest supplier shipment exception under operational triage.
                </CardDescription>
              </CardHeader>
              <CardContent>
                {overviewLoading ? (
                  <Skeleton className="h-44 w-full" />
                ) : !primaryDisruption ? (
                  <div className="rounded-[6px] border border-dashed border-[#2D2929] bg-[#060606]/60 p-6 text-center">
                    <p className="text-xs font-medium text-[#FAF7F7]">No Active Disruptions</p>
                    <p className="mt-1 text-[11px] text-[#B2ACAD]">
                      Use Incident Workspace to ingest a supplier email, PDF, or demo preset.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3 text-xs">
                    <div className="grid grid-cols-2 gap-3 rounded-[6px] border border-[#2D2929] bg-[#232020] p-3">
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-[#B2ACAD]">
                          Supplier
                        </span>
                        <p className="mt-0.5 font-semibold text-[#FAF7F7]">
                          {primaryDisruption.supplier_name ?? primaryDisruption.supplier_id ?? "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-[#B2ACAD]">
                          Purchase Order
                        </span>
                        <p className="mt-0.5 font-mono font-semibold text-[#28D5D1]">
                          {primaryDisruption.po_number ?? "—"}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-[#B2ACAD]">
                          SKU / Qty
                        </span>
                        <p className="mt-0.5 font-mono text-[#FAF7F7]">
                          {primaryDisruption.sku ?? "—"} •{" "}
                          {formatQuantity(primaryDisruption.affected_qty, "boxes")}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] uppercase tracking-wider text-[#B2ACAD]">
                          Delay
                        </span>
                        <p className="mt-0.5 font-mono font-semibold text-[#FFC047]">
                          +{primaryDisruption.delay_days ?? 0} days
                        </p>
                      </div>
                    </div>
                    {primaryDisruption.reason && (
                      <p className="rounded-[6px] border border-[#2D2929] bg-[#060606] p-3 text-[11px] text-[#B2ACAD]">
                        {primaryDisruption.reason}
                      </p>
                    )}
                    <div className="flex justify-end">
                      <Button asChild variant="primary" size="sm">
                        <Link to="/incidents">
                          Trace Blast Radius &amp; Plan Recovery
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </Link>
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>

            {/* At-Risk Customer Orders Table */}
            <Card className="lg:col-span-7">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle>Customer Orders &amp; SLA Exposure</CardTitle>
                  <StatusPill
                    label={`${orders.length} Tracked`}
                    tone="secondary"
                    showDot={false}
                  />
                </div>
                <CardDescription>
                  Live customer commitment status across Dunder Mifflin regional fulfillment.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {overviewLoading ? (
                  <div className="p-5">
                    <Skeleton className="h-44 w-full" />
                  </div>
                ) : orders.length === 0 ? (
                  <p className="p-6 text-center text-xs text-[#B2ACAD]">
                    No customer orders returned by overview endpoint.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#2D2929] bg-[#232020] text-[11px] uppercase tracking-wider text-[#B2ACAD]">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Order</th>
                          <th className="px-4 py-2.5 font-semibold">Customer</th>
                          <th className="px-4 py-2.5 font-semibold">SKU / Qty</th>
                          <th className="px-4 py-2.5 font-semibold">Deadline</th>
                          <th className="px-4 py-2.5 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#2D2929]">
                        {orders.map((order) => {
                          const status = order.risk_status ?? order.status ?? "UNKNOWN";
                          const tone =
                            status === "AT_RISK"
                              ? "critical"
                              : status === "DELAYED"
                                ? "warning"
                                : status === "PROTECTED" || status === "SAFE" || status === "ON_TRACK"
                                  ? "success"
                                  : "neutral";
                          return (
                            <tr key={order.order_number} className="hover:bg-[#232020]/60">
                              <td className="px-4 py-2.5 font-mono font-semibold text-[#FAF7F7]">
                                {order.order_number}
                              </td>
                              <td className="px-4 py-2.5 text-[#FAF7F7]">{order.customer_name}</td>
                              <td className="px-4 py-2.5 font-mono text-[#B2ACAD]">
                                {order.sku} • {order.quantity}
                              </td>
                              <td className="px-4 py-2.5 font-mono text-[#B2ACAD]">
                                {order.delivery_deadline?.slice(0, 10) ?? "—"}
                              </td>
                              <td className="px-4 py-2.5">
                                <StatusPill label={status} tone={tone} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </motion.section>

          {/* Quick Workspace Cards */}
          <motion.section
            variants={ITEM_VARIANTS}
            className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4"
          >
            {[
              {
                to: "/incidents",
                title: "Incident Workspace",
                desc: "Intake, confirmation gate, blast-radius graph, What-If & MILP plans.",
                icon: ShieldAlert,
              },
              {
                to: "/shipments",
                title: "Shipment Tracking",
                desc: "Live network map and simulated MQTT telemetry feed.",
                icon: Truck,
              },
              {
                to: "/inventory",
                title: "Inventory & Forecasting",
                desc: "Warehouse ATP, demand forecast, shortage risk & restock.",
                icon: Boxes,
              },
              {
                to: "/audit",
                title: "Audit & Sustainability",
                desc: "Manual vs. MILP baseline, SDG estimates & audit ledger.",
                icon: CheckCircle2,
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group rounded-[8px] border border-[#2D2929] bg-[#1B1919] p-4 transition-colors hover:border-[#FF4571]/60 hover:bg-[#232020]"
                >
                  <div className="flex items-center justify-between">
                    <Icon className="h-4 w-4 text-[#FF4571]" aria-hidden="true" />
                    <ArrowRight
                      className="h-3.5 w-3.5 text-[#8A8384] transition-transform group-hover:translate-x-0.5 group-hover:text-[#FAF7F7]"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-3 text-xs font-semibold text-[#FAF7F7]">{item.title}</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-[#B2ACAD]">{item.desc}</p>
                </Link>
              );
            })}
          </motion.section>
        </>
      )}
    </motion.div>
  );
}
