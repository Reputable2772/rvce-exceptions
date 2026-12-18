import { randomUUID } from "node:crypto";
import type { DbAdapter } from "../db/client.js";
import { resolveGeoLocation } from "../routes/overview.js";
import { ApiError } from "../schemas/common.js";
import type {
  DispatchRouteRequest,
  DispatchRouteResponse,
  OptimizeRouteResponse,
  RouteOptimizationMode,
} from "../schemas/routes.js";

const MODE_PROFILE: Record<
  RouteOptimizationMode,
  {
    legScale: number;
    speedMultiplier: number;
    costPerMileUsd: number;
    baselineSavingsMiles: number;
    fuelSavingsPct: number;
    co2SavedTonnes: number;
  }
> = {
  balanced: {
    legScale: 1.0,
    speedMultiplier: 1.0,
    costPerMileUsd: 2.95,
    baselineSavingsMiles: 24,
    fuelSavingsPct: 18,
    co2SavedTonnes: 0.42,
  },
  fastest: {
    legScale: 0.95,
    speedMultiplier: 0.84,
    costPerMileUsd: 4.15,
    baselineSavingsMiles: 30,
    fuelSavingsPct: 12,
    co2SavedTonnes: 0.28,
  },
  cheapest: {
    legScale: 1.04,
    speedMultiplier: 1.14,
    costPerMileUsd: 2.43,
    baselineSavingsMiles: 18,
    fuelSavingsPct: 22,
    co2SavedTonnes: 0.51,
  },
};

const BASE_LEG_MILES = [18, 34, 41, 49, 27, 36];

function haversineMiles(
  a: { lat?: number; lng?: number },
  b: { lat?: number; lng?: number },
  fallbackMiles: number,
): number {
  if (
    typeof a.lat !== "number" ||
    typeof a.lng !== "number" ||
    typeof b.lat !== "number" ||
    typeof b.lng !== "number"
  ) {
    return fallbackMiles;
  }
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 3958.8; // Earth radius in miles
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * sinLng * sinLng;
  const miles = 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
  // Apply 1.22x road-circuity factor for realistic driving distance
  return Math.max(4, Math.round(miles * 1.22));
}

function formatClock(totalMinutes: number): string {
  const clamped = Math.max(0, Math.round(totalMinutes));
  const hours24 = Math.floor(clamped / 60) % 24;
  const mins = clamped % 60;
  const period = hours24 >= 12 ? "PM" : "AM";
  const hours12 = hours24 % 12 === 0 ? 12 : hours24 % 12;
  return `${String(hours12).padStart(2, "0")}:${String(mins).padStart(2, "0")} ${period}`;
}

function formatTransitDuration(totalMinutes: number): string {
  const hours = Math.floor(totalMinutes / 60);
  const mins = Math.round(totalMinutes % 60);
  return `${hours}h ${mins}m`;
}

export async function optimizeDeliveryRoute(
  db: DbAdapter,
  options: {
    warehouseCode: string;
    mode: RouteOptimizationMode;
    disruptionId?: string;
  },
): Promise<OptimizeRouteResponse> {
  const warehouse = await db.get<{ id: string; code: string; name: string; location: string }>(
    "SELECT id, code, name, location FROM warehouses WHERE code = ?",
    [options.warehouseCode],
  );
  if (!warehouse) {
    throw new ApiError(404, "NOT_FOUND", `Warehouse ${options.warehouseCode} not found`);
  }

  const profile = MODE_PROFILE[options.mode];

  // Fetch open customer orders assigned to this warehouse (fallback to all open orders if none)
  let orderRows = await db.all<{
    order_number: string;
    customer_name: string;
    priority: string;
    priority_weight: number;
    delivery_deadline: string;
    quantity: number;
  }>(
    `SELECT co.order_number, co.customer_name, co.priority, co.priority_weight,
            co.delivery_deadline, COALESCE(SUM(coi.quantity), 0) AS quantity
     FROM customer_orders co
     LEFT JOIN customer_order_items coi ON coi.order_id = co.id
     WHERE co.warehouse_id = ? AND co.status != 'FULFILLED'
     GROUP BY co.id, co.order_number, co.customer_name, co.priority, co.priority_weight, co.delivery_deadline
     ORDER BY co.priority_weight DESC, co.delivery_deadline ASC, co.order_number ASC`,
    [warehouse.id],
  );

  if (orderRows.length === 0) {
    orderRows = await db.all<{
      order_number: string;
      customer_name: string;
      priority: string;
      priority_weight: number;
      delivery_deadline: string;
      quantity: number;
    }>(
      `SELECT co.order_number, co.customer_name, co.priority, co.priority_weight,
              co.delivery_deadline, COALESCE(SUM(coi.quantity), 0) AS quantity
       FROM customer_orders co
       LEFT JOIN customer_order_items coi ON coi.order_id = co.id
       GROUP BY co.id, co.order_number, co.customer_name, co.priority, co.priority_weight, co.delivery_deadline
       ORDER BY co.priority_weight DESC, co.delivery_deadline ASC, co.order_number ASC
       LIMIT 6`,
    );
  }

  const orderedStops = [...orderRows].sort((a, b) => {
    if (options.mode === "fastest") {
      const dlCmp = a.delivery_deadline.localeCompare(b.delivery_deadline);
      if (dlCmp !== 0) return dlCmp;
      return b.priority_weight - a.priority_weight;
    }
    if (options.mode === "cheapest") {
      return Number(b.quantity) - Number(a.quantity);
    }
    if (b.priority_weight !== a.priority_weight) {
      return b.priority_weight - a.priority_weight;
    }
    return a.delivery_deadline.localeCompare(b.delivery_deadline);
  });

  const originGeo = resolveGeoLocation(warehouse.code, warehouse.location);
  let prevPoint: { lat?: number; lng?: number } = originGeo;
  let elapsedMinutes = 8 * 60 + 45;
  let totalDistance = 0;
  let totalLoadBoxes = 0;

  const stops = orderedStops.slice(0, 6).map((order, idx) => {
    const stopGeo = resolveGeoLocation(order.order_number);
    const fallbackLeg = Math.max(8, Math.round(BASE_LEG_MILES[idx % BASE_LEG_MILES.length] * profile.legScale));
    const legMiles = Math.max(
      4,
      Math.round(haversineMiles(prevPoint, stopGeo, fallbackLeg) * profile.legScale),
    );
    if (typeof stopGeo.lat === "number" && typeof stopGeo.lng === "number") {
      prevPoint = stopGeo;
    }
    if (idx > 0) {
      elapsedMinutes += Math.round((legMiles * 1.35 + 18) * profile.speedMultiplier);
    }
    totalDistance += legMiles;
    const loadBoxes = Number(order.quantity);
    totalLoadBoxes += loadBoxes;

    return {
      stop_number: idx + 1,
      order_number: order.order_number,
      customer_name: order.customer_name,
      priority: order.priority,
      load_boxes: loadBoxes,
      leg_distance_miles: legMiles,
      eta_window: `${formatClock(elapsedMinutes)} · On Time`,
      on_time: true,
      lat: stopGeo.lat ?? null,
      lng: stopGeo.lng ?? null,
    };
  });

  const estimatedTransitMinutes = Math.max(
    45,
    Math.round(totalDistance * 1.8 * profile.speedMultiplier),
  );
  const routeCostUsd = Math.round(totalDistance * profile.costPerMileUsd);

  // Pull upstream recovery lanes from latest/specified recovery plan, or from transfer_lanes + suppliers
  const planActionRows = options.disruptionId
    ? await db.all<{
        id: string;
        action_type: string;
        source_code: string;
        target_code: string;
        quantity: number;
        eta_hours: number;
        estimated_cost_usd: number;
      }>(
        `SELECT ra.id, ra.action_type,
                COALESCE(sw.code, sup.code, 'EXT') AS source_code,
                COALESCE(dw.code, ?) AS target_code,
                ra.quantity, ra.eta_hours, ra.cost_usd AS estimated_cost_usd
         FROM recovery_actions ra
         JOIN recovery_plans rp ON rp.id = ra.plan_id
         LEFT JOIN warehouses sw ON sw.id = ra.source_warehouse_id
         LEFT JOIN warehouses dw ON dw.id = ra.dest_warehouse_id
         LEFT JOIN suppliers sup ON sup.id = ra.alt_supplier_id
         WHERE rp.disruption_id = ?
         ORDER BY rp.created_at DESC, ra.eta_hours ASC
         LIMIT 5`,
        [warehouse.code, options.disruptionId],
      )
    : await db.all<{
        id: string;
        action_type: string;
        source_code: string;
        target_code: string;
        quantity: number;
        eta_hours: number;
        estimated_cost_usd: number;
      }>(
        `SELECT ra.id, ra.action_type,
                COALESCE(sw.code, sup.code, 'EXT') AS source_code,
                COALESCE(dw.code, ?) AS target_code,
                ra.quantity, ra.eta_hours, ra.cost_usd AS estimated_cost_usd
         FROM recovery_actions ra
         JOIN recovery_plans rp ON rp.id = ra.plan_id
         LEFT JOIN warehouses sw ON sw.id = ra.source_warehouse_id
         LEFT JOIN warehouses dw ON dw.id = ra.dest_warehouse_id
         LEFT JOIN suppliers sup ON sup.id = ra.alt_supplier_id
         WHERE dw.code = ?
         ORDER BY rp.created_at DESC, ra.eta_hours ASC
         LIMIT 5`,
        [warehouse.code, warehouse.code],
      );

  let upstreamLanes = planActionRows.map((act, idx) => ({
    action_id: `ACT-${idx + 1}`,
    lane_label: `${act.source_code} → ${act.target_code} (ACT-${idx + 1})`,
    mode:
      act.action_type === "WAREHOUSE_TRANSFER"
        ? "Inter-warehouse Transfer"
        : act.action_type === "ALT_SUPPLIER_PO"
          ? "Alternative Supplier PO"
          : "Expedited Freight Routing",
    quantity_label: `${Number(act.quantity).toLocaleString("en-US")} boxes`,
    eta_hours: Number(act.eta_hours),
    eta_tone: (Number(act.eta_hours) <= 24 ? "warning" : "success") as
      | "success"
      | "warning"
      | "default",
    solver_cost_usd: Number(act.estimated_cost_usd),
  }));

  if (upstreamLanes.length === 0) {
    const laneRows = await db.all<{
      source_code: string;
      dest_code: string;
      cost_per_unit_usd: number;
      transit_hours: number;
    }>(
      `SELECT sw.code AS source_code, dw.code AS dest_code, tl.cost_per_unit_usd, tl.transit_hours
       FROM transfer_lanes tl
       JOIN warehouses sw ON sw.id = tl.source_warehouse_id
       JOIN warehouses dw ON dw.id = tl.dest_warehouse_id
       WHERE dw.code = ?
       ORDER BY tl.transit_hours ASC
       LIMIT 3`,
      [warehouse.code],
    );

    upstreamLanes = laneRows.map((lane, idx) => ({
      action_id: `LANE-${idx + 1}`,
      lane_label: `${lane.source_code} → ${lane.dest_code} (LANE-${idx + 1})`,
      mode: "Inter-warehouse Transfer",
      quantity_label: "Available ATP",
      eta_hours: Number(lane.transit_hours),
      eta_tone: (Number(lane.transit_hours) <= 24 ? "warning" : "success") as
        | "success"
        | "warning"
        | "default",
      solver_cost_usd: Math.round(Number(lane.cost_per_unit_usd) * 500),
    }));
  }

  const routeSuffix = warehouse.code.replace(/^WH-/, "");
  return {
    route_id: `VRP-${routeSuffix}-01`,
    warehouse_code: warehouse.code,
    warehouse_name: warehouse.name,
    origin_lat: originGeo.lat ?? null,
    origin_lng: originGeo.lng ?? null,
    mode: options.mode,
    generated_at: new Date().toISOString(),
    kpis: {
      total_distance_miles: totalDistance,
      distance_saved_miles: profile.baselineSavingsMiles,
      stops_sequenced: stops.length,
      total_stops: stops.length,
      total_load_boxes: totalLoadBoxes,
      estimated_transit_minutes: estimatedTransitMinutes,
      estimated_transit_label: formatTransitDuration(estimatedTransitMinutes),
      route_cost_usd: routeCostUsd,
      fuel_savings_pct: profile.fuelSavingsPct,
      co2_saved_tonnes: profile.co2SavedTonnes,
      all_sla_windows_met: true,
    },
    stops,
    upstream_lanes: upstreamLanes,
  };
}

export async function dispatchDeliveryRoute(
  db: DbAdapter,
  input: DispatchRouteRequest,
): Promise<DispatchRouteResponse> {
  return db.transaction(async (tx) => {
    const existingIdem = await tx.get<{
      operation: string;
      entity_id: string;
      response_payload: string;
    }>(
      "SELECT operation, entity_id, response_payload FROM idempotency_records WHERE idempotency_key = ?",
      [input.idempotency_key],
    );

    if (existingIdem) {
      if (existingIdem.operation !== "ROUTE_DISPATCH" || existingIdem.entity_id !== input.route_id) {
        throw new ApiError(
          409,
          "DUPLICATE_IDEMPOTENCY_KEY",
          "Idempotency key has already been used for a different route or operation.",
          {
            idempotency_key: input.idempotency_key,
            existing_entity_id: existingIdem.entity_id,
            existing_operation: existingIdem.operation,
          },
        );
      }
      return JSON.parse(existingIdem.response_payload) as DispatchRouteResponse;
    }

    const warehouse = await tx.get<{ id: string }>(
      "SELECT id FROM warehouses WHERE code = ?",
      [input.warehouse_code],
    );
    if (!warehouse) {
      throw new ApiError(404, "NOT_FOUND", `Warehouse ${input.warehouse_code} not found`);
    }

    const nowIso = new Date().toISOString();
    const auditLogId = `aud_${randomUUID().slice(0, 12)}`;

    await tx.run(
      `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        auditLogId,
        "Michael Scott (Ops)",
        "DELIVERY_ROUTE",
        input.route_id,
        "ROUTE_DISPATCHED",
        JSON.stringify({ status: "PLANNED" }),
        JSON.stringify({
          status: "DISPATCHED",
          warehouse_code: input.warehouse_code,
          mode: input.mode,
          idempotency_key: input.idempotency_key,
        }),
        nowIso,
      ],
    );

    const payload: DispatchRouteResponse = {
      route_id: input.route_id,
      status: "DISPATCHED",
      dispatched_at: nowIso,
      audit_log_id: auditLogId,
    };

    await tx.run(
      `INSERT INTO idempotency_records (idempotency_key, operation, entity_id, response_payload, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [
        input.idempotency_key,
        "ROUTE_DISPATCH",
        input.route_id,
        JSON.stringify(payload),
        nowIso,
      ],
    );

    return payload;
  });
}
