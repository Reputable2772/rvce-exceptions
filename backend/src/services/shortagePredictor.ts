import { computeAvailableToPromise, computeInventoryStale, type DbAdapter } from "../db/client.js";
import type {
  ShortagePrediction,
  ShortagePredictionsResponse,
  ShortageRiskLevelSchema,
} from "../schemas/planning.js";
import type { z } from "zod";
import { forecastDateHelpers, forecastDemand } from "./forecastService.js";

const RISK_ORDER: Record<z.infer<typeof ShortageRiskLevelSchema>, number> = {
  NONE: 0,
  LOW: 1,
  MEDIUM: 2,
  HIGH: 3,
  CRITICAL: 4,
};

const DEFAULT_LEAD_DAYS = 7;

export function riskRank(level: ShortagePrediction["risk_level"]): number {
  return RISK_ORDER[level];
}

function round(value: number): number {
  return Math.round(value);
}

export interface ShortagePredictorOptions {
  warehouseCode?: string;
  sku?: string;
  horizonDays: number;
  minRisk?: ShortagePrediction["risk_level"];
}

export async function predictShortages(
  db: DbAdapter,
  options: ShortagePredictorOptions,
): Promise<ShortagePredictionsResponse> {
  const horizonDays = options.horizonDays;
  const today = new Date().toISOString().slice(0, 10);
  const horizonEnd = forecastDateHelpers.addDays(today, horizonDays);

  const filters: string[] = [];
  const params: Array<string> = [];
  if (options.warehouseCode) {
    filters.push("w.code = ?");
    params.push(options.warehouseCode);
  }
  if (options.sku) {
    filters.push("p.sku = ?");
    params.push(options.sku);
  }
  const where = filters.length > 0 ? `WHERE ${filters.join(" AND ")}` : "";

  const inventoryRows = await db.all<{
    warehouse_id: string;
    warehouse_code: string;
    warehouse_name: string;
    product_id: string;
    sku: string;
    product_name: string;
    physical_quantity: number;
    reserved_quantity: number;
    safety_buffer_qty: number;
    last_verified_at: string;
    stock_source: string;
    is_stale: number;
  }>(
    `SELECT i.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            i.product_id, p.sku, p.name AS product_name,
            i.physical_quantity, i.reserved_quantity, i.safety_buffer_qty,
            i.last_verified_at, i.stock_source, i.is_stale
     FROM inventory i
     JOIN warehouses w ON w.id = i.warehouse_id
     JOIN products p ON p.id = i.product_id
     ${where}
     ORDER BY w.code ASC, p.sku ASC`,
    params,
  );

  const leadRow = await db.get<{ min_lead_hours: number | null }>(
    "SELECT MIN(expedite_lead_hours) AS min_lead_hours FROM suppliers WHERE expedite_lead_hours IS NOT NULL",
  );
  const leadDays =
    leadRow?.min_lead_hours != null
      ? Math.max(1, Math.ceil(Number(leadRow.min_lead_hours) / 24))
      : DEFAULT_LEAD_DAYS;

  const predictions: ShortagePrediction[] = [];

  for (const row of inventoryRows) {
    const atp = computeAvailableToPromise(row);
    const isStale = computeInventoryStale(row) || row.is_stale === 1;

    const forecast = await forecastDemand(db, {
      sku: row.sku,
      warehouseCode: row.warehouse_code,
      horizonDays,
    });

    const inboundRows = await db.all<{
      po_number: string;
      quantity: number;
      arrival_date: string;
      status: string;
    }>(
      `SELECT po.po_number, poi.quantity,
              COALESCE(po.revised_delivery, po.expected_delivery) AS arrival_date,
              po.status
       FROM purchase_orders po
       JOIN purchase_order_items poi ON poi.po_id = po.id
       WHERE po.dest_warehouse_id = ? AND poi.product_id = ? AND po.status != 'RECEIVED'
       ORDER BY arrival_date ASC`,
      [row.warehouse_id, row.product_id],
    );

    const inbound: Array<{ poNumber: string; quantity: number; arrivalDate: string }> = [];
    for (const inboundRow of inboundRows) {
      const arrivalDate = String(inboundRow.arrival_date).slice(0, 10);
      if (arrivalDate <= horizonEnd) {
        inbound.push({
          poNumber: String(inboundRow.po_number),
          quantity: Number(inboundRow.quantity),
          arrivalDate: arrivalDate < today ? today : arrivalDate,
        });
      }
    }

    const forecastTotal = forecast.summary.forecast_total_units;
    const committedUnits = forecast.summary.committed_orders_units;
    const dailyRate = forecastTotal / horizonDays;
    const weeklyForecast = forecast.points.map((point) => point.predicted_units);

    // Day-by-day projection: inbound arrives before the day's demand is consumed.
    let projected = atp;
    let stockoutDate: string | null = null;
    for (let day = 0; day < horizonDays; day += 1) {
      const date = forecastDateHelpers.addDays(today, day);
      for (const shipment of inbound) {
        if (shipment.arrivalDate === date) {
          projected += shipment.quantity;
        }
      }
      const weekIndex = Math.min(
        weeklyForecast.length - 1,
        Math.floor(day / 7),
      );
      projected -= weeklyForecast[weekIndex] / 7;
      if (projected <= row.safety_buffer_qty && stockoutDate === null) {
        stockoutDate = date;
      }
    }

    const inboundTotal = inbound.reduce((sum, item) => sum + item.quantity, 0);
    const projectedShortage = Math.max(
      0,
      round(row.safety_buffer_qty + forecastTotal - (atp + inboundTotal)),
    );
    const daysToStockout =
      stockoutDate === null
        ? 999
        : Math.max(0, forecastDateHelpers.daysBetween(today, stockoutDate));
    const daysOfSupply =
      dailyRate > 0 ? Number((atp / dailyRate).toFixed(1)) : 999;
    const reorderPoint = round(dailyRate * leadDays + row.safety_buffer_qty);

    let riskLevel: ShortagePrediction["risk_level"] = "NONE";
    if (projectedShortage > 0) {
      if (daysToStockout <= 7 || projectedShortage >= forecastTotal * 0.5) {
        riskLevel = "CRITICAL";
      } else if (daysToStockout <= 14) {
        riskLevel = "HIGH";
      } else if (daysToStockout <= 21) {
        riskLevel = "MEDIUM";
      } else {
        riskLevel = "LOW";
      }
    }

    const drivers: string[] = [];
    if (projectedShortage > 0) {
      drivers.push(
        `ATP ${atp} plus ${inboundTotal} inbound below ${forecastTotal} projected demand + ${row.safety_buffer_qty} safety buffer`,
      );
    } else {
      drivers.push(`ATP ${atp} covers ${forecastTotal} projected demand over ${horizonDays} days`);
    }
    for (const shipment of inbound.slice(0, 3)) {
      drivers.push(
        `Purchase order ${shipment.poNumber} inbound ${shipment.quantity} units on ${shipment.arrivalDate}`,
      );
    }
    if (committedUnits > 0) {
      drivers.push(`Committed customer orders total ${committedUnits} units`);
    }
    if (isStale) {
      drivers.push(
        `Inventory snapshot is stale (${row.stock_source}, last verified ${row.last_verified_at})`,
      );
    }

    predictions.push({
      sku: row.sku,
      product_name: row.product_name,
      warehouse_code: row.warehouse_code,
      warehouse_name: row.warehouse_name,
      risk_level: riskLevel,
      available_to_promise: atp,
      safety_buffer_qty: row.safety_buffer_qty,
      expected_inbound_units: inboundTotal,
      forecast_demand_units: forecastTotal,
      committed_demand_units: committedUnits,
      projected_shortage_units: projectedShortage,
      projected_stockout_date: stockoutDate,
      days_of_supply: daysOfSupply,
      reorder_point_units: reorderPoint,
      confidence: forecast.confidence,
      is_stale: isStale,
      drivers,
    });
  }

  const minRisk = options.minRisk ?? "NONE";
  const filtered = predictions.filter(
    (prediction) => riskRank(prediction.risk_level) >= riskRank(minRisk),
  );

  const riskCounts = { critical: 0, high: 0, medium: 0, low: 0, none: 0 };
  for (const prediction of filtered) {
    switch (prediction.risk_level) {
      case "CRITICAL":
        riskCounts.critical += 1;
        break;
      case "HIGH":
        riskCounts.high += 1;
        break;
      case "MEDIUM":
        riskCounts.medium += 1;
        break;
      case "LOW":
        riskCounts.low += 1;
        break;
      default:
        riskCounts.none += 1;
        break;
    }
  }

  return {
    generated_at: new Date().toISOString(),
    horizon_days: horizonDays,
    risk_counts: riskCounts,
    predictions: filtered,
  };
}
