import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DbAdapter } from "../db/client.js";
import {
  DemandForecastQuerySchema,
  DemandForecastResponseSchema,
  RestockRecommendationsQuerySchema,
  RestockRecommendationsResponseSchema,
  ShortagePredictionsQuerySchema,
  ShortagePredictionsResponseSchema,
  TrackingDetailResponseSchema,
  TrackingListQuerySchema,
  TrackingListResponseSchema,
} from "../schemas/planning.js";
import { forecastDemand } from "../services/forecastService.js";
import { recommendRestock } from "../services/restockRecommender.js";
import { predictShortages } from "../services/shortagePredictor.js";
import { getTrackedShipment, listTrackedShipments } from "../services/trackingService.js";

const ShipmentCodeParamsSchema = z.object({ shipment_code: z.string().min(1) });

function parseBoolean(value: boolean | string | undefined): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value === "boolean") return value;
  return value === "true" || value === "1";
}

export function registerPlanningRoutes(app: FastifyInstance, db: DbAdapter): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/v1/tracking/shipments",
    {
      schema: {
        tags: ["tracking"],
        summary: "List live shipment positions, health, and latest telemetry",
        querystring: TrackingListQuerySchema,
        response: { 200: TrackingListResponseSchema },
      },
    },
    async (request) => {
      return listTrackedShipments(db, {
        status: request.query.status,
        carrier: request.query.carrier,
        delayedOnly: parseBoolean(request.query.delayed_only),
        revisedEtaOnly: parseBoolean(request.query.revised_eta_only),
        limit: request.query.limit,
      });
    },
  );

  r.get(
    "/api/v1/tracking/shipments/:shipment_code",
    {
      schema: {
        tags: ["tracking"],
        summary: "Shipment detail with an ascending MQTT event timeline",
        params: ShipmentCodeParamsSchema,
        response: { 200: TrackingDetailResponseSchema },
      },
    },
    async (request) => {
      return getTrackedShipment(db, request.params.shipment_code);
    },
  );

  r.get(
    "/api/v1/forecasts/demand",
    {
      schema: {
        tags: ["forecasting"],
        summary: "Weekly demand forecast with trend, confidence, and 80% bounds",
        querystring: DemandForecastQuerySchema,
        response: { 200: DemandForecastResponseSchema },
      },
    },
    async (request) => {
      return forecastDemand(db, {
        sku: request.query.sku,
        warehouseCode: request.query.warehouse_code,
        horizonDays: request.query.horizon_days ?? 28,
      });
    },
  );

  r.get(
    "/api/v1/shortage-predictions",
    {
      schema: {
        tags: ["forecasting"],
        summary: "Warehouse x SKU stockout risk over the forecast horizon",
        querystring: ShortagePredictionsQuerySchema,
        response: { 200: ShortagePredictionsResponseSchema },
      },
    },
    async (request) => {
      return predictShortages(db, {
        warehouseCode: request.query.warehouse_code,
        sku: request.query.sku,
        horizonDays: request.query.horizon_days ?? 28,
        minRisk: request.query.min_risk,
      });
    },
  );

  r.get(
    "/api/v1/restock-recommendations",
    {
      schema: {
        tags: ["forecasting"],
        summary: "Ranked replenishment options with cost, lead time, and SDG impact",
        querystring: RestockRecommendationsQuerySchema,
        response: { 200: RestockRecommendationsResponseSchema },
      },
    },
    async (request) => {
      return recommendRestock(db, {
        warehouseCode: request.query.warehouse_code,
        sku: request.query.sku,
        horizonDays: request.query.horizon_days ?? 28,
        budgetCapUsd: request.query.budget_cap_usd ?? null,
        includeNoRisk: parseBoolean(request.query.include_no_risk),
        limit: request.query.limit,
      });
    },
  );
}
