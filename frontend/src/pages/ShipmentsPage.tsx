import { motion } from "framer-motion";
import { Search, Truck } from "lucide-react";
import { lazy, Suspense, useMemo, useState } from "react";
import { useOverviewQuery } from "@/api/overview";
import { useTrackingShipmentsQuery } from "@/api/planning";
import { MqttTelemetryTicker } from "@/components/command-center/MqttTelemetryTicker";
import { ShipmentTimelineDrawer } from "@/components/command-center/ShipmentTimelineDrawer";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { formatQuantity, formatTimestamp } from "@/lib/formatters";

const SupplyNetworkMap = lazy(() =>
  import("@/components/command-center/SupplyNetworkMap").then((m) => ({
    default: m.SupplyNetworkMap,
  })),
);

function getHealthTone(health: string): "success" | "warning" | "critical" | "primary" | "neutral" {
  switch (health) {
    case "ARRIVED":
    case "ON_TRACK":
      return "success";
    case "AT_RISK":
      return "warning";
    case "DELAYED":
      return "critical";
    default:
      return "neutral";
  }
}

export function ShipmentsPage() {
  const { data: overview } = useOverviewQuery();
  const { data: tracking, isLoading: trackingLoading } = useTrackingShipmentsQuery();
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedShipmentCode, setSelectedShipmentCode] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [healthFilter, setHealthFilter] = useState<string>("ALL");

  const filteredShipments = useMemo(() => {
    const list = tracking?.shipments ?? [];
    const q = searchQuery.trim().toLowerCase();
    return list.filter((s) => {
      if (healthFilter !== "ALL" && s.health !== healthFilter) return false;
      if (!q) return true;
      return (
        s.shipment_code.toLowerCase().includes(q) ||
        s.po_number.toLowerCase().includes(q) ||
        s.carrier.toLowerCase().includes(q) ||
        (s.supplier_name ?? "").toLowerCase().includes(q) ||
        s.warehouse_code.toLowerCase().includes(q)
      );
    });
  }, [tracking, searchQuery, healthFilter]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.16 }}
      className="flex flex-col gap-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--bg-card)] px-5 py-3.5">
        <div>
          <p className="text-xs font-semibold text-[var(--text-primary)]">
            Live Telemetry Map &amp; Warehouse Overlay
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Geographic supplier-warehouse-customer topology paired with deduplicated MQTT event replay.
          </p>
        </div>
        <StatusPill label="SIMULATED TELEMETRY" tone="warning" />
      </div>

      <Suspense fallback={<Skeleton className="h-[360px] w-full" />}>
        <SupplyNetworkMap
          warehouses={overview?.warehouses}
          suppliers={overview?.suppliers}
          orders={overview?.customer_orders}
          selectedNodeId={selectedNodeId}
          onSelectNodeId={setSelectedNodeId}
        />
      </Suspense>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-[6px] bg-[var(--brand-tertiary)]/15 text-[var(--brand-tertiary)]">
                <Truck className="h-3.5 w-3.5" aria-hidden="true" />
              </div>
              <CardTitle>Active Shipments</CardTitle>
              {tracking && (
                <StatusPill
                  label={`${tracking.summary.total} Total • ${tracking.summary.delayed} Delayed`}
                  tone={tracking.summary.delayed > 0 ? "warning" : "success"}
                  showDot={false}
                />
              )}
            </div>
            <CardDescription>
              Select any shipment to inspect its chronological MQTT telemetry timeline.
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
                placeholder="Search shipments by ID or carrier"
                aria-label="Search shipments by ID or carrier"
                className="h-8 pl-8 text-xs"
              />
            </div>
            {(["ALL", "DELAYED", "AT_RISK", "ON_TRACK", "ARRIVED"] as const).map((status) => (
              <Button
                key={status}
                type="button"
                size="sm"
                variant={healthFilter === status ? "primary" : "outline"}
                onClick={() => setHealthFilter(status)}
              >
                {status.replace("_", " ")}
              </Button>
            ))}
          </div>
        </CardHeader>

        <CardContent>
          {trackingLoading ? (
            <Skeleton className="h-44 w-full" />
          ) : filteredShipments.length === 0 ? (
            <p className="py-8 text-center text-xs text-[var(--text-muted)]">
              No shipments match the current filter.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[var(--border-subtle)] text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Shipment ID</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 pr-3 font-medium">Route</th>
                    <th className="py-2 pr-3 font-medium">Carrier</th>
                    <th className="py-2 pr-3 font-medium">Quantity</th>
                    <th className="py-2 pr-3 font-medium">ETA</th>
                    <th className="py-2 text-right font-medium">Timeline</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border-subtle)]">
                  {filteredShipments.map((s) => (
                    <tr
                      key={s.shipment_code}
                      className="cursor-pointer transition-colors hover:bg-[var(--bg-elevated)]"
                      onClick={() => setSelectedShipmentCode(s.shipment_code)}
                    >
                      <td className="py-2.5 pr-3 font-mono font-semibold text-[var(--text-primary)]">
                        {s.shipment_code}
                        <span className="ml-2 text-[10px] font-normal text-[var(--text-muted)]">
                          {s.po_number}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <StatusPill label={s.health} tone={getHealthTone(s.health)} />
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                        <span className="font-mono text-[var(--text-primary)]">{s.supplier_code}</span>
                        {" → "}
                        <span className="font-mono text-[var(--brand-tertiary)]">{s.warehouse_code}</span>
                      </td>
                      <td className="py-2.5 pr-3 text-[var(--text-secondary)]">{s.carrier}</td>
                      <td className="py-2.5 pr-3 font-mono tabular-nums text-[var(--text-primary)]">
                        {formatQuantity(s.quantity, "boxes")}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px] text-[var(--text-secondary)]">
                        {formatTimestamp(s.expected_arrival)}
                        {s.delay_days > 0 && (
                          <span className="ml-1.5 text-[var(--status-danger)]">(+{s.delay_days}d)</span>
                        )}
                      </td>
                      <td className="py-2.5 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedShipmentCode(s.shipment_code);
                          }}
                        >
                          Inspect ({s.telemetry_events_count})
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      <MqttTelemetryTicker />

      <ShipmentTimelineDrawer
        shipmentCode={selectedShipmentCode}
        onClose={() => setSelectedShipmentCode(null)}
      />
    </motion.div>
  );
}
