import { AnimatePresence, motion } from "framer-motion";
import { Clock, Radio, Truck, X } from "lucide-react";
import { isEndpointUnavailableError } from "@/api/client";
import { useTrackingShipmentDetailQuery } from "@/api/planning";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatTimestamp } from "@/lib/formatters";

interface ShipmentTimelineDrawerProps {
  shipmentCode: string | null;
  onClose: () => void;
}

export function ShipmentTimelineDrawer({ shipmentCode, onClose }: ShipmentTimelineDrawerProps) {
  const detail = useTrackingShipmentDetailQuery(shipmentCode);

  return (
    <AnimatePresence>
      {shipmentCode && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="fixed inset-0 z-50 backdrop-blur-[2px]"
            style={{ backgroundColor: "var(--overlay-backdrop)" }}
            aria-hidden="true"
          />

          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-label={`Shipment timeline: ${shipmentCode}`}
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed right-0 top-0 bottom-0 z-50 flex w-full max-w-lg flex-col border-l border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--text-primary)] shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-6 py-4">
              <div>
                <div className="flex items-center gap-2">
                  <Truck className="h-4 w-4 text-[var(--brand-primary)]" aria-hidden="true" />
                  <span className="font-mono text-xs font-bold text-[var(--brand-primary)]">{shipmentCode}</span>
                  {detail.data && (
                    <StatusPill
                      label={detail.data.shipment.health}
                      tone={
                        detail.data.shipment.health === "ON_TRACK" ||
                        detail.data.shipment.health === "ARRIVED"
                          ? "success"
                          : detail.data.shipment.health === "DELAYED"
                            ? "warning"
                            : "critical"
                      }
                    />
                  )}
                </div>
                <h2 className="mt-1 text-base font-semibold text-[var(--text-primary)]">
                  Live Shipment Telemetry Timeline
                </h2>
              </div>
              <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close shipment timeline">
                <X className="h-4 w-4" />
              </Button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5 text-xs">
              {detail.isLoading ? (
                <div className="space-y-3">
                  <Skeleton className="h-20 w-full" />
                  <Skeleton className="h-16 w-full" />
                  <Skeleton className="h-16 w-full" />
                </div>
              ) : detail.error ? (
                <EndpointUnavailableState
                  endpoint={`GET /api/v1/tracking/shipments/${shipmentCode}`}
                  title="Shipment Timeline Unavailable"
                  description="Could not load shipment telemetry timeline."
                  isUnavailable={isEndpointUnavailableError(detail.error)}
                  errorMessage={detail.error instanceof Error ? detail.error.message : undefined}
                  onRetry={() => void detail.refetch()}
                />
              ) : detail.data ? (
                <>
                  <div className="grid grid-cols-2 gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3">
                    <div>
                      <p className="text-[10px] text-[var(--text-secondary)]">Origin → Destination</p>
                      <p className="font-medium text-[var(--text-primary)]">
                        {detail.data.shipment.supplier_name ?? detail.data.shipment.supplier_code ?? "Supplier"} →{" "}
                        {detail.data.shipment.warehouse_code}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[var(--text-secondary)]">PO &amp; Carrier</p>
                      <p className="font-mono font-semibold text-[var(--text-primary)]">
                        {detail.data.shipment.po_number} • {detail.data.shipment.carrier}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[var(--text-secondary)]">Status &amp; Delay</p>
                      <p className="font-medium text-[var(--text-primary)]">
                        {detail.data.shipment.status}
                        {detail.data.shipment.delay_days > 0
                          ? ` (+${detail.data.shipment.delay_days}d delay)`
                          : ""}
                      </p>
                    </div>
                    <div>
                      <p className="text-[10px] text-[var(--text-secondary)]">Expected Arrival &amp; Last Update</p>
                      <p className="font-mono text-[var(--text-primary)]">
                        {detail.data.shipment.expected_arrival}
                        {detail.data.shipment.last_event_at
                          ? ` • ${formatTimestamp(detail.data.shipment.last_event_at)}`
                          : ""}
                      </p>
                    </div>
                    {detail.data.shipment.event_source === "SIMULATED" && (
                      <div className="col-span-2">
                        <StatusPill label="Simulated Telemetry Source" tone="primary" showDot={false} />
                      </div>
                    )}
                  </div>

                  <div className="space-y-2">
                    <h3 className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-secondary)]">
                      MQTT Event History ({detail.data.timeline.length})
                    </h3>
                    {detail.data.timeline.length === 0 ? (
                      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-center text-[var(--text-muted)]">
                        No MQTT telemetry events recorded for this shipment yet.
                      </div>
                    ) : (
                      <ol className="space-y-2.5 border-l-2 border-[var(--border-subtle)] pl-4">
                        {detail.data.timeline.map((evt) => (
                          <li
                            key={evt.event_id}
                            className="relative rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-3"
                          >
                            <span
                              className="absolute -left-[21px] top-3.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[var(--brand-primary)]"
                              aria-hidden="true"
                            />
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-1.5">
                                <Radio className="h-3.5 w-3.5 text-[var(--brand-primary)]" aria-hidden="true" />
                                <span className="font-mono font-semibold text-[var(--text-primary)]">
                                  {evt.event_type}
                                </span>
                              </div>
                              <StatusPill
                                label={evt.processing_status}
                                tone={
                                  evt.processing_status === "PROCESSED"
                                    ? "success"
                                    : evt.processing_status === "DUPLICATE_IGNORED"
                                      ? "neutral"
                                      : "warning"
                                }
                              />
                            </div>
                            <p className="mt-1 text-[var(--text-secondary)]">{evt.reason || "Telemetry update"}</p>
                            <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-[var(--text-muted)]">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" aria-hidden="true" />
                                {formatTimestamp(evt.event_timestamp)}
                              </span>
                              <span>Source: {evt.event_source}</span>
                              {evt.delay_days > 0 && (
                                <span className="font-semibold text-[var(--status-warning)]">
                                  +{evt.delay_days}d delay
                                </span>
                              )}
                              {evt.buffered_offline && (
                                <span className="rounded bg-[var(--brand-soft)] px-1.5 py-0.5 text-[var(--brand-primary)]">
                                  Offline Replay
                                </span>
                              )}
                            </div>
                          </li>
                        ))}
                      </ol>
                    )}
                  </div>
                </>
              ) : null}
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
