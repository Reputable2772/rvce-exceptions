import type { DbAdapter } from "../db/client.js";
import type {
  RestockRecommendation,
  RestockRecommendationsResponse,
} from "../schemas/planning.js";
import { forecastDateHelpers } from "./forecastService.js";
import { predictShortages, riskRank } from "./shortagePredictor.js";

export const CO2_KG_PER_UNIT = {
  INTER_WAREHOUSE_TRANSFER: 0.08,
  EXPEDITE_SUPPLIER: 0.35,
  STANDARD_REORDER: 0.12,
} as const;

const DEFAULT_STANDARD_LEAD_HOURS = 72;

interface OptionDraft {
  strategy: RestockRecommendation["strategy"];
  sourceWarehouseCode: string | null;
  supplierCode: string | null;
  supplierName: string | null;
  quantity: number;
  unitCost: number;
  estimatedCost: number;
  leadHours: number;
  transportMode: string;
  co2Kg: number;
  reliability: number;
  rationale: string;
  arrival: string;
  feasibleBeforeStockout: boolean;
  score: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function slug(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

export interface RestockRecommenderOptions {
  warehouseCode?: string;
  sku?: string;
  horizonDays: number;
  budgetCapUsd?: number | null;
  includeNoRisk?: boolean;
  limit?: number;
}

export async function recommendRestock(
  db: DbAdapter,
  options: RestockRecommenderOptions,
): Promise<RestockRecommendationsResponse> {
  const horizonDays = options.horizonDays;
  const today = new Date().toISOString().slice(0, 10);

  // Full SKU-level prediction set so transfer sources outside the requested
  // warehouse still contribute their ATP.
  const predictions = await predictShortages(db, {
    sku: options.sku,
    horizonDays,
  });

  const relevant = predictions.predictions
    .filter((prediction) =>
      options.warehouseCode
        ? prediction.warehouse_code === options.warehouseCode
        : true,
    )
    .filter((prediction) =>
      options.includeNoRisk ? true : prediction.risk_level !== "NONE",
    )
    .sort((a, b) => {
      const riskDelta = riskRank(b.risk_level) - riskRank(a.risk_level);
      if (riskDelta !== 0) return riskDelta;
      return b.projected_shortage_units - a.projected_shortage_units;
    })
    .slice(0, options.limit ?? 10);

  const productRows = await db.all<{ sku: string; unit_cost_usd: number }>(
    "SELECT sku, unit_cost_usd FROM products",
  );
  const unitCostBySku = new Map(
    productRows.map((row) => [row.sku, Number(row.unit_cost_usd)]),
  );

  const supplierRows = await db.all<{
    id: string;
    code: string;
    name: string;
    reliability_score: number;
    expedite_lead_hours: number | null;
    expedite_surcharge_usd: number | null;
    expedite_moq: number | null;
    expedite_max_qty: number | null;
  }>("SELECT * FROM suppliers ORDER BY code ASC");

  const laneRows = await db.all<{
    source_warehouse_code: string;
    dest_warehouse_code: string;
    cost_per_unit_usd: number;
    transit_hours: number;
  }>(
    `SELECT sw.code AS source_warehouse_code, dw.code AS dest_warehouse_code,
            tl.cost_per_unit_usd, tl.transit_hours
     FROM transfer_lanes tl
     JOIN warehouses sw ON sw.id = tl.source_warehouse_id
     JOIN warehouses dw ON dw.id = tl.dest_warehouse_id
     ORDER BY tl.cost_per_unit_usd ASC`,
  );

  const inventoryRows = await db.all<{
    warehouse_code: string;
    sku: string;
    physical_quantity: number;
    reserved_quantity: number;
    safety_buffer_qty: number;
  }>(
    `SELECT w.code AS warehouse_code, p.sku, i.physical_quantity,
            i.reserved_quantity, i.safety_buffer_qty
     FROM inventory i
     JOIN warehouses w ON w.id = i.warehouse_id
     JOIN products p ON p.id = i.product_id`,
  );
  const atpByWarehouseSku = new Map(
    inventoryRows.map((row) => [
      `${row.warehouse_code}:${row.sku}`,
      Math.max(
        0,
        Number(row.physical_quantity) -
          Number(row.reserved_quantity) -
          Number(row.safety_buffer_qty),
      ),
    ]),
  );

  const recommendations: RestockRecommendation[] = [];

  for (const prediction of relevant) {
    const unitCost = unitCostBySku.get(prediction.sku) ?? 0;
    const targetQty = Math.max(
      prediction.projected_shortage_units,
      prediction.reorder_point_units - prediction.available_to_promise,
    );
    const options: OptionDraft[] = [];

    // 1) Inter-warehouse transfer.
    for (const lane of laneRows) {
      if (lane.dest_warehouse_code !== prediction.warehouse_code) continue;
      const availableAtp =
        atpByWarehouseSku.get(`${lane.source_warehouse_code}:${prediction.sku}`) ?? 0;
      const quantity = Math.min(targetQty, availableAtp);
      if (quantity <= 0) continue;

      const leadHours = Number(lane.transit_hours);
      const arrival = forecastDateHelpers.addDays(today, Math.ceil(leadHours / 24));
      const feasibleBeforeStockout =
        prediction.projected_stockout_date === null ||
        arrival <= prediction.projected_stockout_date;
      const cost = quantity * Number(lane.cost_per_unit_usd);
      const co2 = quantity * CO2_KG_PER_UNIT.INTER_WAREHOUSE_TRANSFER;

      options.push({
        strategy: "INTER_WAREHOUSE_TRANSFER",
        sourceWarehouseCode: lane.source_warehouse_code,
        supplierCode: null,
        supplierName: null,
        quantity,
        unitCost: Number(lane.cost_per_unit_usd),
        estimatedCost: Number(cost.toFixed(2)),
        leadHours,
        transportMode: "TRUCK_TRANSFER",
        co2Kg: Number(co2.toFixed(2)),
        reliability: 1,
        rationale: `Transfer ${quantity} units from ${lane.source_warehouse_code} (${availableAtp} ATP) in ${leadHours}h for $${cost.toFixed(2)}; arrives ${arrival} before the ${prediction.projected_stockout_date ?? "risk window"}.`,
        arrival,
        feasibleBeforeStockout,
        score: 0,
      });
    }

    // 2) Expedite supplier purchase orders.
    for (const supplier of supplierRows) {
      if (
        supplier.expedite_lead_hours === null ||
        supplier.expedite_surcharge_usd === null
      ) {
        continue;
      }
      const moq = supplier.expedite_moq ?? 1;
      const maxQty = supplier.expedite_max_qty ?? targetQty;
      let quantity = Math.max(targetQty, moq);
      quantity = Math.ceil(quantity / Math.max(1, moq)) * moq;
      quantity = clamp(quantity, moq, maxQty);
      if (quantity <= 0) continue;

      const leadHours = Number(supplier.expedite_lead_hours);
      const arrival = forecastDateHelpers.addDays(today, Math.ceil(leadHours / 24));
      const feasibleBeforeStockout =
        prediction.projected_stockout_date === null ||
        arrival <= prediction.projected_stockout_date;
      const expediteUnit = unitCost + Number(supplier.expedite_surcharge_usd);
      const cost = quantity * expediteUnit;
      const co2 = quantity * CO2_KG_PER_UNIT.EXPEDITE_SUPPLIER;

      options.push({
        strategy: "EXPEDITE_SUPPLIER",
        sourceWarehouseCode: null,
        supplierCode: supplier.code,
        supplierName: supplier.name,
        quantity,
        unitCost: Number(expediteUnit.toFixed(2)),
        estimatedCost: Number(cost.toFixed(2)),
        leadHours,
        transportMode: "EXPEDITE_FREIGHT",
        co2Kg: Number(co2.toFixed(2)),
        reliability: Number(supplier.reliability_score),
        rationale: `Expedite ${quantity} units from ${supplier.name} (${supplier.code}) in ${leadHours}h for $${cost.toFixed(2)} including $${Number(supplier.expedite_surcharge_usd).toFixed(2)}/unit surcharge; MOQ ${moq}, max ${maxQty}.`,
        arrival,
        feasibleBeforeStockout,
        score: 0,
      });
    }

    // 3) Standard primary-supplier reorder (always available fallback).
    const primarySupplier =
      supplierRows.find((supplier) => supplier.code === "SUP-01") ?? supplierRows[0];
    if (primarySupplier && targetQty > 0) {
      const quantity = targetQty;
      const leadHours = DEFAULT_STANDARD_LEAD_HOURS;
      const arrival = forecastDateHelpers.addDays(today, Math.ceil(leadHours / 24));
      const feasibleBeforeStockout =
        prediction.projected_stockout_date === null ||
        arrival <= prediction.projected_stockout_date;
      const cost = quantity * unitCost;
      const co2 = quantity * CO2_KG_PER_UNIT.STANDARD_REORDER;
      options.push({
        strategy: "STANDARD_REORDER",
        sourceWarehouseCode: null,
        supplierCode: primarySupplier.code,
        supplierName: primarySupplier.name,
        quantity,
        unitCost: Number(unitCost.toFixed(2)),
        estimatedCost: Number(cost.toFixed(2)),
        leadHours,
        transportMode: "STANDARD_FREIGHT",
        co2Kg: Number(co2.toFixed(2)),
        reliability: Number(primarySupplier.reliability_score),
        rationale: `Standard reorder of ${quantity} units from ${primarySupplier.name} in ${leadHours}h for $${cost.toFixed(2)}; lowest unit cost but may miss the ${prediction.projected_stockout_date ?? "risk window"}.`,
        arrival,
        feasibleBeforeStockout,
        score: 0,
      });
    }

    if (options.length === 0) continue;

    for (const option of options) {
      const latenessPenalty = option.feasibleBeforeStockout ? 0 : 5_000;
      option.score =
        option.estimatedCost +
        option.leadHours * 15 +
        option.co2Kg * 5 -
        option.reliability * 50 +
        latenessPenalty;
    }
    options.sort((a, b) => a.score - b.score);

    const best = options[0];
    const minCo2 = Math.min(...options.map((option) => option.co2Kg));
    const id = `rec_${slug(prediction.warehouse_code)}_${slug(prediction.sku)}_${recommendations.length + 1}`;

    const reductionUnits = Math.min(best.quantity, prediction.projected_shortage_units);
    const remainingShortage = Math.max(0, prediction.projected_shortage_units - best.quantity);

    recommendations.push({
      id,
      warehouse_code: prediction.warehouse_code,
      warehouse_name: prediction.warehouse_name,
      sku: prediction.sku,
      product_name: prediction.product_name,
      forecast_horizon_days: horizonDays,
      risk_level: prediction.risk_level,
      days_of_supply: prediction.days_of_supply,
      projected_stockout_date: prediction.projected_stockout_date,
      projected_shortage_units: prediction.projected_shortage_units,
      expected_shortage_reduction_units: reductionUnits,
      remaining_shortage_after_restock_units: remainingShortage,
      recommended_order_qty: best.quantity,
      reorder_point_units: prediction.reorder_point_units,
      strategy: best.strategy,
      source_warehouse_code: best.sourceWarehouseCode,
      supplier_code: best.supplierCode,
      supplier_name: best.supplierName,
      unit_cost_usd: best.unitCost,
      estimated_cost_usd: best.estimatedCost,
      expected_lead_hours: best.leadHours,
      expected_delivery_date: best.arrival,
      transport_mode: best.transportMode,
      estimated_co2_kg: best.co2Kg,
      lowest_co2_option: best.co2Kg === minCo2,
      rationale: best.rationale,
      sdg: {
        sdg_12_waste_avoided_units: prediction.projected_shortage_units,
        sdg_13_co2_kg_estimate: best.co2Kg,
        sdg_9_api_integrable: true,
      },
    });
  }

  const totalCost = recommendations.reduce(
    (sum, recommendation) => sum + recommendation.estimated_cost_usd,
    0,
  );
  const totalShortage = recommendations.reduce(
    (sum, recommendation) => sum + recommendation.projected_shortage_units,
    0,
  );
  const totalCo2 = recommendations.reduce(
    (sum, recommendation) => sum + recommendation.estimated_co2_kg,
    0,
  );
  const budgetCap = options.budgetCapUsd ?? null;

  return {
    generated_at: new Date().toISOString(),
    horizon_days: horizonDays,
    budget_cap_usd: budgetCap,
    summary: {
      recommendation_count: recommendations.length,
      total_estimated_cost_usd: Number(totalCost.toFixed(2)),
      total_shortage_units: totalShortage,
      at_risk_skus: Array.from(new Set(recommendations.map((item) => item.sku))),
      within_budget: budgetCap === null ? true : totalCost <= budgetCap,
      estimated_waste_avoided_units: totalShortage,
      estimated_co2_kg: Number(totalCo2.toFixed(2)),
    },
    recommendations,
  };
}
