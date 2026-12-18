import type { DbAdapter } from "../db/client.js";
import { ApiError } from "../schemas/common.js";
import type {
  TrackedShipment,
  TrackingDetailResponse,
  TrackingLatestEventSchema,
  TrackingListResponse,
  TrackingTimelineEvent,
} from "../schemas/planning.js";
import type { z } from "zod";
import { resolveGeoLocation } from "../routes/overview.js";
import { forecastDateHelpers } from "./forecastService.js";

type TrackingLatestEvent = z.infer<typeof TrackingLatestEventSchema>;

interface ShipmentRow extends Record<string, unknown> {
  shipment_code: string;
  direction?: "INBOUND" | "OUTBOUND";
  po_number: string;
  supplier_code: string | null;
  supplier_name: string | null;
  supplier_location?: string | null;
  customer_name?: string | null;
  order_location?: string | null;
  carrier: string;
  warehouse_code: string;
  warehouse_name: string;
  warehouse_location: string;
  status: string;
  last_event_at: string | null;
  expected_arrival: string;
  revised_delivery: string | null;
  buffered_offline: number;
}

const TELEMETRY_MODE_NOTE =
  "Simulated MQTT telemetry stream; external carrier integration is a separate enhancement.";

interface MqttEventRow extends Record<string, unknown> {
  event_id: string;
  shipment_code: string;
  event_type: string;
  event_source: string;
  event_timestamp: string;
  delay_days: number;
  buffered_offline: number;
  processing_status: string;
  reason: string;
  received_at: string;
}

const PROGRESS_BY_STATUS: Record<string, number> = {
  DISPATCHED: 40,
  IN_TRANSIT: 60,
  DELAYED: 35,
  ARRIVED: 100,
};

function compareTimestamps(a: string, b: string): number {
  return Date.parse(a) - Date.parse(b);
}

function eventHealthAffectsShipment(event: MqttEventRow): boolean {
  return (
    event.processing_status === "PROCESSED" &&
    (event.event_type === "DELAY_ALERT" || Number(event.delay_days) > 0)
  );
}

function buildTrackedShipment(
  shipment: ShipmentRow,
  product: { sku: string | null; quantity: number },
  events: MqttEventRow[],
): TrackedShipment {
  const sorted = [...events].sort((a, b) => compareTimestamps(a.event_timestamp, b.event_timestamp));
  const latest = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const delayEvents = sorted.filter(eventHealthAffectsShipment);
  const processedDelay = delayEvents.reduce(
    (max, event) => Math.max(max, Number(event.delay_days)),
    0,
  );
  const latestDelayEvent =
    delayEvents.length > 0 ? delayEvents[delayEvents.length - 1] : null;

  const today = new Date().toISOString().slice(0, 10);
  const arrivalInDays = forecastDateHelpers.daysBetween(today, shipment.expected_arrival);

  let health: TrackedShipment["health"];
  if (shipment.status === "ARRIVED") {
    health = "ARRIVED";
  } else if (
    processedDelay > 0 ||
    shipment.status === "DELAYED" ||
    Boolean(shipment.revised_delivery && shipment.revised_delivery > shipment.expected_arrival)
  ) {
    health = "DELAYED";
  } else if (arrivalInDays >= 0 && arrivalInDays <= 3) {
    health = "AT_RISK";
  } else {
    health = "ON_TRACK";
  }

  const poDelayDays =
    shipment.revised_delivery && shipment.revised_delivery > shipment.expected_arrival
      ? Math.max(0, forecastDateHelpers.daysBetween(shipment.expected_arrival, shipment.revised_delivery))
      : 0;
  const delayDays = Math.max(
    processedDelay,
    poDelayDays,
    latest?.processing_status === "PROCESSED" ? Number(latest.delay_days) : 0,
  );
  const revisedArrival =
    shipment.revised_delivery ??
    (delayDays > 0
      ? forecastDateHelpers.addDays(shipment.expected_arrival, delayDays)
      : null);

  const isOutbound = shipment.direction === "OUTBOUND";
  const whGeo = resolveGeoLocation(shipment.warehouse_code, shipment.warehouse_location);
  const supGeo = shipment.supplier_code
    ? resolveGeoLocation(shipment.supplier_code, shipment.supplier_location)
    : {};
  const ordGeo = isOutbound
    ? resolveGeoLocation(shipment.po_number, shipment.order_location)
    : {};

  const originGeo = isOutbound ? whGeo : supGeo;
  const destGeo = isOutbound ? ordGeo : whGeo;
  const originCity = originGeo.city;

  const originLabel = isOutbound
    ? `${shipment.warehouse_name} (${shipment.warehouse_location})`
    : shipment.supplier_name
      ? originCity
        ? `${shipment.supplier_name} (${originCity})`
        : shipment.supplier_name
      : originCity ?? "Unknown Origin";
  const destinationLabel = isOutbound
    ? `${shipment.customer_name ?? "Customer Delivery"}${destGeo.city ? ` (${destGeo.city})` : ""}`
    : `${shipment.warehouse_name} (${shipment.warehouse_location})`;

  const movementPings = sorted.filter(
    (e) => e.event_type === "IN_TRANSIT" || e.event_type === "LOCATION_UPDATE",
  ).length;
  const baseProgress = PROGRESS_BY_STATUS[shipment.status] ?? 20;
  const progressPct =
    shipment.status === "ARRIVED"
      ? 100
      : Math.min(95, baseProgress + movementPings * 8);

  const latestEvent: TrackingLatestEvent | null = latest
    ? {
        event_id: latest.event_id,
        event_type: latest.event_type,
        event_source: latest.event_source,
        event_timestamp: latest.event_timestamp,
        processing_status: latest.processing_status,
        delay_days: Number(latest.delay_days),
        buffered_offline: Boolean(latest.buffered_offline),
        reason: latest.reason,
      }
    : null;

  return {
    shipment_code: shipment.shipment_code,
    direction: shipment.direction ?? "INBOUND",
    po_number: shipment.po_number,
    supplier_code: shipment.supplier_code,
    supplier_name: shipment.supplier_name,
    origin_label: originLabel,
    destination_label: destinationLabel,
    origin_lat: originGeo.lat ?? null,
    origin_lng: originGeo.lng ?? null,
    dest_lat: destGeo.lat ?? null,
    dest_lng: destGeo.lng ?? null,
    carrier: shipment.carrier,
    warehouse_code: shipment.warehouse_code,
    sku: product.sku,
    quantity: product.quantity,
    status: shipment.status,
    health,
    expected_arrival: shipment.expected_arrival,
    revised_arrival: revisedArrival,
    last_event_at: shipment.last_event_at,
    delay_days: delayDays,
    active_delay_alerts: delayEvents.length,
    latest_delay_reason: latestDelayEvent?.reason || null,
    event_source: latest?.event_source ?? "SIMULATED",
    telemetry_mode_note: TELEMETRY_MODE_NOTE,
    buffered_offline: Boolean(shipment.buffered_offline),
    progress_pct: progressPct,
    telemetry_events_count: sorted.length,
    latest_event: latestEvent,
  };
}

async function loadShipmentContext(db: DbAdapter): Promise<{
  shipments: ShipmentRow[];
  productsByPo: Map<string, { sku: string | null; quantity: number }>;
  eventsByShipment: Map<string, MqttEventRow[]>;
}> {
  const inboundShipments = await db.all<ShipmentRow>(
    `SELECT s.shipment_code, 'INBOUND' AS direction, po.po_number, sup.code AS supplier_code,
            sup.name AS supplier_name, sup.location AS supplier_location, NULL AS customer_name, NULL AS order_location, s.carrier, dw.code AS warehouse_code,
            dw.name AS warehouse_name, dw.location AS warehouse_location,
            s.status, s.last_event_at, s.expected_arrival, po.revised_delivery, s.buffered_offline
     FROM shipments s
     JOIN purchase_orders po ON po.id = s.po_id
     LEFT JOIN suppliers sup ON sup.id = po.supplier_id
     JOIN warehouses dw ON dw.id = po.dest_warehouse_id
     ORDER BY s.shipment_code ASC`,
  );

  const outboundShipments = await db.all<ShipmentRow>(
    `SELECT cs.shipment_code, 'OUTBOUND' AS direction, co.order_number AS po_number, dw.code AS supplier_code,
            co.customer_name AS supplier_name, dw.location AS supplier_location, co.customer_name AS customer_name, co.delivery_location AS order_location, cs.carrier, dw.code AS warehouse_code,
            dw.name AS warehouse_name, dw.location AS warehouse_location,
            cs.status, cs.last_event_at, cs.expected_arrival, NULL AS revised_delivery, 0 AS buffered_offline
     FROM customer_shipments cs
     JOIN customer_orders co ON co.id = cs.order_id
     JOIN warehouses dw ON dw.id = co.warehouse_id
     ORDER BY cs.shipment_code ASC`,
  );

  const shipments = [...inboundShipments, ...outboundShipments];

  const itemRows = await db.all<{
    po_number: string;
    sku: string;
    quantity: number;
  }>(
    `SELECT po.po_number, p.sku, SUM(poi.quantity) AS quantity
     FROM purchase_order_items poi
     JOIN purchase_orders po ON po.id = poi.po_id
     JOIN products p ON p.id = poi.product_id
     GROUP BY po.po_number, p.sku
     UNION ALL
     SELECT co.order_number AS po_number, p.sku, SUM(coi.quantity) AS quantity
     FROM customer_order_items coi
     JOIN customer_orders co ON co.id = coi.order_id
     JOIN products p ON p.id = coi.product_id
     GROUP BY co.order_number, p.sku
     ORDER BY po_number ASC, sku ASC`,
  );
  const productsByPo = new Map<string, { sku: string | null; quantity: number }>();
  for (const row of itemRows) {
    const existing = productsByPo.get(row.po_number);
    if (existing) {
      existing.quantity += Number(row.quantity);
    } else {
      productsByPo.set(row.po_number, {
        sku: row.sku,
        quantity: Number(row.quantity),
      });
    }
  }

  const eventRows = await db.all<MqttEventRow>(
    `SELECT event_id, shipment_code, event_type, event_source, event_timestamp,
            delay_days, buffered_offline, processing_status, reason, received_at
     FROM mqtt_events
     ORDER BY event_timestamp ASC, received_at ASC`,
  );
  const eventsByShipment = new Map<string, MqttEventRow[]>();
  for (const row of eventRows) {
    const list = eventsByShipment.get(row.shipment_code) ?? [];
    list.push(row);
    eventsByShipment.set(row.shipment_code, list);
  }

  return { shipments, productsByPo, eventsByShipment };
}

export async function listTrackedShipments(
  db: DbAdapter,
  options: {
    status?: string;
    carrier?: string;
    delayedOnly?: boolean;
    revisedEtaOnly?: boolean;
    limit?: number;
  } = {},
): Promise<TrackingListResponse> {
  const { shipments, productsByPo, eventsByShipment } = await loadShipmentContext(db);

  let tracked = shipments.map((shipment) =>
    buildTrackedShipment(
      shipment,
      productsByPo.get(shipment.po_number) ?? { sku: null, quantity: 0 },
      eventsByShipment.get(shipment.shipment_code) ?? [],
    ),
  );

  if (options.status) {
    const wanted = options.status.toUpperCase();
    tracked = tracked.filter((shipment) => shipment.status === wanted);
  }
  if (options.carrier) {
    const wanted = options.carrier.toLowerCase();
    tracked = tracked.filter((shipment) =>
      shipment.carrier.toLowerCase().includes(wanted),
    );
  }
  if (options.delayedOnly) {
    tracked = tracked.filter(
      (shipment) => shipment.delay_days > 0 || shipment.health === "DELAYED",
    );
  }
  if (options.revisedEtaOnly) {
    tracked = tracked.filter(
      (shipment) => shipment.revised_arrival !== null || shipment.delay_days > 0,
    );
  }
  tracked = tracked.slice(0, options.limit ?? 50);

  const summary = {
    total: tracked.length,
    dispatched: tracked.filter((shipment) => shipment.status === "DISPATCHED").length,
    in_transit: tracked.filter((shipment) => shipment.status === "IN_TRANSIT").length,
    delayed: tracked.filter((shipment) => shipment.status === "DELAYED").length,
    arrived: tracked.filter((shipment) => shipment.status === "ARRIVED").length,
    at_risk: tracked.filter((shipment) => shipment.health === "AT_RISK").length,
  };

  return {
    generated_at: new Date().toISOString(),
    summary,
    shipments: tracked,
  };
}

export async function getTrackedShipment(
  db: DbAdapter,
  shipmentCode: string,
): Promise<TrackingDetailResponse> {
  const { shipments, productsByPo, eventsByShipment } = await loadShipmentContext(db);
  const shipment = shipments.find((row) => row.shipment_code === shipmentCode);
  if (!shipment) {
    throw new ApiError(404, "NOT_FOUND", `Shipment ${shipmentCode} not found`);
  }

  const events = eventsByShipment.get(shipmentCode) ?? [];
  const timeline: TrackingTimelineEvent[] = [...events]
    .sort((a, b) => compareTimestamps(a.event_timestamp, b.event_timestamp))
    .map((event) => ({
      event_id: event.event_id,
      event_type: event.event_type,
      event_source: event.event_source,
      event_timestamp: event.event_timestamp,
      received_at: event.received_at,
      processing_status: event.processing_status,
      delay_days: Number(event.delay_days),
      buffered_offline: Boolean(event.buffered_offline),
      reason: event.reason,
    }));

  return {
    shipment: buildTrackedShipment(
      shipment,
      productsByPo.get(shipment.po_number) ?? { sku: null, quantity: 0 },
      events,
    ),
    timeline,
  };
}
