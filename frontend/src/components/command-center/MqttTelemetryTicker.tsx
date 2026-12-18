import { Radio, Send } from "lucide-react";
import { useMemo, useState } from "react";
import { isEndpointUnavailableError, NormalizedApiError } from "@/api/client";
import { useMqttEventsQuery, useSimulateMqttMutation } from "@/api/telemetry";
import type { MqttEventRecord } from "@/api/types";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/components/ui/toast";
import { formatTimestamp } from "@/lib/formatters";

function getStatusTone(status: string): "success" | "warning" | "critical" | "neutral" {
  switch (status) {
    case "PROCESSED":
      return "success";
    case "DUPLICATE":
    case "OUT_OF_ORDER":
      return "warning";
    case "MALFORMED":
      return "critical";
    default:
      return "neutral";
  }
}

export function MqttTelemetryTicker() {
  const { notify } = useToast();
  const { data, isLoading, error, refetch, isFetching } = useMqttEventsQuery();
  const simulateMutation = useSimulateMqttMutation();
  const [statusFilter, setStatusFilter] = useState<string>("ALL");

  const events: MqttEventRecord[] = useMemo(() => {
    const list = data?.events ?? [];
    if (statusFilter === "ALL") return list;
    return list.filter((ev) => ev.processing_status === statusFilter);
  }, [data, statusFilter]);

  const handleSimulateTelemetry = async () => {
    const eventId = `mqtt-sim-${Date.now()}`;
    try {
      const res = await simulateMutation.mutateAsync({
        event_id: eventId,
        topic: "dunder-mifflin/shipments/SHP-104/telemetry",
        shipment_code: "SHP-104",
        po_number: "PO-2026-104",
        event_type: "DELAY_ALERT",
        event_source: "SIMULATED",
        event_timestamp: new Date().toISOString(),
        delay_days: 5,
        buffered_offline: true,
        reason: "Carrier siding delay (simulated telemetry replay)",
        trigger_ingest: false,
      });
      notify({
        tone: "info",
        title: `MQTT Event ${res.mqtt_event.processing_status}`,
        description: `Event ${res.mqtt_event.event_id} recorded (${res.mqtt_event.event_source}).`,
      });
    } catch (err) {
      const msg = isEndpointUnavailableError(err)
        ? "POST /api/v1/mqtt/simulate is not yet implemented on the backend."
        : err instanceof NormalizedApiError
          ? `${err.code}: ${err.message}`
          : "Failed to simulate telemetry event.";
      notify({
        tone: isEndpointUnavailableError(err) ? "warning" : "error",
        title: "Telemetry Simulation Unavailable",
        description: msg,
      });
    }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-primary)]">
              <Radio className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle>Shipment &amp; MQTT Feed</CardTitle>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void handleSimulateTelemetry()}
            isLoading={simulateMutation.isPending}
          >
            <Send className="h-3 w-3" aria-hidden="true" />
            Simulate Event
          </Button>
        </div>
        <CardDescription>
          Polled every 5s via TanStack Query with deduplication &amp; offline-buffer flags.
        </CardDescription>
      </CardHeader>

      <CardContent className="space-y-3">
        {!error && (
          <div className="flex flex-wrap gap-1">
            {["ALL", "PROCESSED", "DUPLICATE", "OUT_OF_ORDER", "MALFORMED"].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={
                  statusFilter === st
                    ? "rounded-full border border-[var(--brand-primary)]/30 bg-[var(--brand-soft)] px-2.5 py-0.5 text-[10px] font-semibold text-[var(--brand-primary)] cursor-pointer"
                    : "rounded-full border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2.5 py-0.5 text-[10px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                }
              >
                {st}
              </button>
            ))}
          </div>
        )}

        {isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : error ? (
          <EndpointUnavailableState
            endpoint="GET /api/v1/mqtt/events"
            title={
              isEndpointUnavailableError(error)
                ? "Telemetry Endpoint Not Yet Available"
                : "Telemetry Feed Error"
            }
            description="Live shipment events will appear automatically once GET /api/v1/mqtt/events is implemented."
            isUnavailable={isEndpointUnavailableError(error)}
            errorMessage={error instanceof Error ? error.message : undefined}
            onRetry={() => void refetch()}
            isRetrying={isFetching}
          />
        ) : events.length === 0 ? (
          <div className="py-6 text-center text-xs text-[var(--text-muted)]">
            No MQTT telemetry events recorded yet.
          </div>
        ) : (
          <ul className="space-y-2 max-h-[280px] overflow-y-auto pr-1">
            {events.map((ev) => (
              <li
                key={ev.event_id}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)]/70 p-2.5 text-[11px]"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-[var(--text-primary)]">
                    {ev.shipment_code} • {ev.po_number}
                  </span>
                  <StatusPill
                    label={ev.processing_status}
                    tone={getStatusTone(ev.processing_status)}
                  />
                </div>
                <p className="mt-1 text-[var(--text-secondary)] leading-snug">
                  {ev.reason ?? ev.event_type}
                  {ev.delay_days !== null && ev.delay_days !== undefined && ` (+${ev.delay_days}d)`}
                </p>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px] text-[var(--text-muted)]">
                  <span>
                    Source: <span className="font-mono font-medium text-[var(--text-primary)]">{ev.event_source}</span>
                    {ev.buffered_offline ? " • Buffered Offline" : ""}
                  </span>
                  <span className="font-mono tabular-nums">
                    {formatTimestamp(ev.event_timestamp)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
