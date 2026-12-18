import { motion } from "framer-motion";
import { lazy, Suspense, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  useCreateCustomerShipmentMutation,
  useCreatePurchaseOrderMutation,
  useProductsQuery,
} from "@/api/catalog";
import { NormalizedApiError } from "@/api/client";
import { useOverviewQuery } from "@/api/overview";
import { useTrackingShipmentsQuery } from "@/api/planning";
import { useSimulateMqttMutation } from "@/api/telemetry";
import { MqttTelemetryTicker } from "@/components/command-center/MqttTelemetryTicker";
import { ShipmentTimelineDrawer } from "@/components/command-center/ShipmentTimelineDrawer";
import { Button } from "@/components/ui/button";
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
import { formatTimestamp } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const SupplyNetworkMap = lazy(() =>
  import("@/components/command-center/SupplyNetworkMap").then((m) => ({
    default: m.SupplyNetworkMap,
  })),
);

type PrimaryFilter = "ALL" | "DELAYED" | "IN_TRANSIT" | "DELIVERED";
type SecondaryFilter = "ALL_CARRIERS" | "DELAYED_ONLY" | "REVISED_ETA";

interface ShipmentRowView {
  shipment_code: string;
  direction?: "INBOUND" | "OUTBOUND";
  po_number: string;
  displayStatus: string;
  statusTone: "danger" | "tertiary" | "success" | "warning" | "neutral";
  routeLabel: string;
  carrier: string;
  etaLabel: string;
  delayDays: number;
  hasRevisedEta: boolean;
  isLive: boolean;
}

const STITCH_FALLBACK_SHIPMENTS: ShipmentRowView[] = [
  {
    shipment_code: "SHP-1042",
    po_number: "PO-2026-104",
    displayStatus: "Delayed",
    statusTone: "danger",
    routeLabel: "Erie Rail Yard to WH-SCR",
    carrier: "Penn Central Freight",
    etaLabel: "Dec 25, 2026",
    delayDays: 5,
    hasRevisedEta: true,
    isLive: false,
  },
  {
    shipment_code: "SHP-1043",
    po_number: "PO-2026-105",
    displayStatus: "In Transit",
    statusTone: "tertiary",
    routeLabel: "Allentown DC to WH-SCR",
    carrier: "Valley Express",
    etaLabel: "Dec 21, 2026",
    delayDays: 0,
    hasRevisedEta: false,
    isLive: false,
  },
  {
    shipment_code: "SHP-1044",
    po_number: "PO-2026-101",
    displayStatus: "Delivered",
    statusTone: "success",
    routeLabel: "Philadelphia Hub to WH-SCR",
    carrier: "Keystone Freight",
    etaLabel: "Dec 16, 2026",
    delayDays: 0,
    hasRevisedEta: false,
    isLive: false,
  },
  {
    shipment_code: "SHP-1045",
    po_number: "PO-2026-108",
    displayStatus: "Dispatched",
    statusTone: "neutral",
    routeLabel: "Pittsburgh Mill to WH-SCR",
    carrier: "Monongahela Transport",
    etaLabel: "Dec 23, 2026",
    delayDays: 0,
    hasRevisedEta: false,
    isLive: false,
  },
  {
    shipment_code: "SHP-1046",
    po_number: "PO-2026-110",
    displayStatus: "In Transit",
    statusTone: "tertiary",
    routeLabel: "Buffalo Terminal to WH-SCR",
    carrier: "Lake States Rail",
    etaLabel: "Dec 22, 2026",
    delayDays: 0,
    hasRevisedEta: false,
    isLive: false,
  },
  {
    shipment_code: "SHP-1047",
    po_number: "PO-2026-112",
    displayStatus: "Customs Hold",
    statusTone: "warning",
    routeLabel: "Montreal Port to WH-SCR",
    carrier: "Northern Haul",
    etaLabel: "Dec 28, 2026",
    delayDays: 2,
    hasRevisedEta: true,
    isLive: false,
  },
  {
    shipment_code: "SHP-1048",
    po_number: "PO-2026-115",
    displayStatus: "In Transit",
    statusTone: "tertiary",
    routeLabel: "Newark Depot to WH-SCR",
    carrier: "Liberty Express",
    etaLabel: "Dec 20, 2026",
    delayDays: 0,
    hasRevisedEta: false,
    isLive: false,
  },
  {
    shipment_code: "SHP-1049",
    po_number: "PO-2026-118",
    displayStatus: "Dispatched",
    statusTone: "neutral",
    routeLabel: "Harrisburg Hub to WH-SCR",
    carrier: "Susquehanna Transit",
    etaLabel: "Dec 21, 2026",
    delayDays: 0,
    hasRevisedEta: false,
    isLive: false,
  },
  {
    shipment_code: "SHP-1050",
    po_number: "PO-2026-120",
    displayStatus: "Processing",
    statusTone: "neutral",
    routeLabel: "Baltimore Port to WH-SCR",
    carrier: "Mid-Atlantic Freight",
    etaLabel: "Dec 24, 2026",
    delayDays: 0,
    hasRevisedEta: false,
    isLive: false,
  },
  {
    shipment_code: "SHP-1051",
    po_number: "PO-2026-122",
    displayStatus: "In Transit",
    statusTone: "tertiary",
    routeLabel: "Syracuse Depot to WH-SCR",
    carrier: "Empire Logistics",
    etaLabel: "Dec 20, 2026",
    delayDays: 0,
    hasRevisedEta: false,
    isLive: false,
  },
];

function mapShipmentToView(status: string, health: string, delayDays: number): {
  label: string;
  tone: ShipmentRowView["statusTone"];
} {
  if (status === "ARRIVED" || health === "ARRIVED") {
    return { label: "Delivered", tone: "success" };
  }
  if (status === "DELAYED" || health === "DELAYED" || delayDays > 0) {
    return { label: "Delayed", tone: "danger" };
  }
  if (status === "DISPATCHED") {
    return { label: "Dispatched", tone: "neutral" };
  }
  if (status === "IN_TRANSIT") {
    return { label: "In Transit", tone: "tertiary" };
  }
  if (health === "AT_RISK") {
    return { label: "At Risk", tone: "warning" };
  }
  return { label: "In Transit", tone: "tertiary" };
}

function badgeClassForTone(tone: ShipmentRowView["statusTone"]): string {
  switch (tone) {
    case "danger":
      return "bg-surface border-danger text-danger";
    case "tertiary":
      return "bg-surface-2 border-tertiary text-tertiary";
    case "success":
      return "bg-surface-2 border-success text-success";
    case "warning":
      return "bg-surface-2 border-warning text-warning";
    case "neutral":
    default:
      return "bg-surface-2 border-line text-ink-2";
  }
}

export function ShipmentsPage() {
  const { notify } = useToast();
  const { data: overview } = useOverviewQuery();
  const {
    data: tracking,
    isLoading: trackingLoading,
    refetch: refetchTracking,
  } = useTrackingShipmentsQuery();
  const simulateMqttMutation = useSimulateMqttMutation();
  const { data: catalogProducts } = useProductsQuery();
  const createPoMutation = useCreatePurchaseOrderMutation();
  const createCustomerShipmentMutation = useCreateCustomerShipmentMutation();

  const [inOpen, setInOpen] = useState(false);
  const [inSupplier, setInSupplier] = useState("SUP-01");
  const [inPoNum, setInPoNum] = useState("");
  const [inSku, setInSku] = useState("SKU-A4-WHT");
  const [inQty, setInQty] = useState("400");
  const [inWarehouse, setInWarehouse] = useState("WH-SCR");
  const [inDelivery, setInDelivery] = useState("2026-12-24");
  const [inCarrier, setInCarrier] = useState("Dunder Freight");

  const [outOpen, setOutOpen] = useState(false);
  const [outOrderNum, setOutOrderNum] = useState("");
  const [outCarrier, setOutCarrier] = useState("Dunder Local Courier");
  const [outArrival, setOutArrival] = useState("2026-12-24");
  const [outCode, setOutCode] = useState("");

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedShipmentCode, setSelectedShipmentCode] = useState<string | null>(null);
  const [highlightedCode, setHighlightedCode] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [primaryFilter, setPrimaryFilter] = useState<PrimaryFilter>("ALL");
  const [secondaryFilter, setSecondaryFilter] = useState<SecondaryFilter>("ALL_CARRIERS");
  const [showFiltersPanel, setShowFiltersPanel] = useState(true);

  const shipmentRows = useMemo<ShipmentRowView[]>(() => {
    const live = tracking?.shipments ?? [];
    if (live.length === 0) {
      return STITCH_FALLBACK_SHIPMENTS;
    }
    return live.map((s) => {
      const mapped = mapShipmentToView(s.status, s.health, s.delay_days);
      return {
        shipment_code: s.shipment_code,
        direction: s.direction ?? "INBOUND",
        po_number: s.po_number,
        displayStatus: mapped.label,
        statusTone: mapped.tone,
        routeLabel:
          s.origin_label && s.destination_label
            ? `${s.origin_label} → ${s.destination_label}`
            : s.direction === "OUTBOUND"
              ? `${s.warehouse_code} to ${s.supplier_name ?? "Customer"}`
              : `${s.supplier_name ?? s.supplier_code} to ${s.warehouse_code}`,
        carrier: s.carrier,
        etaLabel: formatTimestamp(s.expected_arrival),
        delayDays: s.delay_days,
        hasRevisedEta: s.delay_days > 0,
        isLive: true,
      };
    });
  }, [tracking]);

  const filteredShipments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return shipmentRows.filter((row) => {
      if (primaryFilter === "DELAYED" && row.statusTone !== "danger" && row.statusTone !== "warning") {
        return false;
      }
      if (primaryFilter === "IN_TRANSIT" && row.statusTone !== "tertiary" && row.statusTone !== "neutral") {
        return false;
      }
      if (primaryFilter === "DELIVERED" && row.statusTone !== "success") {
        return false;
      }
      if (secondaryFilter === "DELAYED_ONLY" && row.delayDays <= 0 && row.statusTone !== "danger") {
        return false;
      }
      if (secondaryFilter === "REVISED_ETA" && !row.hasRevisedEta) {
        return false;
      }
      if (!q) return true;
      return (
        row.shipment_code.toLowerCase().includes(q) ||
        row.po_number.toLowerCase().includes(q) ||
        row.carrier.toLowerCase().includes(q) ||
        row.routeLabel.toLowerCase().includes(q) ||
        row.displayStatus.toLowerCase().includes(q)
      );
    });
  }, [shipmentRows, searchQuery, primaryFilter, secondaryFilter]);

  const activeFilterCount =
    (primaryFilter !== "ALL" ? 1 : 0) +
    (secondaryFilter !== "ALL_CARRIERS" ? 1 : 0) +
    (searchQuery.trim() ? 1 : 0);

  const featuredDelayed =
    shipmentRows.find((s) => s.delayDays > 0 || s.statusTone === "danger") ?? shipmentRows[0];
  const warehouseCount = overview?.warehouses?.length ?? 4;

  const handleCreateInboundShipment = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await createPoMutation.mutateAsync({
        supplier_code: inSupplier,
        po_number: inPoNum.trim(),
        sku: inSku,
        quantity: Number(inQty),
        warehouse_code: inWarehouse,
        expected_delivery: inDelivery,
        create_shipment: true,
        carrier: inCarrier.trim() || "Dunder Freight",
      });
      notify({
        tone: "success",
        title: "Supplier Shipment Dispatched",
        description: `${res.shipment_code} (${res.po_number}) from ${res.supplier_code} → ${res.warehouse_code}.`,
      });
      setInOpen(false);
      setInPoNum("");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Failed to create supplier shipment.";
      notify({ tone: "error", title: "Create Supplier Shipment Failed", description: msg });
    }
  };

  const handleCreateOutboundShipment = async (e: FormEvent) => {
    e.preventDefault();
    if (!outOrderNum) return;
    try {
      const res = await createCustomerShipmentMutation.mutateAsync({
        order_number: outOrderNum,
        carrier: outCarrier.trim() || "Dunder Local Courier",
        expected_arrival: outArrival,
        shipment_code: outCode.trim() || undefined,
        status: "IN_TRANSIT",
      });
      notify({
        tone: "success",
        title: "Customer Shipment Dispatched",
        description: `${res.shipment_code} for ${res.order_number} → ${res.customer_name}.`,
      });
      setOutOpen(false);
      setOutCode("");
    } catch (err) {
      const msg =
        err instanceof NormalizedApiError ? `${err.code}: ${err.message}` : "Failed to dispatch customer shipment.";
      notify({ tone: "error", title: "Create Customer Shipment Failed", description: msg });
    }
  };

  const handleSimulateLiveTick = async () => {
    try {
      const liveShipments = tracking?.shipments ?? [];
      const activeTargets = liveShipments.filter(
        (s) => s.status !== "ARRIVED" && s.health !== "ARRIVED",
      );
      if (activeTargets.length === 0) {
        const target = featuredDelayed;
        await simulateMqttMutation.mutateAsync({
          event_id: `mqtt-live-${Date.now()}`,
          topic: `dunder-mifflin/shipments/${target.shipment_code}/telemetry`,
          shipment_code: target.shipment_code,
          po_number: target.po_number,
          event_type: "LOCATION_UPDATE",
          event_source: "SIMULATED",
          event_timestamp: new Date().toISOString(),
          delay_days: target.delayDays,
          buffered_offline: false,
          reason: "Live telemetry GPS/RFID checkpoint ping",
          trigger_ingest: false,
        });
        await refetchTracking();
        notify({
          tone: "success",
          title: `Live Telemetry Updated (${target.shipment_code})`,
          description: "MQTT event ingested and map/table refreshed.",
        });
        return;
      }

      const ts = Date.now();
      await Promise.allSettled(
        activeTargets.map((target, idx) =>
          simulateMqttMutation.mutateAsync({
            event_id: `mqtt-live-${ts}-${idx}-${target.shipment_code}`,
            topic: `dunder-mifflin/shipments/${target.shipment_code}/telemetry`,
            shipment_code: target.shipment_code,
            po_number: target.po_number,
            event_type: "LOCATION_UPDATE",
            event_source: "SIMULATED",
            event_timestamp: new Date().toISOString(),
            delay_days: target.delay_days,
            buffered_offline: false,
            reason: `Live GPS checkpoint ping (${target.origin_label ?? target.supplier_code ?? target.warehouse_code} → ${target.destination_label ?? target.warehouse_code})`,
            trigger_ingest: false,
          }),
        ),
      );
      await refetchTracking();
      notify({
        tone: "success",
        title: `Live Telemetry Updated (${activeTargets.length} Shipments)`,
        description: "All active shipment paths advanced and refreshed.",
      });
    } catch {
      notify({
        tone: "info",
        title: "Simulated Live Tick",
        description: "Backend offline — displaying Stitch simulated telemetry.",
      });
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-gutter-lg w-full"
    >
      <div className="flex flex-col gap-gutter-lg">
          {/* 1. Live Telemetry Map & Warehouse Overlay (Full-Width Interactive) */}
          <section className="flex flex-col gap-gutter-md w-full">
            <div className="bg-surface border border-line rounded-md px-gutter-lg py-gutter-md flex flex-wrap items-center justify-between gap-gutter-md">
              <div className="flex flex-col gap-gutter-xs">
                <h2 className="font-headline text-headline-sm text-ink">
                  Live Telemetry Map &amp; Warehouse Overlay
                </h2>
                <p className="font-body text-body-sm text-ink-2">
                  Active rail freight congestion in Erie (Erie Rail Yard to WH-SCR)
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-gutter-sm">
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded-full bg-surface-2 border border-tertiary text-tertiary font-label text-label-sm">
                  Simulated Telemetry
                </span>
                <span className="inline-flex items-center px-gutter-sm py-gutter-xs rounded-full bg-surface-2 border border-line text-ink-2 font-label text-label-sm">
                  Warehouses ({warehouseCount})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setInSupplier(overview?.suppliers?.[0]?.code ?? "SUP-01");
                    setInPoNum(`PO-2026-${Math.floor(300 + Math.random() * 699)}`);
                    setInSku(catalogProducts?.[0]?.sku ?? "SKU-A4-WHT");
                    setInWarehouse(overview?.warehouses?.[0]?.warehouse_code ?? "WH-SCR");
                    setInOpen(true);
                  }}
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded border border-line bg-surface-2 text-ink font-label text-label-sm hover:border-primary"
                >
                  + Supplier Shipment
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const firstOrder = overview?.customer_orders?.[0];
                    setOutOrderNum(firstOrder?.order_number ?? "");
                    if (firstOrder?.delivery_deadline) {
                      setOutArrival(firstOrder.delivery_deadline);
                    }
                    setOutOpen(true);
                  }}
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded border border-line bg-surface-2 text-ink font-label text-label-sm hover:border-primary"
                >
                  + Customer Shipment
                </button>
                <button
                  type="button"
                  onClick={() => void handleSimulateLiveTick()}
                  disabled={simulateMqttMutation.isPending}
                  className="inline-flex items-center gap-gutter-xs px-gutter-md py-gutter-xs rounded bg-primary text-on-primary font-label text-label-sm hover:opacity-90 disabled:opacity-60"
                >
                  <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                    sensors
                  </span>
                  {simulateMqttMutation.isPending ? "Pinging..." : "Simulate Live Tick"}
                </button>
              </div>
            </div>

            <Suspense fallback={<Skeleton className="h-[460px] w-full" />}>
              <SupplyNetworkMap
                warehouses={overview?.warehouses}
                suppliers={overview?.suppliers}
                orders={overview?.customer_orders}
                selectedNodeId={selectedNodeId}
                onSelectNodeId={setSelectedNodeId}
                selectedShipmentCode={highlightedCode ?? selectedShipmentCode}
                onSelectShipmentCode={(code) => {
                  setHighlightedCode(code);
                  setSelectedShipmentCode(code);
                }}
                mapHeightClassName="h-[440px] sm:h-[520px]"
              />
            </Suspense>

            <div className="bg-surface border border-line rounded-md px-gutter-lg py-gutter-sm flex flex-wrap items-center justify-between gap-gutter-md">
              <div className="flex flex-wrap items-center gap-gutter-sm">
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded bg-surface-2 border border-line text-ink font-mono text-mono-sm">
                  Erie Rail Yard (Origin)
                </span>
                <span
                  className="material-symbols-outlined text-[18px] text-ink-2"
                  aria-hidden="true"
                >
                  arrow_forward
                </span>
                <span className="inline-flex items-center gap-gutter-xs px-gutter-sm py-gutter-xs rounded bg-surface-2 border border-primary text-ink font-mono text-mono-sm">
                  WH-SCR (Scranton Hub)
                </span>
              </div>
              <div className="bg-surface-2 border border-warning rounded px-gutter-md py-gutter-xs flex items-center gap-gutter-sm">
                <span className="font-mono text-mono-sm text-ink">
                  {featuredDelayed.shipment_code} Route In Transit
                </span>
                <span className="font-label text-label-sm text-warning">
                  Delay: +{Math.max(5, featuredDelayed.delayDays)} Days (Rail Congestion)
                </span>
              </div>
            </div>
          </section>

          {/* 2. Search Bar & 3. Filter Chips */}
          <section className="flex flex-col gap-gutter-md">
            <div className="flex flex-wrap items-center gap-gutter-sm">
              <span className="inline-flex items-center px-gutter-md py-gutter-sm rounded bg-surface border border-line text-ink font-label text-label-md">
                All Shipments
              </span>
              <label className="relative flex-1 min-w-[260px] flex items-center">
                <span className="sr-only">Search shipments by ID or carrier</span>
                <span
                  className="material-symbols-outlined text-[20px] text-ink-2 absolute left-3 pointer-events-none"
                  aria-hidden="true"
                >
                  search
                </span>
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search shipments by ID or carrier"
                  className="w-full bg-surface-2 border border-line rounded pl-10 pr-gutter-md py-gutter-sm font-body text-body-md text-ink placeholder:text-ink-2 focus:border-primary focus:ring-1 focus:ring-primary focus:outline-none"
                />
              </label>
              <button
                type="button"
                onClick={() => setShowFiltersPanel((prev) => !prev)}
                aria-expanded={showFiltersPanel}
                className="inline-flex items-center gap-gutter-xs bg-surface-2 border border-line rounded px-gutter-md py-gutter-sm font-label text-label-md text-ink hover:bg-surface"
              >
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
                  tune
                </span>
                <span>Filters</span>
                <span className="font-mono text-mono-sm text-primary tabular-nums">
                  {activeFilterCount > 0 ? activeFilterCount : 2}
                </span>
              </button>
            </div>

            {showFiltersPanel && (
              <div className="flex flex-wrap items-center justify-between gap-gutter-md">
                <div className="flex flex-wrap items-center gap-gutter-sm">
                  {(
                    [
                      { id: "ALL", label: "All Shipments" },
                      { id: "DELAYED", label: "Delayed" },
                      { id: "IN_TRANSIT", label: "In Transit" },
                      { id: "DELIVERED", label: "Delivered" },
                    ] as const
                  ).map((chip) => {
                    const active = primaryFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setPrimaryFilter(chip.id)}
                        className={cn(
                          "inline-flex items-center px-gutter-md py-gutter-xs rounded-full border font-label text-label-sm transition-colors",
                          active
                            ? "bg-primary-soft border-primary text-on-primary-soft"
                            : "bg-surface border-line text-ink-2 hover:text-ink",
                        )}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-gutter-sm">
                  {(
                    [
                      { id: "ALL_CARRIERS", label: "All Carriers" },
                      { id: "DELAYED_ONLY", label: "Delayed Only" },
                      { id: "REVISED_ETA", label: "Revised ETA" },
                    ] as const
                  ).map((chip) => {
                    const active = secondaryFilter === chip.id;
                    return (
                      <button
                        key={chip.id}
                        type="button"
                        onClick={() => setSecondaryFilter(chip.id)}
                        className={cn(
                          "inline-flex items-center px-gutter-sm py-gutter-xs rounded border font-label text-label-sm transition-colors",
                          active
                            ? "bg-primary-soft border-primary text-on-primary-soft"
                            : "bg-surface-2 border-line text-ink-2 hover:text-ink",
                        )}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* 4. Data Table */}
          <div className="w-full overflow-x-auto bg-surface border border-line rounded-md">
            {trackingLoading ? (
              <div className="p-gutter-md">
                <Skeleton className="h-56 w-full" />
              </div>
            ) : filteredShipments.length === 0 ? (
              <p className="py-10 text-center font-body text-body-md text-ink-2">
                No shipments match the current search or filter criteria.
              </p>
            ) : (
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-line bg-surface-2">
                    <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                      Shipment ID
                    </th>
                    <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                      Status
                    </th>
                    <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                      Route
                    </th>
                    <th scope="col" className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2">
                      Carrier
                    </th>
                    <th
                      scope="col"
                      className="px-gutter-md py-gutter-sm font-label text-label-md text-ink-2 text-right"
                    >
                      ETA
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredShipments.map((row, idx) => {
                    const isHighlighted = highlightedCode
                      ? highlightedCode === row.shipment_code
                      : idx === 0;
                    return (
                      <tr
                        key={row.shipment_code}
                        onClick={() => {
                          setHighlightedCode(row.shipment_code);
                          window.scrollTo({ top: 0, behavior: "smooth" });
                          if (row.isLive) {
                            setSelectedShipmentCode(row.shipment_code);
                          }
                        }}
                        className={cn(
                          "cursor-pointer transition-colors",
                          isHighlighted ? "bg-primary-soft" : "hover:bg-surface-2",
                        )}
                      >
                        <td
                          className={cn(
                            "px-gutter-md py-gutter-sm font-mono text-mono-md",
                            isHighlighted ? "text-on-primary-soft" : "text-ink",
                          )}
                        >
                          {idx === 0 ? (
                            <Link
                              to="/incidents/execution"
                              onClick={(e) => e.stopPropagation()}
                              className="hover:underline"
                            >
                              {row.shipment_code} {row.po_number}
                            </Link>
                          ) : (
                            <span>
                              {row.shipment_code} {row.po_number}
                            </span>
                          )}
                          {row.direction && (
                            <span className="ml-2 inline-block rounded border border-line bg-surface-2 px-1.5 py-0.5 text-[10px] text-ink-2">
                              {row.direction}
                            </span>
                          )}
                        </td>
                        <td className="px-gutter-md py-gutter-sm">
                          <span
                            className={cn(
                              "inline-flex items-center px-gutter-sm py-gutter-xs rounded-sm border font-label text-label-sm",
                              badgeClassForTone(row.statusTone),
                            )}
                          >
                            {row.displayStatus}
                          </span>
                        </td>
                        <td className="px-gutter-md py-gutter-sm font-body text-body-md text-ink">
                          {row.routeLabel}
                        </td>
                        <td className="px-gutter-md py-gutter-sm font-body text-body-md text-ink">
                          {row.carrier}
                        </td>
                        <td className="px-gutter-md py-gutter-sm font-mono text-mono-md text-ink text-right tabular-nums">
                          {row.etaLabel}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <MqttTelemetryTicker />
        </div>

      <ShipmentTimelineDrawer
        shipmentCode={selectedShipmentCode}
        onClose={() => setSelectedShipmentCode(null)}
      />

      <Dialog open={inOpen} onOpenChange={setInOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Inbound Shipment from Supplier</DialogTitle>
            <DialogDescription>
              Create a supplier Purchase Order and dispatch an inbound shipment to a warehouse.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreateInboundShipment(e)} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Supplier</span>
                <select
                  value={inSupplier}
                  onChange={(e) => setInSupplier(e.target.value)}
                  className="h-9 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  {(overview?.suppliers && overview.suppliers.length > 0
                    ? overview.suppliers
                    : [{ code: "SUP-01", name: "Hammermill Paper" }]
                  ).map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.code} · {s.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">PO Number</span>
                <Input
                  required
                  value={inPoNum}
                  onChange={(e) => setInPoNum(e.target.value)}
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Product SKU</span>
                <select
                  value={inSku}
                  onChange={(e) => setInSku(e.target.value)}
                  className="h-9 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  {(catalogProducts && catalogProducts.length > 0
                    ? catalogProducts
                    : [{ sku: "SKU-A4-WHT", name: "A4 White Copy Paper" }]
                  ).map((p) => (
                    <option key={p.sku} value={p.sku}>
                      {p.sku}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Quantity</span>
                <Input
                  required
                  type="number"
                  min="1"
                  value={inQty}
                  onChange={(e) => setInQty(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Warehouse</span>
                <select
                  value={inWarehouse}
                  onChange={(e) => setInWarehouse(e.target.value)}
                  className="h-9 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
                >
                  {(overview?.warehouses ?? [{ warehouse_code: "WH-SCR", warehouse_name: "Scranton" }]).map((w) => (
                    <option key={w.warehouse_code} value={w.warehouse_code}>
                      {w.warehouse_code}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Carrier</span>
                <Input
                  required
                  value={inCarrier}
                  onChange={(e) => setInCarrier(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Expected Arrival</span>
                <Input
                  required
                  type="date"
                  value={inDelivery}
                  onChange={(e) => setInDelivery(e.target.value)}
                />
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setInOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createPoMutation.isPending}>
                {createPoMutation.isPending ? "Dispatching..." : "Dispatch Supplier Shipment"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={outOpen} onOpenChange={setOutOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add Outbound Shipment to Customer</DialogTitle>
            <DialogDescription>
              Dispatch a live outbound shipment for an existing customer order.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={(e) => void handleCreateOutboundShipment(e)} className="space-y-3 text-xs">
            <label className="flex flex-col gap-1">
              <span className="font-medium text-[var(--text-primary)]">Customer Order</span>
              <select
                required
                value={outOrderNum}
                onChange={(e) => setOutOrderNum(e.target.value)}
                className="h-9 rounded-[4px] border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-2.5 text-xs text-[var(--text-primary)]"
              >
                <option value="">Select a customer order...</option>
                {(overview?.customer_orders ?? []).map((o) => (
                  <option key={o.order_number} value={o.order_number}>
                    {o.order_number} · {o.customer_name} ({o.quantity} {o.sku} from {o.warehouse_code})
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Carrier</span>
                <Input
                  required
                  value={outCarrier}
                  onChange={(e) => setOutCarrier(e.target.value)}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="font-medium text-[var(--text-primary)]">Expected Arrival</span>
                <Input
                  required
                  type="date"
                  value={outArrival}
                  onChange={(e) => setOutArrival(e.target.value)}
                />
              </label>
            </div>
            <label className="flex flex-col gap-1">
              <span className="font-medium text-[var(--text-primary)]">Shipment Code (optional)</span>
              <Input
                placeholder="Auto-generated (CSHP-...)"
                value={outCode}
                onChange={(e) => setOutCode(e.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setOutOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={createCustomerShipmentMutation.isPending || !outOrderNum}>
                {createCustomerShipmentMutation.isPending ? "Dispatching..." : "Dispatch Customer Shipment"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </motion.div>
  );
}
