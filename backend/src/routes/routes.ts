import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { DbAdapter } from "../db/client.js";
import {
  DispatchRouteRequestSchema,
  DispatchRouteResponseSchema,
  OptimizeRouteQuerySchema,
  OptimizeRouteResponseSchema,
} from "../schemas/routes.js";
import { dispatchDeliveryRoute, optimizeDeliveryRoute } from "../services/routeOptimizer.js";

export function registerRouteOptimizerRoutes(app: FastifyInstance, db: DbAdapter): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    "/api/v1/routes/optimize",
    {
      schema: {
        tags: ["routes"],
        summary: "Optimize multi-stop VRP customer delivery sequence and MILP upstream lanes",
        querystring: OptimizeRouteQuerySchema,
        response: { 200: OptimizeRouteResponseSchema },
      },
    },
    async (request) => {
      return optimizeDeliveryRoute(db, {
        warehouseCode: request.query.warehouse_code,
        mode: request.query.mode,
        disruptionId: request.query.disruption_id,
      });
    },
  );

  r.post(
    "/api/v1/routes/dispatch",
    {
      schema: {
        tags: ["routes"],
        summary: "Idempotently dispatch an optimized multi-stop delivery route",
        body: DispatchRouteRequestSchema,
        response: { 200: DispatchRouteResponseSchema },
      },
    },
    async (request) => {
      return dispatchDeliveryRoute(db, request.body);
    },
  );
}
