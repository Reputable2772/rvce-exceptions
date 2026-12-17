import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DbAdapter } from "../db/client.js";
import {
  DistributorEfficiencyResponseSchema,
  SdgAlignmentResponseSchema,
  SupplierReliabilityResponseSchema,
} from "../schemas/analytics.js";
import {
  getDistributorEfficiency,
  getSdgAlignment,
  getSupplierReliabilityAnalytics,
} from "../services/analyticsService.js";

export function registerAnalyticsRoutes(app: FastifyInstance, db: DbAdapter): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/v1/analytics/distributor-efficiency",
    {
      schema: {
        tags: ["analytics"],
        summary: "Warehouse-wise order fulfilment, utilisation, transfer efficiency, and optimisation impact",
        response: { 200: DistributorEfficiencyResponseSchema },
      },
    },
    async () => getDistributorEfficiency(db),
  );

  r.get(
    "/api/v1/analytics/supplier-reliability",
    {
      schema: {
        tags: ["analytics"],
        summary: "Observed supplier delivery performance, delay frequency, and vendor comparison",
        response: { 200: SupplierReliabilityResponseSchema },
      },
    },
    async () => getSupplierReliabilityAnalytics(db),
  );

  r.get(
    "/api/v1/analytics/sdg-alignment",
    {
      schema: {
        tags: ["analytics"],
        summary: "Explicit SDG 9, 12, and 13 alignment separating measured outcomes from estimates",
        querystring: z.object({
          horizon_days: z.coerce.number().int().min(7).max(56).optional(),
        }),
        response: { 200: SdgAlignmentResponseSchema },
      },
    },
    async (request) => getSdgAlignment(db, request.query.horizon_days ?? 28),
  );
}
