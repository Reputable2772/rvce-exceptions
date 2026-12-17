import { afterEach, describe, expect, it } from "vitest";
import { createDb, type DbAdapter } from "../src/db/client.js";
import { seedDatabase } from "../src/db/seed.js";
import { ApiError } from "../src/schemas/common.js";
import { listMqttEvents, mqttBus, processMqttTelemetry } from "../src/services/mqttSimulator.js";

describe("T-05 MQTT telemetry simulator reliability", () => {
  let db: DbAdapter | null = null;

  afterEach(async () => {
    if (db) {
      await db.close();
      db = null;
    }
  });

  it("processes valid buffered offline event, deduplicates retries, and flags out-of-order/malformed", async () => {
    db = await createDb(":memory:");
    await seedDatabase(db, { reset: true });

    const observed: string[] = [];
    const listener = (ev: { event_id: string }) => observed.push(ev.event_id);
    mqttBus.on("dunder-mifflin/shipments/SHP-104/telemetry", listener);

    const first = await processMqttTelemetry(db, {
      event_id: "mqtt-shp104-001",
      topic: "dunder-mifflin/shipments/SHP-104/telemetry",
      shipment_code: "SHP-104",
      po_number: "PO-2026-104",
      event_type: "DELAY_ALERT",
      event_source: "SIMULATED",
      event_timestamp: "2026-12-17T12:45:00Z",
      delay_days: 5,
      buffered_offline: true,
      reason: "Erie rail siding delay - buffered 42m during carrier dead-zone",
      trigger_ingest: true,
    });

    expect(first.is_duplicate).toBe(false);
    expect(first.should_trigger_ingest).toBe(true);
    expect(first.mqtt_event.processing_status).toBe("PROCESSED");
    expect(first.mqtt_event.buffered_offline).toBe(true);
    expect(first.mqtt_event.event_source).toBe("SIMULATED");
    expect(observed).toEqual(["mqtt-shp104-001"]);

    // Duplicate retry with same event_id
    const dup = await processMqttTelemetry(db, {
      event_id: "mqtt-shp104-001",
      topic: "dunder-mifflin/shipments/SHP-104/telemetry",
      shipment_code: "SHP-104",
      po_number: "PO-2026-104",
      event_type: "DELAY_ALERT",
      event_source: "SIMULATED",
      event_timestamp: "2026-12-17T12:45:00Z",
      delay_days: 5,
      buffered_offline: true,
      reason: "Retry",
      trigger_ingest: true,
    });
    expect(dup.is_duplicate).toBe(true);
    expect(dup.should_trigger_ingest).toBe(false);
    expect(dup.mqtt_event.processing_status).toBe("DUPLICATE");

    // Out-of-order older timestamp must not regress shipment state
    const older = await processMqttTelemetry(db, {
      event_id: "mqtt-shp104-000-stale",
      topic: "dunder-mifflin/shipments/SHP-104/telemetry",
      shipment_code: "SHP-104",
      po_number: "PO-2026-104",
      event_type: "LOCATION_UPDATE",
      event_source: "EXTERNAL",
      event_timestamp: "2026-12-17T07:00:00Z",
      delay_days: 0,
      buffered_offline: false,
      reason: "Late location ping",
      trigger_ingest: false,
    });
    expect(older.mqtt_event.processing_status).toBe("OUT_OF_ORDER");
    expect(older.mqtt_event.event_source).toBe("EXTERNAL");

    const shipment = await db.get<{ status: string }>(
      "SELECT status FROM shipments WHERE shipment_code = ?",
      ["SHP-104"],
    );
    expect(shipment?.status).toBe("DELAYED");

    // Malformed payload rejected cleanly with MALFORMED_EVENT AND quarantined in mqtt_events + audit_logs
    await expect(
      processMqttTelemetry(db, { topic: "", event_timestamp: "not-a-date" }),
    ).rejects.toMatchObject({ code: "MALFORMED_EVENT" } satisfies Partial<ApiError>);

    const events = await listMqttEvents(db);
    expect(events).toHaveLength(8);
    expect(events.filter((ev) => ev.shipment_code === "SHP-104")).toHaveLength(2);
    const malformedEvents = events.filter((ev) => ev.processing_status === "MALFORMED");
    expect(malformedEvents).toHaveLength(1);
    const auditQuarantine = await db.get<{ cnt: number }>(
      "SELECT COUNT(*) AS cnt FROM audit_logs WHERE action = 'MQTT_MALFORMED_QUARANTINED'",
    );
    expect(auditQuarantine?.cnt).toBe(1);
    mqttBus.off("dunder-mifflin/shipments/SHP-104/telemetry", listener);
  });
});
