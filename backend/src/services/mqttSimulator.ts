<<<<<<< HEAD
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import type { DbAdapter } from "../db/client.js";
import { ApiError } from "../schemas/common.js";
import {
  MqttSimulateRequestSchema,
  type MqttEventRecord,
  type MqttSimulateRequest,
} from "../schemas/mqtt.js";

export const mqttBus = new EventEmitter();

export interface ProcessMqttResult {
  mqtt_event: MqttEventRecord;
  is_duplicate: boolean;
  should_trigger_ingest: boolean;
  parsed_request: MqttSimulateRequest;
}

function rowToMqttRecord(
  row: Record<string, unknown>,
  overrideStatus?: MqttEventRecord["processing_status"],
): MqttEventRecord {
  return {
    id: String(row.id),
    event_id: String(row.event_id),
    topic: String(row.topic),
    shipment_code: String(row.shipment_code),
    po_number: String(row.po_number),
    event_type: String(row.event_type),
    event_source: String(row.event_source) as MqttEventRecord["event_source"],
    event_timestamp: String(row.event_timestamp),
    delay_days: Number(row.delay_days),
    buffered_offline: Boolean(row.buffered_offline),
    processing_status:
      overrideStatus ??
      (String(row.processing_status) as MqttEventRecord["processing_status"]),
    reason: String(row.reason ?? ""),
    received_at: String(row.received_at),
  };
}

export async function processMqttTelemetry(
  db: DbAdapter,
  rawPayload: unknown,
): Promise<ProcessMqttResult> {
  const parsed = MqttSimulateRequestSchema.safeParse(rawPayload);
  if (!parsed.success) {
    throw new ApiError(422, "MALFORMED_EVENT", "Malformed MQTT telemetry payload", {
      issues: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
    });
  }

  const req = parsed.data;
  const eventMs = Date.parse(req.event_timestamp);
  if (Number.isNaN(eventMs)) {
    throw new ApiError(422, "MALFORMED_EVENT", "Invalid ISO-8601 event_timestamp", {
      event_timestamp: req.event_timestamp,
    });
  }

  const existing = await db.get<Record<string, unknown>>(
    "SELECT * FROM mqtt_events WHERE event_id = ?",
    [req.event_id],
  );
  if (existing) {
    return {
      mqtt_event: rowToMqttRecord(existing, "DUPLICATE"),
      is_duplicate: true,
      should_trigger_ingest: false,
      parsed_request: req,
    };
  }

  const shipment = await db.get<{
    id: string;
    shipment_code: string;
    last_event_at: string | null;
    status: string;
  }>("SELECT id, shipment_code, last_event_at, status FROM shipments WHERE shipment_code = ?", [
    req.shipment_code,
  ]);

  const receivedAt = new Date().toISOString();
  const id = `mqt_${randomUUID().slice(0, 10)}`;

  let processingStatus: MqttEventRecord["processing_status"] = "PROCESSED";
  if (shipment?.last_event_at) {
    const lastMs = Date.parse(shipment.last_event_at);
    if (!Number.isNaN(lastMs) && eventMs < lastMs) {
      processingStatus = "OUT_OF_ORDER";
    }
  }

  await db.transaction(async (tx) => {
    await tx.run(
      `INSERT INTO mqtt_events (
        id, event_id, topic, shipment_code, po_number, event_type,
        event_source, event_timestamp, delay_days, buffered_offline,
        processing_status, reason, received_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        req.event_id,
        req.topic,
        req.shipment_code,
        req.po_number,
        req.event_type,
        req.event_source,
        req.event_timestamp,
        req.delay_days,
        req.buffered_offline ? 1 : 0,
        processingStatus,
        req.reason,
        receivedAt,
      ],
    );

    if (shipment && processingStatus === "PROCESSED") {
      const nextStatus =
        req.event_type === "DELAY_ALERT"
          ? "DELAYED"
          : req.event_type === "ARRIVED"
            ? "ARRIVED"
            : shipment.status;
      await tx.run(
        "UPDATE shipments SET status = ?, last_event_at = ?, buffered_offline = ? WHERE id = ?",
        [nextStatus, req.event_timestamp, req.buffered_offline ? 1 : 0, shipment.id],
      );
    }
  });

  const saved = await db.get<Record<string, unknown>>(
    "SELECT * FROM mqtt_events WHERE id = ?",
    [id],
  );
  const record = rowToMqttRecord(saved!);

  mqttBus.emit(req.topic, record);
  mqttBus.emit("mqtt:event", record);

  return {
    mqtt_event: record,
    is_duplicate: false,
    should_trigger_ingest:
      processingStatus === "PROCESSED" &&
      req.trigger_ingest &&
      req.event_type === "DELAY_ALERT",
    parsed_request: req,
  };
}

export async function listMqttEvents(db: DbAdapter, limit = 50): Promise<MqttEventRecord[]> {
  const rows = await db.all<Record<string, unknown>>(
    "SELECT * FROM mqtt_events ORDER BY event_timestamp DESC, received_at DESC LIMIT ?",
    [limit],
  );
  return rows.map((r) => rowToMqttRecord(r));
=======
export type MqttProcessingStatus = "PROCESSED" | "DUPLICATE" | "OUT_OF_ORDER" | "MALFORMED" | "BUFFERED_OFFLINE";
export interface MqttTelemetryEvent {
  event_id: string;
  topic: string;
  shipment_code: string;
  po_number: string;
  event_type: string;
  event_source: "SIMULATED" | "EXTERNAL";
  event_timestamp: string;
  delay_days?: number;
  buffered_offline: boolean;
  reason?: string;
  trigger_ingest?: boolean;
}
export interface StoredMqttEvent extends MqttTelemetryEvent {
  processing_status: MqttProcessingStatus;
  received_at: string;
  quarantine_reason?: string;
}
export interface MqttSimulationResult { mqtt_event: StoredMqttEvent; disruption?: { po_number: string; delay_days: number; reason?: string; source_type: "MQTT" }; }

const requiredStrings: Array<keyof MqttTelemetryEvent> = ["event_id", "topic", "shipment_code", "po_number", "event_type", "event_source", "event_timestamp"];

function validateEvent(event: MqttTelemetryEvent): string | null {
  if (!event || typeof event !== "object") return "Payload must be an object";
  for (const field of requiredStrings) if (typeof event[field] !== "string" || !event[field].trim()) return `${field} is required`;
  if (event.event_source !== "SIMULATED" && event.event_source !== "EXTERNAL") return "event_source must be SIMULATED or EXTERNAL";
  if (!Number.isFinite(Date.parse(event.event_timestamp))) return "event_timestamp must be a valid date-time";
  if (event.delay_days !== undefined && (!Number.isInteger(event.delay_days) || event.delay_days < 0)) return "delay_days must be a non-negative integer";
  if (typeof event.buffered_offline !== "boolean") return "buffered_offline must be a boolean";
  return null;
}

/** Deterministic, in-process MQTT telemetry simulator used by routes and tests. */
export class MqttSimulator {
  private readonly eventsById = new Map<string, StoredMqttEvent>();
  private readonly lastTimestampByShipment = new Map<string, number>();
  private readonly offlineQueue: MqttTelemetryEvent[] = [];
  private online = true;

  setOnline(online: boolean): void { this.online = online; }
  get isOnline(): boolean { return this.online; }
  get bufferedCount(): number { return this.offlineQueue.length; }

  simulate(event: MqttTelemetryEvent, receivedAt = new Date().toISOString()): MqttSimulationResult {
    const existing = event && typeof event.event_id === "string" ? this.eventsById.get(event.event_id) : undefined;
    if (existing) return { mqtt_event: { ...existing, processing_status: "DUPLICATE" } };
    const malformedReason = validateEvent(event);
    const stored: StoredMqttEvent = {
      ...(event && typeof event === "object" ? event : {} as MqttTelemetryEvent),
      processing_status: "PROCESSED", received_at: receivedAt,
    };
    if (malformedReason) {
      stored.processing_status = "MALFORMED";
      stored.quarantine_reason = malformedReason;
      if (stored.event_id) this.eventsById.set(stored.event_id, stored);
      return { mqtt_event: { ...stored } };
    }
    if (!this.online) {
      stored.processing_status = "BUFFERED_OFFLINE";
      this.eventsById.set(event.event_id, stored);
      this.offlineQueue.push({ ...event, buffered_offline: true });
      return { mqtt_event: { ...stored } };
    }
    return this.process(event, stored);
  }

  replayBuffered(receivedAt = new Date().toISOString()): MqttSimulationResult[] {
    if (!this.online) return [];
    const queued = this.offlineQueue.splice(0, this.offlineQueue.length);
    return queued.map((event) => {
      const previous = this.eventsById.get(event.event_id);
      const stored: StoredMqttEvent = { ...(previous ?? event), ...event, received_at: receivedAt, buffered_offline: true, processing_status: "PROCESSED" };
      return this.process(event, stored);
    });
  }

  listEvents(limit = 100): StoredMqttEvent[] {
    const safeLimit = Number.isInteger(limit) ? Math.max(0, limit) : 100;
    return [...this.eventsById.values()].sort((a, b) => Date.parse(b.event_timestamp || b.received_at) - Date.parse(a.event_timestamp || a.received_at)).slice(0, safeLimit).map((event) => ({ ...event }));
  }

  private process(event: MqttTelemetryEvent, stored: StoredMqttEvent): MqttSimulationResult {
    const timestamp = Date.parse(event.event_timestamp);
    const lastTimestamp = this.lastTimestampByShipment.get(event.shipment_code);
    if (lastTimestamp !== undefined && timestamp < lastTimestamp) {
      stored.processing_status = "OUT_OF_ORDER";
    } else {
      this.lastTimestampByShipment.set(event.shipment_code, timestamp);
    }
    this.eventsById.set(event.event_id, stored);
    const result: MqttSimulationResult = { mqtt_event: { ...stored } };
    if (stored.processing_status === "PROCESSED" && event.trigger_ingest && event.event_type === "DELAY_ALERT") {
      result.disruption = { po_number: event.po_number, delay_days: event.delay_days ?? 0, reason: event.reason, source_type: "MQTT" };
    }
    return result;
  }
}

export const mqttSimulator = new MqttSimulator();

export function simulateMqttEvent(event: MqttTelemetryEvent): MqttSimulationResult {
  return mqttSimulator.simulate(event);
}

export function getMqttEvents(limit?: number): StoredMqttEvent[] {
  return mqttSimulator.listEvents(limit);
>>>>>>> 125e16a (checkpoint 1 - T4 and T5)
}
