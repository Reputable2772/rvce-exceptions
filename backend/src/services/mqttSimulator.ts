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

async function quarantineMalformedEvent(
  db: DbAdapter,
  rawPayload: unknown,
  detailReason: string,
): Promise<void> {
  try {
    const obj =
      rawPayload && typeof rawPayload === "object" && !Array.isArray(rawPayload)
        ? (rawPayload as Record<string, unknown>)
        : {};
    const receivedAt = new Date().toISOString();
    const id = `mqt_${randomUUID().slice(0, 10)}`;
    const candidateEventId =
      typeof obj.event_id === "string" && obj.event_id.trim().length > 0
        ? obj.event_id.trim()
        : `malformed-${randomUUID().slice(0, 8)}`;
    const existing = await db.get<{ id: string }>(
      "SELECT id FROM mqtt_events WHERE event_id = ?",
      [candidateEventId],
    );
    const eventId = existing
      ? `${candidateEventId}-malformed-${randomUUID().slice(0, 6)}`
      : candidateEventId;

    const topic =
      typeof obj.topic === "string" && obj.topic.trim().length > 0
        ? obj.topic.trim()
        : "dunder-mifflin/shipments/malformed";
    const shipmentCode =
      typeof obj.shipment_code === "string" && obj.shipment_code.trim().length > 0
        ? obj.shipment_code.trim()
        : "UNKNOWN";
    const poNumber =
      typeof obj.po_number === "string" && obj.po_number.trim().length > 0
        ? obj.po_number.trim()
        : "UNKNOWN";
    const eventType =
      typeof obj.event_type === "string" && obj.event_type.trim().length > 0
        ? obj.event_type.trim()
        : "MALFORMED";
    const eventSource =
      obj.event_source === "EXTERNAL" ? "EXTERNAL" : "SIMULATED";
    const eventTimestamp =
      typeof obj.event_timestamp === "string" && !Number.isNaN(Date.parse(obj.event_timestamp))
        ? obj.event_timestamp
        : receivedAt;

    await db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO mqtt_events (
          id, event_id, topic, shipment_code, po_number, event_type,
          event_source, event_timestamp, delay_days, buffered_offline,
          processing_status, reason, received_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          id,
          eventId,
          topic,
          shipmentCode,
          poNumber,
          eventType,
          eventSource,
          eventTimestamp,
          0,
          0,
          "MALFORMED",
          detailReason,
          receivedAt,
        ],
      );
      await tx.run(
        `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `aud_${randomUUID().slice(0, 10)}`,
          "mqtt-simulator",
          "mqtt_event",
          id,
          "MQTT_MALFORMED_QUARANTINED",
          null,
          JSON.stringify({ event_id: eventId, reason: detailReason }),
          receivedAt,
        ],
      );
    });
  } catch {
    // Quarantine logging must never crash or mask 422 MALFORMED_EVENT.
  }
}

export async function processMqttTelemetry(
  db: DbAdapter,
  rawPayload: unknown,
): Promise<ProcessMqttResult> {
  const parsed = MqttSimulateRequestSchema.safeParse(rawPayload);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    await quarantineMalformedEvent(db, rawPayload, issues.join("; ") || "Schema validation failed");
    throw new ApiError(422, "MALFORMED_EVENT", "Malformed MQTT telemetry payload", {
      issues,
    });
  }

  const req = parsed.data;
  const eventMs = Date.parse(req.event_timestamp);
  if (Number.isNaN(eventMs)) {
    await quarantineMalformedEvent(db, rawPayload, `Invalid ISO-8601 event_timestamp: ${req.event_timestamp}`);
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
}
