<<<<<<< HEAD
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

    // Malformed payload rejected cleanly with MALFORMED_EVENT
    await expect(
      processMqttTelemetry(db, { topic: "", event_timestamp: "not-a-date" }),
    ).rejects.toMatchObject({ code: "MALFORMED_EVENT" } satisfies Partial<ApiError>);

    const events = await listMqttEvents(db);
    expect(events).toHaveLength(2);
    mqttBus.off("dunder-mifflin/shipments/SHP-104/telemetry", listener);
=======
import { describe, expect, it } from "vitest";
import { MqttSimulator, type MqttTelemetryEvent } from "../src/services/mqttSimulator.js";

function event(overrides: Partial<MqttTelemetryEvent> = {}): MqttTelemetryEvent {
  return {
    event_id: "evt-1", topic: "dunder-mifflin/shipments/SHP-104/telemetry", shipment_code: "SHP-104",
    po_number: "PO-2026-104", event_type: "DELAY_ALERT", event_source: "SIMULATED",
    event_timestamp: "2026-12-17T12:45:00Z", delay_days: 5, buffered_offline: false, trigger_ingest: true, ...overrides,
  };
}

describe("in-process MQTT telemetry simulator", () => {
  it("deduplicates event IDs and triggers ingest only for a processed delay event", () => {
    const simulator = new MqttSimulator();
    const first = simulator.simulate(event({ buffered_offline: true }));
    expect(first.mqtt_event.processing_status).toBe("PROCESSED");
    expect(first.mqtt_event.buffered_offline).toBe(true);
    expect(first.disruption?.source_type).toBe("MQTT");
    const duplicate = simulator.simulate(event(), "2026-12-17T12:46:00Z");
    expect(duplicate.mqtt_event.processing_status).toBe("DUPLICATE");
    expect(simulator.listEvents()).toHaveLength(1);
  });

  it("marks older shipment events out of order without advancing shipment time", () => {
    const simulator = new MqttSimulator();
    simulator.simulate(event());
    const older = simulator.simulate(event({ event_id: "evt-old", event_timestamp: "2026-12-17T12:40:00Z" }));
    expect(older.mqtt_event.processing_status).toBe("OUT_OF_ORDER");
    expect(simulator.simulate(event({ event_id: "evt-new", event_timestamp: "2026-12-17T12:50:00Z" })).mqtt_event.processing_status).toBe("PROCESSED");
  });

  it("quarantines malformed events and replays buffered offline telemetry", () => {
    const simulator = new MqttSimulator();
    const malformed = simulator.simulate(event({ event_id: "bad", event_timestamp: "invalid" }));
    expect(malformed.mqtt_event.processing_status).toBe("MALFORMED");
    expect(malformed.mqtt_event.quarantine_reason).toContain("event_timestamp");
    simulator.setOnline(false);
    expect(simulator.simulate(event({ event_id: "offline", buffered_offline: false })).mqtt_event.processing_status).toBe("BUFFERED_OFFLINE");
    expect(simulator.replayBuffered()).toHaveLength(0);
    simulator.setOnline(true);
    const replay = simulator.replayBuffered();
    expect(replay[0].mqtt_event.processing_status).toBe("PROCESSED");
    expect(replay[0].mqtt_event.buffered_offline).toBe(true);
    expect(replay[0].disruption?.source_type).toBe("MQTT");
>>>>>>> 125e16a (checkpoint 1 - T4 and T5)
  });
});
