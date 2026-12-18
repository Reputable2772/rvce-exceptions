import type { DbAdapter } from "../db/client.js";
import { ApiError } from "../schemas/common.js";
import type { DemandForecastResponse } from "../schemas/planning.js";

const DAY_MS = 24 * 60 * 60 * 1000;

function parseIsoDate(value: string): Date {
  return new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
}

function toIsoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function addDays(value: string, days: number): string {
  return toIsoDate(new Date(parseIsoDate(value).getTime() + days * DAY_MS));
}

function startOfIsoWeek(value: Date): string {
  const day = value.getUTCDay(); // 0 = Sunday
  const diff = day === 0 ? -6 : 1 - day;
  return toIsoDate(new Date(value.getTime() + diff * DAY_MS));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function round(value: number): number {
  return Math.round(value);
}

function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((parseIsoDate(toIso).getTime() - parseIsoDate(fromIso).getTime()) / DAY_MS);
}

export interface WeeklyDemandObservation {
  week_start: string;
  quantity: number;
}

export interface CommittedOrderObservation {
  order_number: string;
  quantity: number;
  delivery_deadline: string;
}

export function buildCommittedWeeklyDemand(
  orders: readonly CommittedOrderObservation[],
  startWeek: string,
  weeks: number,
): number[] {
  const buckets = new Array<number>(weeks).fill(0);
  for (const order of orders) {
    const offsetDays = daysBetween(startWeek, order.delivery_deadline);
    const index = offsetDays < 0 ? 0 : Math.floor(offsetDays / 7);
    if (index >= 0 && index < weeks) {
      buckets[index] += order.quantity;
    }
  }
  return buckets;
}

interface RegressionResult {
  slope: number;
  intercept: number;
  residualStd: number;
  fitted: number[];
}

export function linearRegression(values: readonly number[]): RegressionResult {
  const n = values.length;
  if (n === 0) {
    return { slope: 0, intercept: 0, residualStd: 0, fitted: [] };
  }
  const meanX = (n - 1) / 2;
  const meanY = values.reduce((sum, value) => sum + value, 0) / n;
  let numerator = 0;
  let denominator = 0;
  for (let i = 0; i < n; i += 1) {
    numerator += (i - meanX) * (values[i] - meanY);
    denominator += (i - meanX) ** 2;
  }
  const slope = denominator === 0 ? 0 : numerator / denominator;
  const intercept = meanY - slope * meanX;
  const fitted = values.map((_, i) => intercept + slope * i);
  const variance =
    values.reduce((sum, value, i) => sum + (value - fitted[i]) ** 2, 0) / n;
  return { slope, intercept, residualStd: Math.sqrt(variance), fitted };
}

export async function forecastDemand(
  db: DbAdapter,
  params: { sku: string; warehouseCode: string; horizonDays: number },
): Promise<DemandForecastResponse> {
  const product = await db.get<{ id: string; sku: string; name: string }>(
    "SELECT id, sku, name FROM products WHERE sku = ?",
    [params.sku],
  );
  if (!product) {
    throw new ApiError(404, "NOT_FOUND", `Product ${params.sku} not found`);
  }
  const warehouse = await db.get<{ id: string; code: string; name: string }>(
    "SELECT id, code, name FROM warehouses WHERE code = ?",
    [params.warehouseCode],
  );
  if (!warehouse) {
    throw new ApiError(404, "NOT_FOUND", `Warehouse ${params.warehouseCode} not found`);
  }

  const horizonDays = params.horizonDays;
  const weeks = Math.max(1, Math.ceil(horizonDays / 7));

  const historyRows = await db.all<{ week_start: string; quantity: number }>(
    `SELECT week_start, quantity FROM demand_history
     WHERE warehouse_id = ? AND product_id = ?
     ORDER BY week_start ASC`,
    [warehouse.id, product.id],
  );
  const history: WeeklyDemandObservation[] = historyRows.map((row) => ({
    week_start: String(row.week_start).slice(0, 10),
    quantity: Number(row.quantity),
  }));

  const orderRows = await db.all<{
    order_number: string;
    quantity: number;
    delivery_deadline: string;
  }>(
    `SELECT co.order_number, coi.quantity, co.delivery_deadline
     FROM customer_orders co
     JOIN customer_order_items coi ON coi.order_id = co.id
     WHERE co.warehouse_id = ? AND coi.product_id = ? AND co.status NOT IN ('PROTECTED', 'FULFILLED')
     ORDER BY co.delivery_deadline ASC`,
    [warehouse.id, product.id],
  );
  const openOrders: CommittedOrderObservation[] = orderRows.map((row) => ({
    order_number: row.order_number,
    quantity: Math.max(0, Number(row.quantity)),
    delivery_deadline: String(row.delivery_deadline).slice(0, 10),
  }));

  const currentWeek = startOfIsoWeek(new Date());
  const lastHistoryWeek = history.length > 0 ? history[history.length - 1].week_start : currentWeek;
  const startWeek =
    lastHistoryWeek >= currentWeek ? lastHistoryWeek : currentWeek;

  const committedWeekly = buildCommittedWeeklyDemand(openOrders, startWeek, weeks);
  const committedUnits = committedWeekly.reduce((sum, value) => sum + value, 0);

  let values = history.map((point) => point.quantity);
  let method: DemandForecastResponse["method"] = "WEIGHTED_TREND_ENSEMBLE_V1";
  const drivers: string[] = [];

  if (values.length < 3) {
    // Fallback: spread open-order demand across the horizon.
    method = "ORDER_BACKLOG_FALLBACK_V1";
    const totalOpen = openOrders.reduce((sum, order) => sum + order.quantity, 0);
    const weekly = totalOpen > 0 ? totalOpen / weeks : 0;
    values = new Array(Math.max(3, weeks)).fill(weekly);
    drivers.push("Insufficient demand history; using open-order backlog fallback");
  } else {
    drivers.push(`${values.length} weeks of observed demand history`);
  }

  const regression = linearRegression(values);
  const latest = values[values.length - 1];
  const lastFour = values.slice(-4);
  const lastFourMean = lastFour.reduce((sum, value) => sum + value, 0) / lastFour.length;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;

  const points = Array.from({ length: weeks }, (_, index) => {
    const regressionProjection =
      regression.intercept + regression.slope * (values.length - 1 + index);
    const blended =
      0.5 * latest + 0.3 * lastFourMean + 0.2 * regressionProjection;
    const liveLift = history.length >= 3 ? committedWeekly[index] * 0.25 : 0;
    const prediction = Math.max(
      0,
      round(Math.max(blended + liveLift, committedWeekly[index])),
    );
    const spread = 1.28 * Math.max(regression.residualStd, prediction * 0.05);

    return {
      week_start: addDays(startWeek, index * 7),
      predicted_units: prediction,
      lower_bound_units: Math.max(0, round(prediction - spread)),
      upper_bound_units: round(prediction + spread),
    };
  });

  const forecastTotal = points.reduce((sum, point) => sum + point.predicted_units, 0);
  const trendDirection =
    regression.slope > 2 ? "RISING" : regression.slope < -2 ? "FALLING" : "STABLE";
  const changePct = mean > 0 ? (regression.slope * (values.length - 1) * 100) / mean : 0;
  const cv = mean > 0 ? regression.residualStd / mean : 1;
  const confidence = clamp(
    0.3,
    0.97,
    1 - cv * 0.35 + Math.min(0.08, values.length * 0.005),
  );

  if (trendDirection === "RISING") {
    drivers.push(
      `Positive linear trend (+${regression.slope.toFixed(1)} units/week)`,
    );
  } else if (trendDirection === "FALLING") {
    drivers.push(
      `Negative linear trend (${regression.slope.toFixed(1)} units/week)`,
    );
  } else {
    drivers.push("Demand trend is stable over the observed window");
  }
  if (committedUnits > 0) {
    drivers.push(`Committed customer orders contribute ${committedUnits} units`);
  }

  return {
    generated_at: new Date().toISOString(),
    sku: product.sku,
    product_name: product.name,
    warehouse_code: warehouse.code,
    warehouse_name: warehouse.name,
    horizon_days: horizonDays,
    granularity: "WEEK",
    method,
    confidence: Number(confidence.toFixed(4)),
    history_weeks: history.length,
    trend: {
      direction: trendDirection,
      slope_units_per_week: Number(regression.slope.toFixed(2)),
      change_pct: Number(changePct.toFixed(2)),
    },
    summary: {
      forecast_total_units: forecastTotal,
      avg_weekly_units: Number((forecastTotal / weeks).toFixed(2)),
      committed_orders_units: committedUnits,
      forecast_vs_committed_delta: forecastTotal - committedUnits,
    },
    points,
    drivers,
  };
}

export const forecastDateHelpers = { addDays, daysBetween };
