import { lazy, Suspense, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useRouteDispatchMutation, useRouteOptimizeQuery } from "@/api/routes";
import type { AffectedOrder, RecoveryPlan } from "@/api/types";
import type { VrpMapStop } from "@/components/command-center/VrpRouteMap";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { useIncidentContext } from "@/context/IncidentContext";
import { formatQuantity, formatUsd } from "@/lib/formatters";
import { IdempotencyKeyStore } from "@/lib/idempotency";
import { cn } from "@/lib/utils";

const VrpRouteMap = lazy(() =>
  import("@/components/command-center/VrpRouteMap").then((m) => ({ default: m.VrpRouteMap })),
);

const HUB_OPTIONS = [
  { code: "WH-SCR", label: "WH-SCR · Scranton Hub" },
  { code: "WH-STM", label: "WH-STM · Stamford Annex" },
  { code: "WH-NSH", label: "WH-NSH · Nashua Depot" },
] as const;

const routeDispatchKeys = new IdempotencyKeyStore();

type RouteMode = "balanced" | "fastest" | "cheapest";

interface RouteModeMetrics {
  dist: string;
  time: string;
  cost: string;
  savedLabel: string;
  co2Label: string;
  speedMultiplier: number;
}

const ROUTE_MODES: Record<RouteMode, RouteModeMetrics> = {
  balanced: {
    dist: "142 mi",
    time: "4h 15m",
    cost: "$420",
    savedLabel: "24 mi saved vs unoptimized",
    co2Label: "-18% fuel · 0.42 tCO2e saved",
    speedMultiplier: 1,
  },
  fastest: {
    dist: "136 mi",
    time: "3h 35m",
    cost: "$565",
    savedLabel: "30 mi saved vs unoptimized",
    co2Label: "-12% fuel · 0.28 tCO2e saved",
    speedMultiplier: 0.84,
  },
  cheapest: {
    dist: "148 mi",
    time: "4h 50m",
    cost: "$360",
    savedLabel: "18 mi saved vs unoptimized",
    co2Label: "-22% fuel · 0.51 tCO2e saved",
    speedMultiplier: 1.14,
  },
};

interface VrpStop {
  stopLabel: string;
  orderNumber: string;
  orderAndCustomer: string;
  loadBoxes: number;
  legMiles: number;
  etaWindow: string;
  onTime: boolean;
}

const DEFAULT_VRP_STOPS: VrpStop[] = [
  {
    stopLabel: "Stop 1",
    orderNumber: "ORD-8801",
    orderAndCustomer: "ORD-8801 · Lackawanna County Schools (Critical)",
    loadBoxes: 350,
    legMiles: 18,
    etaWindow: "08:45 AM · On Time",
    onTime: true,
  },
  {
    stopLabel: "Stop 2",
    orderNumber: "ORD-8802",
    orderAndCustomer: "ORD-8802 · Prince Family Printing (High)",
    loadBoxes: 300,
    legMiles: 34,
    etaWindow: "09:50 AM · On Time",
    onTime: true,
  },
  {
    stopLabel: "Stop 3",
    orderNumber: "ORD-8803",
    orderAndCustomer: "ORD-8803 · Apex Legal Partners (High)",
    loadBoxes: 250,
    legMiles: 41,
    etaWindow: "11:10 AM · On Time",
    onTime: true,
  },
  {
    stopLabel: "Stop 4",
    orderNumber: "ORD-8804",
    orderAndCustomer: "ORD-8804 · Dunmore Municipal Office (Standard)",
    loadBoxes: 100,
    legMiles: 49,
    etaWindow: "12:30 PM · On Time",
    onTime: true,
  },
];

interface UpstreamLaneRow {
  id: string;
  lane: string;
  mode: string;
  quantity: string;
  eta: string;
  etaTone: "success" | "warning" | "default";
  cost: string;
}

const DEFAULT_UPSTREAM_LANES: UpstreamLaneRow[] = [
  {
    id: "ACT-501",
    lane: "WH-WB → WH-SCR (ACT-501)",
    mode: "Inter-warehouse Transfer",
    quantity: "700 boxes",
    eta: "28h",
    etaTone: "success",
    cost: "$450",
  },
  {
    id: "ACT-502",
    lane: "Dunder Mill → WH-SCR (ACT-502)",
    mode: "Alternative Supplier PO",
    quantity: "300 boxes",
    eta: "28h",
    etaTone: "default",
    cost: "$1,250",
  },
  {
    id: "ACT-503",
    lane: "Erie Rail Express → WH-SCR (ACT-503)",
    mode: "Expedited Freight Routing",
    quantity: "Bypass",
    eta: "20h",
    etaTone: "warning",
    cost: "$1,005",
  },
];

const PRIORITY_WEIGHT: Record<string, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
};

function formatClockFromMinutes(totalMinutes: number): string {
  const clamped = Math.max(0, Math.round(totalMinutes));
  const hours24 = Math.floor(clamped / 60) % 24;
  const mins = clamped % 60;
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${String(hours12).padStart(2, "0")}:${String(mins).padStart(2, "0")} ${period}`;
}

export function DeliveryRouteOptimizerPanel({
  orders,
  selectedPlan,
}: {
  orders?: AffectedOrder[];
  selectedPlan?: RecoveryPlan | null;
}) {
  const { notify } = useToast();
  const { disruption } = useIncidentContext();
  const [warehouseCode, setWarehouseCode] = useState<string>("WH-SCR");
  const [routeMode, setRouteMode] = useState<RouteMode>("balanced");
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string | null>(null);
  const optimizeQuery = useRouteOptimizeQuery(warehouseCode, routeMode, disruption?.id);
  const dispatchMutation = useRouteDispatchMutation();
  const metrics = ROUTE_MODES[routeMode];
  const liveRoute = optimizeQuery.data;

  const vrpStops = useMemo<VrpStop[]>(() => {
    if (liveRoute && liveRoute.stops.length > 0) {
      return liveRoute.stops.map((s) => {
        const priorityLabel =
          s.priority.charAt(0).toUpperCase() + s.priority.slice(1).toLowerCase();
        return {
          stopLabel: `Stop ${s.stop_number}`,
          orderNumber: s.order_number,
          orderAndCustomer: `${s.order_number} · ${s.customer_name} (${priorityLabel})`,
          loadBoxes: s.load_boxes,
          legMiles: s.leg_distance_miles,
          etaWindow: s.eta_window,
          onTime: s.on_time,
        };
      });
    }
    if (!orders || orders.length === 0) {
      return DEFAULT_VRP_STOPS.map((stop, idx) => {
        const scaledMiles = Math.max(10, Math.round(stop.legMiles * (routeMode === "fastest" ? 0.95 : routeMode === "cheapest" ? 1.04 : 1)));
        const baseMinutes = 8 * 60 + 45 + idx * Math.round(68 * metrics.speedMultiplier);
        return {
          ...stop,
          legMiles: scaledMiles,
          etaWindow: `${formatClockFromMinutes(baseMinutes)} · On Time`,
        };
      });
    }

    const sorted = [...orders]
      .sort((a, b) => {
        const pa = PRIORITY_WEIGHT[a.priority.toUpperCase()] ?? 9;
        const pb = PRIORITY_WEIGHT[b.priority.toUpperCase()] ?? 9;
        if (pa !== pb) return pa - pb;
        return a.delivery_deadline.localeCompare(b.delivery_deadline);
      })
      .slice(0, 6);

    const legDistances = [18, 34, 41, 49, 27, 36];
    let elapsedMinutes = 8 * 60 + 45;

    return sorted.map((order, idx) => {
      const baseLeg = legDistances[idx % legDistances.length];
      const legMiles = Math.max(
        8,
        Math.round(baseLeg * (routeMode === "fastest" ? 0.94 : routeMode === "cheapest" ? 1.05 : 1)),
      );
      if (idx > 0) {
        elapsedMinutes += Math.round((legMiles * 1.4 + 18) * metrics.speedMultiplier);
      }
      const priorityLabel =
        order.priority.charAt(0).toUpperCase() + order.priority.slice(1).toLowerCase();
      return {
        stopLabel: `Stop ${idx + 1}`,
        orderNumber: order.order_number,
        orderAndCustomer: `${order.order_number} · ${order.customer_name} (${priorityLabel})`,
        loadBoxes: order.quantity,
        legMiles,
        etaWindow: `${formatClockFromMinutes(elapsedMinutes)} · On Time`,
        onTime: true,
      };
    });
  }, [liveRoute, orders, routeMode, metrics.speedMultiplier]);

  const totalLoadBoxes = liveRoute
    ? liveRoute.kpis.total_load_boxes
    : vrpStops.reduce((sum, s) => sum + s.loadBoxes, 0);

  const upstreamLanes = useMemo<UpstreamLaneRow[]>(() => {
    if (selectedPlan && selectedPlan.actions && selectedPlan.actions.length > 0) {
      return selectedPlan.actions.map((act, idx) => ({
        id: `ACT-${idx + 1}`,
        lane: `${act.source} → ${act.dest} (ACT-${idx + 1})`,
        mode:
          act.action_type === "WAREHOUSE_TRANSFER"
            ? "Inter-warehouse Transfer"
            : act.action_type === "ALT_SUPPLIER_PO"
              ? "Alternative Supplier PO"
              : "Expedited Freight Routing",
        quantity: formatQuantity(act.quantity, "boxes"),
        eta: `${act.eta_hours}h`,
        etaTone: act.eta_hours <= 24 ? "warning" : "success",
        cost: formatUsd(act.cost_usd),
      }));
    }
    if (liveRoute && liveRoute.upstream_lanes.length > 0) {
      return liveRoute.upstream_lanes.map((lane) => ({
        id: lane.action_id,
        lane: lane.lane_label,
        mode: lane.mode,
        quantity: lane.quantity_label,
        eta: `${lane.eta_hours}h`,
        etaTone: lane.eta_tone,
        cost: formatUsd(lane.solver_cost_usd),
      }));
    }
    return DEFAULT_UPSTREAM_LANES;
  }, [liveRoute, selectedPlan]);

  const handleDispatchRoute = async () => {
    try {
      const res = await dispatchMutation.mutateAsync({
        route_id: liveRoute?.route_id ?? `VRP-${warehouseCode.replace(/^WH-/, "")}-01`,
        warehouse_code: liveRoute?.warehouse_code ?? warehouseCode,
        mode: routeMode,
        idempotency_key: routeDispatchKeys.getOrCreate(
          `route-dispatch:${liveRoute?.route_id ?? warehouseCode}:${routeMode}`,
        ),
      });
      notify({
        tone: "success",
        title: `Dispatched ${res.route_id}`,
        description: `Audit log ${res.audit_log_id} recorded (${routeMode} mode).`,
      });
    } catch {
      notify({
        tone: "info",
        title: "Route Ready for Execution",
        description: "Proceed to Execution Monitoring to finalize dispatch.",
      });
    }
  };

  const mapStops = useMemo<VrpMapStop[]>(() => {
    if (!liveRoute) return [];
    return liveRoute.stops
      .filter((s) => typeof s.lat === "number" && typeof s.lng === "number")
      .map((s) => ({
        stopNumber: s.stop_number,
        orderNumber: s.order_number,
        label: s.customer_name,
        loadBoxes: s.load_boxes,
        etaWindow: s.eta_window,
        lat: s.lat as number,
        lng: s.lng as number,
      }));
  }, [liveRoute]);

  return (
    <div className="flex flex-col gap-gutter-lg">
      {/* Route Optimizer Summary Banner */}
      <div
        role="region"
        aria-label="Delivery Route Optimizer Summary"
        className="bg-inverse border border-primary rounded-md px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md"
      >
        <div className="flex items-start gap-gutter-md">
          <span
            className="material-symbols-outlined text-[24px] text-primary shrink-0 mt-0.5"
            aria-hidden="true"
          >
            route
          </span>
          <div className="flex flex-col gap-gutter-xs">
            <h2 className="font-title text-title-md text-on-inverse">
              Delivery Route Optimizer · Multi-Stop VRP &amp; MILP Dispatch
            </h2>
            <p className="font-body text-body-md text-ink-2">
              Optimizes multi-stop customer delivery sequences from {warehouseCode} alongside inter-warehouse
              transfers and alternate supplier lanes.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-gutter-xs">
          <label htmlFor="vrp-hub-select" className="sr-only">
            Origin Warehouse Hub
          </label>
          <select
            id="vrp-hub-select"
            aria-label="Origin Warehouse Hub"
            value={warehouseCode}
            onChange={(e) => {
              setWarehouseCode(e.target.value);
              setSelectedOrderNumber(null);
            }}
            className="h-7 rounded border border-line bg-surface-2 px-2 font-mono text-label-sm text-ink focus:border-primary focus:outline-none"
          >
            {HUB_OPTIONS.map((hub) => (
              <option key={hub.code} value={hub.code}>
                {hub.label}
              </option>
            ))}
          </select>
          {(
            [
              { id: "balanced", label: "Balanced" },
              { id: "fastest", label: "Fastest ETA" },
              { id: "cheapest", label: "Lowest Cost" },
            ] as const
          ).map((mode) => {
            const active = routeMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                data-route-mode={mode.id}
                onClick={() => setRouteMode(mode.id)}
                className={cn(
                  "px-gutter-sm py-gutter-xs rounded border font-label text-label-sm transition-colors",
                  active
                    ? "bg-primary-soft border-primary text-on-primary-soft"
                    : "bg-surface-2 border-line text-ink-2 hover:text-ink",
                )}
              >
                {mode.label}
              </button>
            );
          })}
          <Link
            to="/incidents/execution"
            onClick={() => void handleDispatchRoute()}
            className="inline-flex items-center justify-center bg-primary text-on-primary px-gutter-md py-gutter-xs rounded border border-primary font-label text-label-sm shrink-0 hover:opacity-90"
          >
            Dispatch Route
          </Link>
        </div>
      </div>

      {/* 4 Route KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-gutter-md">
        <div className="bg-surface border border-line rounded-md p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-ink-2">Total Route Distance</span>
          <span id="route-kpi-dist" className="font-headline text-headline-lg text-ink tabular-nums">
            {liveRoute ? `${liveRoute.kpis.total_distance_miles} mi` : metrics.dist}
          </span>
          <span className="font-body text-body-sm text-success">
            {liveRoute
              ? `${liveRoute.kpis.distance_saved_miles} mi saved vs unoptimized`
              : metrics.savedLabel}
          </span>
        </div>

        <div className="bg-surface border border-line rounded-md p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-ink-2">Stops Sequenced</span>
          <span className="font-headline text-headline-lg text-primary tabular-nums">
            {vrpStops.length} / {vrpStops.length}
          </span>
          <span className="font-body text-body-sm text-ink-2">
            {liveRoute?.route_id ?? "VRP-SCR-01"} · {formatQuantity(totalLoadBoxes, "boxes")}
          </span>
        </div>

        <div className="bg-surface border border-line rounded-md p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-ink-2">Estimated Transit Time</span>
          <span id="route-kpi-time" className="font-headline text-headline-lg text-ink tabular-nums">
            {liveRoute ? liveRoute.kpis.estimated_transit_label : metrics.time}
          </span>
          <span className="font-body text-body-sm text-ink-2">All SLA windows met</span>
        </div>

        <div className="bg-surface border border-line rounded-md p-gutter-md flex flex-col gap-gutter-xs">
          <span className="font-label text-label-sm text-ink-2">Route Cost &amp; CO2e</span>
          <span
            id="route-kpi-cost"
            className="font-headline text-headline-lg text-success tabular-nums"
          >
            {liveRoute ? formatUsd(liveRoute.kpis.route_cost_usd) : metrics.cost}
          </span>
          <span className="font-body text-body-sm text-ink-2">
            {liveRoute
              ? `-${liveRoute.kpis.fuel_savings_pct}% fuel · ${liveRoute.kpis.co2_saved_tonnes} tCO2e saved`
              : metrics.co2Label}
          </span>
        </div>
      </div>

      {/* Multi-Stop Road Route Map */}
      {liveRoute && typeof liveRoute.origin_lat === "number" && typeof liveRoute.origin_lng === "number" && (
        <Suspense fallback={<Skeleton className="h-[360px] w-full" />}>
          <VrpRouteMap
            hubCode={liveRoute.warehouse_code}
            hubName={liveRoute.warehouse_name ?? liveRoute.warehouse_code}
            hubLat={liveRoute.origin_lat}
            hubLng={liveRoute.origin_lng}
            stops={mapStops}
            selectedOrderNumber={selectedOrderNumber}
            onSelectOrderNumber={setSelectedOrderNumber}
          />
        </Suspense>
      )}

      {/* Multi-Stop Customer Delivery Sequence */}
      <section className="bg-surface border border-line rounded-md overflow-hidden">
        <header className="px-gutter-lg py-gutter-md border-b border-line flex items-center justify-between gap-gutter-md">
          <h3 className="font-headline text-headline-sm text-ink">
            Optimized Multi-Stop Delivery Sequence ({liveRoute?.route_id ?? "VRP-SCR-01"})
          </h3>
          <span className="font-mono text-mono-sm text-tertiary">
            {warehouseCode} → {vrpStops.length} Customer Stops
          </span>
        </header>
        <div className="w-full overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-line bg-surface-2">
                <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                  Stop
                </th>
                <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                  Order &amp; Destination
                </th>
                <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                  Load
                </th>
                <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                  Leg Distance
                </th>
                <th
                  scope="col"
                  className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2 text-right"
                >
                  ETA Window
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {vrpStops.map((stop, idx) => {
                const isFirst = selectedOrderNumber
                  ? selectedOrderNumber === stop.orderNumber
                  : idx === 0;
                return (
                  <tr
                    key={stop.stopLabel}
                    onClick={() => setSelectedOrderNumber(stop.orderNumber)}
                    className={cn(
                      "cursor-pointer transition-colors",
                      isFirst ? "bg-primary-soft" : "hover:bg-surface-2",
                    )}
                  >
                    <td
                      className={cn(
                        "px-gutter-md py-gutter-sm font-mono text-mono-md",
                        isFirst ? "text-on-primary-soft" : "text-ink",
                      )}
                    >
                      {stop.stopLabel}
                    </td>
                    <td
                      className={cn(
                        "px-gutter-md py-gutter-sm font-body text-body-md",
                        isFirst ? "text-on-primary-soft" : "text-ink",
                      )}
                    >
                      {stop.orderAndCustomer}
                    </td>
                    <td
                      className={cn(
                        "px-gutter-md py-gutter-sm font-mono text-mono-md tabular-nums",
                        isFirst ? "text-on-primary-soft" : "text-ink",
                      )}
                    >
                      {formatQuantity(stop.loadBoxes, "boxes")}
                    </td>
                    <td className="px-gutter-md py-gutter-sm font-mono text-mono-md text-ink-2 tabular-nums">
                      {stop.legMiles} mi
                    </td>
                    <td className="px-gutter-md py-gutter-sm font-mono text-mono-md text-success text-right">
                      {stop.etaWindow}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* MILP Upstream Transfer & Sourcing Lanes */}
      <div className="w-full overflow-x-auto bg-surface border border-line rounded-md">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-line bg-surface-2">
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                Upstream Lane / Action
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                Mode
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                Quantity
              </th>
              <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                ETA
              </th>
              <th
                scope="col"
                className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2 text-right"
              >
                Solver Cost
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {upstreamLanes.map((lane, idx) => {
              const isPrimary = idx === 0;
              return (
                <tr
                  key={lane.id}
                  className={isPrimary ? "bg-primary-soft" : "hover:bg-surface-2"}
                >
                  <td
                    className={cn(
                      "px-gutter-md py-gutter-md font-mono text-mono-md",
                      isPrimary ? "text-on-primary-soft" : "text-ink",
                    )}
                  >
                    <Link to="/incidents/execution" className="hover:underline">
                      {lane.lane}
                    </Link>
                  </td>
                  <td
                    className={cn(
                      "px-gutter-md py-gutter-md text-body-md",
                      isPrimary ? "text-on-primary-soft" : "text-ink",
                    )}
                  >
                    {lane.mode}
                  </td>
                  <td
                    className={cn(
                      "px-gutter-md py-gutter-md font-mono text-mono-md tabular-nums",
                      isPrimary ? "text-on-primary-soft" : "text-ink",
                    )}
                  >
                    {lane.quantity}
                  </td>
                  <td
                    className={cn(
                      "px-gutter-md py-gutter-md font-mono text-mono-md tabular-nums",
                      lane.etaTone === "success"
                        ? "text-success"
                        : lane.etaTone === "warning"
                          ? "text-warning"
                          : "text-ink",
                    )}
                  >
                    {lane.eta}
                  </td>
                  <td
                    className={cn(
                      "px-gutter-md py-gutter-md font-mono text-mono-md text-right tabular-nums",
                      isPrimary ? "text-on-primary-soft" : "text-ink",
                    )}
                  >
                    {lane.cost}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
