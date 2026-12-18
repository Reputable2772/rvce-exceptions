import { motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, ClipboardList, Plus, Search, ShieldAlert, Truck, UserPlus } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  useCreateCustomerMutation,
  useCreateCustomerShipmentMutation,
  useCreateOrderMutation,
  useCustomersQuery,
  useFulfillOrderMutation,
  useProductsQuery,
} from "@/api/catalog";
import { NormalizedApiError } from "@/api/client";
import { useOverviewQuery } from "@/api/overview";
import { useTrackingShipmentsQuery } from "@/api/planning";
import { DeliveryRouteOptimizerPanel } from "@/components/command-center/DeliveryRouteOptimizerPanel";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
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
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";
import { formatQuantity, formatUsd } from "@/lib/formatters";
import { cn } from "@/lib/utils";

function statusTone(status: string): "success" | "warning" | "critical" | "primary" | "neutral" {
  switch (status.toUpperCase()) {
    case "FULFILLED":
    case "PROTECTED":
    case "SAFE":
    case "ON_TRACK":
      return "success";
    case "AT_RISK":
    case "DELAYED":
    case "SHORTAGE":
      return "critical";
    case "PARTIAL":
    case "OPEN":
      return "warning";
    default:
      return "neutral";
  }
}

export function OrdersPage() {
  const { notify } = useToast();
  const { selectedPlan } = useIncidentContext();
  const [activeTab, setActiveTab] = useState<"orders" | "routes">("orders");
  const { data: overview, isLoading, error, refetch } = useOverviewQuery();
  const { data: tracking } = useTrackingShipmentsQuery();
  const { data: products } = useProductsQuery();
  const { data: customers } = useCustomersQuery();
  const createOrder = useCreateOrderMutation();
  const fulfillOrder = useFulfillOrderMutation();
  const createCustomer = useCreateCustomerMutation();
  const createCustomerShipment = useCreateCustomerShipmentMutation();

  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("ALL");
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addCustomerOpen, setAddCustomerOpen] = useState(false);
  const [dispatchOpen, setDispatchOpen] = useState(false);
  const [custCode, setCustCode] = useState("");
  const [custName, setCustName] = useState("");
  const [custLocation, setCustLocation] = useState("Scranton, PA");
  const [custTier, setCustTier] = useState<"CRITICAL" | "HIGH" | "MEDIUM" | "LOW">("HIGH");
  const [shipCarrier, setShipCarrier] = useState("Dunder Local Courier");
  const [shipCode, setShipCode] = useState("");
  const [shipArrival, setShipArrival] = useState("2026-12-24");
  const [orderNum, setOrderNum] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [orderLocation, setOrderLocation] = useState("Scranton, PA");
  const [warehouseCode, setWarehouseCode] = useState("WH-SCR");
  const [sku, setSku] = useState("SKU-A4-WHT");
  const [qty, setQty] = useState("150");
  const [deadline, setDeadline] = useState("2026-12-24");
  const [priority, setPriority] = useState<"CRITICAL" | "HIGH" | "MEDIUM" | "LOW">("HIGH");
  const [penalty, setPenalty] = useState("650");

  const handleFulfillOrder = async (orderNumber: string) => {
    try {
      const res = await fulfillOrder.mutateAsync(orderNumber);
      notify({
        tone: "success",
        title: `Order ${res.order_number} Fulfilled`,
        description: `Allocated ${res.allocated_qty} boxes from warehouse ATP.`,
      });
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Failed to fulfill order.";
      notify({ tone: "error", title: "Fulfillment Blocked", description: msg });
    }
  };

  const handleAddOrder = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await createOrder.mutateAsync({
        order_number: orderNum.trim(),
        customer_name: customerName.trim(),
        delivery_location: orderLocation.trim() || undefined,
        warehouse_code: warehouseCode,
        sku,
        quantity: Number(qty),
        delivery_deadline: deadline,
        priority,
        penalty_usd: Number(penalty),
      });
      notify({
        tone: "success",
        title: "Order Created",
        description: `${res.order_number} added to fulfillment queue.`,
      });
      setAddOpen(false);
      setOrderNum("");
      setCustomerName("");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Failed to add order.";
      notify({ tone: "error", title: "Create Order Failed", description: msg });
    }
  };

  const handleAddCustomer = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await createCustomer.mutateAsync({
        code: custCode.trim(),
        name: custName.trim(),
        location: custLocation.trim(),
        priority_tier: custTier,
      });
      notify({
        tone: "success",
        title: "Customer Added",
        description: `${res.code} (${res.name}) registered in customer directory.`,
      });
      setCustomerName(res.name);
      setOrderLocation(res.location);
      setPriority(res.priority_tier as typeof priority);
      setAddCustomerOpen(false);
      setCustCode("");
      setCustName("");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Failed to add customer.";
      notify({ tone: "error", title: "Create Customer Failed", description: msg });
    }
  };

  const handleDispatchCustomerShipment = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedOrder) return;
    try {
      const res = await createCustomerShipment.mutateAsync({
        order_number: selectedOrder.order_number,
        carrier: shipCarrier.trim() || "Dunder Local Courier",
        expected_arrival: shipArrival,
        shipment_code: shipCode.trim() || undefined,
        status: "IN_TRANSIT",
      });
      notify({
        tone: "success",
        title: "Customer Shipment Dispatched",
        description: `${res.shipment_code} for ${res.order_number} → ${res.customer_name} is now live.`,
      });
      setDispatchOpen(false);
      setShipCode("");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Failed to dispatch shipment.";
      notify({ tone: "error", title: "Dispatch Failed", description: msg });
    }
  };

  const orders = overview?.customer_orders ?? [];
  const warehouses = overview?.warehouses ?? [];
  const shipments = tracking?.shipments ?? [];

  const filteredOrders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return orders.filter((o) => {
      const effectiveStatus = (o.risk_status ?? o.status ?? "").toUpperCase();
      if (statusFilter === "AT_RISK" && effectiveStatus !== "AT_RISK" && effectiveStatus !== "DELAYED") {
        return false;
      }
      if (
        statusFilter === "PROTECTED" &&
        effectiveStatus !== "PROTECTED" &&
        effectiveStatus !== "SAFE" &&
        effectiveStatus !== "ON_TRACK" &&
        effectiveStatus !== "FULFILLED"
      ) {
        return false;
      }
      if (statusFilter === "OPEN" && effectiveStatus !== "OPEN" && effectiveStatus !== "PARTIAL") {
        return false;
      }
      if (!q) return true;
      return (
        o.order_number.toLowerCase().includes(q) ||
        o.customer_name.toLowerCase().includes(q) ||
        o.sku.toLowerCase().includes(q) ||
        (o.warehouse_code ?? "").toLowerCase().includes(q)
      );
    });
  }, [orders, searchQuery, statusFilter]);

  const protectedCount = orders.filter((o) => {
    const st = (o.risk_status ?? o.status ?? "").toUpperCase();
    return st === "PROTECTED" || st === "SAFE" || st === "ON_TRACK" || st === "FULFILLED";
  }).length;

  const atRiskCount = orders.filter((o) => {
    const st = (o.risk_status ?? o.status ?? "").toUpperCase();
    return st === "AT_RISK" || st === "DELAYED";
  }).length;

  const totalPenaltyExposure = orders.reduce((sum, o) => sum + Number(o.penalty_usd ?? 0), 0);

  const selectedOrder = useMemo(
    () => orders.find((o) => o.order_number === selectedOrderNumber) ?? null,
    [orders, selectedOrderNumber],
  );

  const linkedWarehouse = useMemo(() => {
    if (!selectedOrder) return null;
    return (
      warehouses.find(
        (w) =>
          w.warehouse_code === selectedOrder.warehouse_code &&
          (!w.sku || w.sku === selectedOrder.sku),
      ) ??
      warehouses.find((w) => w.warehouse_code === selectedOrder.warehouse_code) ??
      null
    );
  }, [selectedOrder, warehouses]);

  const linkedShipments = useMemo(() => {
    if (!selectedOrder) return [];
    return shipments.filter(
      (s) =>
        s.warehouse_code === selectedOrder.warehouse_code &&
        (!s.sku || s.sku === selectedOrder.sku),
    );
  }, [selectedOrder, shipments]);

  if (error) {
    return (
      <EndpointUnavailableState
        title="Orders Endpoint Unavailable"
        endpoint="GET /api/v1/overview"
        isUnavailable
        description="Unable to load customer orders from GET /api/v1/overview."
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-5"
    >
      <nav
        aria-label="Orders and Route Optimizer views"
        className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-2"
      >
        <button
          type="button"
          onClick={() => setActiveTab("orders")}
          className={cn(
            "rounded border px-3 py-1.5 text-xs font-medium transition-colors",
            activeTab === "orders"
              ? "border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--text-primary)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
          )}
        >
          Customer Orders
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("routes")}
          className={cn(
            "rounded border px-3 py-1.5 text-xs font-medium transition-colors",
            activeTab === "routes"
              ? "border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--text-primary)]"
              : "border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
          )}
        >
          Delivery Route Optimizer
        </button>
      </nav>

      {activeTab === "routes" ? (
        <DeliveryRouteOptimizerPanel
          orders={overview?.customer_orders}
          selectedPlan={selectedPlan}
        />
      ) : (
        <>
      {/* Top KPI Cards */}
      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
              Fulfillment Orders
            </CardTitle>
            <ClipboardList className="h-4 w-4 text-[var(--brand-tertiary)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {isLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--text-primary)]">
                {orders.length}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
              Protected / Fulfilled
            </CardTitle>
            <CheckCircle2 className="h-4 w-4 text-[var(--status-success)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {isLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--status-success)]">
                {protectedCount}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
              At Risk / Delayed
            </CardTitle>
            <AlertTriangle className="h-4 w-4 text-[var(--status-danger)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {isLoading ? (
              <Skeleton className="h-8 w-20" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--status-danger)]">
                {atRiskCount}
              </p>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="border-b-0 pb-1 flex-row items-center justify-between">
            <CardTitle className="text-xs font-medium text-[var(--text-secondary)]">
              Total SLA Penalty Scope
            </CardTitle>
            <ShieldAlert className="h-4 w-4 text-[var(--status-warning)]" aria-hidden="true" />
          </CardHeader>
          <CardContent className="pt-0">
            {isLoading ? (
              <Skeleton className="h-8 w-24" />
            ) : (
              <p className="font-headline text-2xl font-bold tabular-nums text-[var(--status-warning)]">
                {formatUsd(totalPenaltyExposure)}
              </p>
            )}
          </CardContent>
        </Card>
      </section>

      {/* Orders Table */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <CardTitle>Customer Orders Fulfillment Matrix</CardTitle>
            <CardDescription>
              All customer orders fulfilled by Dunder Mifflin warehouses. Click any order row to inspect its fulfilling warehouse stock and linked inbound shipments.
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-64">
              <Search
                className="pointer-events-none absolute left-2.5 top-2.5 h-3.5 w-3.5 text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <Input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search orders, customers, SKUs"
                aria-label="Search orders, customers, SKUs"
                className="h-8 pl-8 text-xs"
              />
            </div>
            {(
              [
                { id: "ALL", label: "All" },
                { id: "OPEN", label: "Open" },
                { id: "AT_RISK", label: "At Risk" },
                { id: "PROTECTED", label: "Protected" },
              ] as const
            ).map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={() => setStatusFilter(chip.id)}
                className={cn(
                  "rounded border px-2.5 py-1 text-xs font-medium transition-colors",
                  statusFilter === chip.id
                    ? "border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--text-primary)]"
                    : "border-[var(--border-subtle)] bg-[var(--bg-elevated)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
                )}
              >
                {chip.label}
              </button>
            ))}
            <Button type="button" size="sm" variant="outline" onClick={() => setAddCustomerOpen(true)}>
              <UserPlus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Customer
            </Button>
            <Button type="button" size="sm" onClick={() => setAddOpen(true)}>
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Add Order
            </Button>
          </div>
        </CardHeader>

        <CardContent className="overflow-x-auto">
          {isLoading ? (
            <Skeleton className="h-56 w-full" />
          ) : filteredOrders.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              No customer orders match the current filter.
            </p>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                <tr>
                  <th className="py-2 pr-3 font-medium">Order #</th>
                  <th className="py-2 pr-3 font-medium">Customer</th>
                  <th className="py-2 pr-3 font-medium">SKU</th>
                  <th className="py-2 pr-3 font-medium">Warehouse</th>
                  <th className="py-2 pr-3 font-medium">Ordered / Allocated</th>
                  <th className="py-2 pr-3 font-medium">Priority</th>
                  <th className="py-2 pr-3 font-medium">Deadline</th>
                  <th className="py-2 pr-3 font-medium">Status</th>
                  <th className="py-2 pr-3 text-right font-medium">SLA Penalty</th>
                  <th className="py-2 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filteredOrders.map((o) => {
                  const effectiveStatus = o.risk_status ?? o.status ?? "OPEN";
                  const isSelected = selectedOrderNumber === o.order_number;
                  return (
                    <tr
                      key={o.order_number}
                      onClick={() =>
                        setSelectedOrderNumber((prev) =>
                          prev === o.order_number ? null : o.order_number,
                        )
                      }
                      className={
                        isSelected
                          ? "cursor-pointer bg-[var(--brand-soft)] text-[var(--text-primary)]"
                          : "cursor-pointer hover:bg-[var(--bg-elevated)]"
                      }
                    >
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[var(--text-primary)]">
                        {o.order_number}
                      </td>
                      <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                        <div>{o.customer_name}</div>
                        <div className="text-[11px] font-normal text-[var(--text-muted)]">
                          {o.delivery_location ?? o.city ?? "—"}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[var(--text-secondary)]">{o.sku}</td>
                      <td className="py-2.5 pr-3 font-mono text-[var(--brand-tertiary)]">
                        {o.warehouse_code ?? "—"}
                      </td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--text-primary)]">
                        {formatQuantity(o.quantity, "boxes")} / {o.allocated_qty ?? 0}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusPill
                          label={o.priority}
                          tone={
                            o.priority === "CRITICAL"
                              ? "critical"
                              : o.priority === "HIGH"
                                ? "warning"
                                : "neutral"
                          }
                          showDot={false}
                        />
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--text-secondary)]">
                        {o.delivery_deadline}
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusPill label={effectiveStatus} tone={statusTone(effectiveStatus)} />
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-[var(--text-primary)]">
                        {formatUsd(o.penalty_usd ?? 0)}
                      </td>
                      <td className="py-2.5 text-right">
                        {effectiveStatus === "FULFILLED" ? (
                          <span className="font-mono text-[11px] text-[var(--status-success)]">
                            Fulfilled
                          </span>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={fulfillOrder.isPending}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleFulfillOrder(o.order_number);
                            }}
                          >
                            Fulfill
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>

      {/* Selected Order Detail Card (Warehouse + Linked Inbound Shipments) */}
      {selectedOrder && (
        <Card>
          <CardHeader className="flex-row items-center justify-between gap-2">
            <div>
              <CardTitle>
                Fulfillment Context · {selectedOrder.order_number} ({selectedOrder.customer_name})
              </CardTitle>
              <CardDescription>
                Warehouse inventory position and inbound supplier shipments for {selectedOrder.sku} at{" "}
                {selectedOrder.warehouse_code}.
              </CardDescription>
            </div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setShipArrival(selectedOrder.delivery_deadline || "2026-12-24");
                  setDispatchOpen(true);
                }}
              >
                <Truck className="h-3.5 w-3.5" aria-hidden="true" />
                Dispatch Shipment
              </Button>
              <button
                type="button"
                onClick={() => setSelectedOrderNumber(null)}
                className="rounded border border-[var(--border-subtle)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-elevated)] hover:text-[var(--text-primary)]"
              >
                Close
              </button>
            </div>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 lg:grid-cols-2 text-xs">
            <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">
                  Fulfilling Warehouse: {selectedOrder.warehouse_code}
                </span>
                <Link to="/inventory" className="text-[var(--brand-tertiary)] hover:underline">
                  View Inventory
                </Link>
              </div>
              {linkedWarehouse ? (
                <div className="grid grid-cols-3 gap-2 pt-1 font-mono">
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)]">Physical</span>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {linkedWarehouse.physical}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)]">Reserved</span>
                    <p className="text-sm font-semibold text-[var(--text-primary)]">
                      {linkedWarehouse.reserved}
                    </p>
                  </div>
                  <div>
                    <span className="text-[10px] text-[var(--text-muted)]">ATP</span>
                    <p className="text-sm font-semibold text-[var(--status-success)]">
                      {linkedWarehouse.available_to_promise}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-[var(--text-muted)]">Warehouse position unavailable.</p>
              )}
            </div>

            <div className="rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[var(--text-primary)]">
                  Linked Inbound Supplier Shipments
                </span>
                <Link to="/shipments" className="text-[var(--brand-tertiary)] hover:underline">
                  Track All
                </Link>
              </div>
              {linkedShipments.length === 0 ? (
                <p className="text-[var(--text-muted)]">
                  No active inbound shipments for {selectedOrder.sku} → {selectedOrder.warehouse_code}.
                </p>
              ) : (
                <ul className="space-y-1.5 font-mono text-[11px]">
                  {linkedShipments.map((s) => (
                    <li key={s.shipment_code} className="flex items-center justify-between">
                      <span>
                        {s.shipment_code} ({s.po_number}) · {s.supplier_name}
                      </span>
                      <StatusPill
                        label={`${s.health}${s.delay_days > 0 ? ` (+${s.delay_days}d)` : ""}`}
                        tone={
                          s.health === "DELAYED"
                            ? "critical"
                            : s.health === "ARRIVED" || s.health === "ON_TRACK"
                              ? "success"
                              : "warning"
                        }
                      />
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </CardContent>
        </Card>
      )}
        </>
      )}

      <Dialog open={addCustomerOpen} onOpenChange={setAddCustomerOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Customer</DialogTitle>
            <DialogDescription>
              Register a customer account for fulfillment orders and outbound shipment tracking.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleAddCustomer(e)} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Customer Code</span>
                <Input
                  required
                  placeholder="CUST-05"
                  value={custCode}
                  onChange={(e) => setCustCode(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Priority Tier</span>
                <select
                  value={custTier}
                  onChange={(e) => setCustTier(e.target.value as typeof custTier)}
                  className="h-9 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-[var(--text-primary)]">Customer Name</span>
              <Input
                required
                placeholder="Lackawanna County Annex"
                value={custName}
                onChange={(e) => setCustName(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-[var(--text-primary)]">Delivery Location</span>
              <Input
                required
                placeholder="Scranton, PA"
                value={custLocation}
                onChange={(e) => setCustLocation(e.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAddCustomerOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createCustomer.isPending}>
                {createCustomer.isPending ? "Saving..." : "Create Customer"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={dispatchOpen} onOpenChange={setDispatchOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Dispatch Shipment to {selectedOrder?.customer_name ?? "Customer"}
            </DialogTitle>
            <DialogDescription>
              Create a live outbound shipment for order {selectedOrder?.order_number} from{" "}
              {selectedOrder?.warehouse_code}.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleDispatchCustomerShipment(e)} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Carrier</span>
                <Input
                  required
                  placeholder="Dunder Local Courier"
                  value={shipCarrier}
                  onChange={(e) => setShipCarrier(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Expected Arrival</span>
                <Input
                  required
                  type="date"
                  value={shipArrival}
                  onChange={(e) => setShipArrival(e.target.value)}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-[var(--text-primary)]">Shipment Code (optional)</span>
              <Input
                placeholder="Auto-generated (CSHP-...)"
                value={shipCode}
                onChange={(e) => setShipCode(e.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setDispatchOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createCustomerShipment.isPending}>
                {createCustomerShipment.isPending ? "Dispatching..." : "Dispatch Shipment"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Customer Fulfillment Order</DialogTitle>
            <DialogDescription>
              Create a new customer order linked to a warehouse and catalog SKU.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleAddOrder(e)} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Order Number</span>
                <Input
                  required
                  placeholder="ORD-8901"
                  value={orderNum}
                  onChange={(e) => setOrderNum(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Priority</span>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as typeof priority)}
                  className="h-9 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="CRITICAL">CRITICAL</option>
                  <option value="HIGH">HIGH</option>
                  <option value="MEDIUM">MEDIUM</option>
                  <option value="LOW">LOW</option>
                </select>
              </label>
            </div>
            {customers && customers.length > 0 && (
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Quick-Pick Registered Customer</span>
                <select
                  value=""
                  onChange={(e) => {
                    const found = customers.find((c) => c.name === e.target.value);
                    if (found) {
                      setCustomerName(found.name);
                      setOrderLocation(found.location);
                      if (found.priority_tier === "CRITICAL" || found.priority_tier === "HIGH" || found.priority_tier === "MEDIUM" || found.priority_tier === "LOW") {
                        setPriority(found.priority_tier);
                      }
                    }
                  }}
                  className="h-9 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="">Select existing customer or enter below...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.code} · {c.name} ({c.location})
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Customer Name</span>
                <Input
                  required
                  placeholder="Scranton Business Park"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Delivery Location</span>
                <Input
                  required
                  placeholder="Scranton, PA"
                  value={orderLocation}
                  onChange={(e) => setOrderLocation(e.target.value)}
                />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Warehouse</span>
                <select
                  value={warehouseCode}
                  onChange={(e) => setWarehouseCode(e.target.value)}
                  className="h-9 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  <option value="WH-SCR">WH-SCR · Scranton Hub</option>
                  <option value="WH-STM">WH-STM · Stamford Annex</option>
                  <option value="WH-NSH">WH-NSH · Nashua Depot</option>
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Product SKU</span>
                <select
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  className="h-9 rounded-[6px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  {(products && products.length > 0
                    ? products
                    : [
                        { sku: "SKU-A4-WHT", name: "8.5x11 Copy Paper" },
                        { sku: "SKU-LTR-GLS", name: "Glossy Brochure Stock" },
                        { sku: "SKU-LGL-CRM", name: "Legal Cream Bond" },
                      ]
                  ).map((p) => (
                    <option key={p.sku} value={p.sku}>
                      {p.sku} · {p.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Quantity</span>
                <Input
                  required
                  type="number"
                  min="1"
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Deadline</span>
                <Input
                  required
                  value={deadline}
                  onChange={(e) => setDeadline(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">SLA Penalty ($)</span>
                <Input
                  required
                  type="number"
                  min="0"
                  value={penalty}
                  onChange={(e) => setPenalty(e.target.value)}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAddOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createOrder.isPending}>
                {createOrder.isPending ? "Creating..." : "Create Order"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
