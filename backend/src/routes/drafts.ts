import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DbAdapter } from "../db/client.js";
import { createCustomerDrafts } from "../services/customerDrafts.js";
import { requireDemoOrToken } from "./authGuard.js";

const DraftSchema = z.object({
  id: z.string(),
  plan_id: z.string(),
  order_number: z.string(),
  customer_name: z.string(),
  subject: z.string(),
  body: z.string(),
  estimated_delivery: z.string(),
  status: z.literal("DRAFT"),
  created_at: z.string(),
});

const CustomerDraftsResponseSchema = z.object({
  plan_id: z.string(),
  status: z.literal("DRAFT"),
  drafts: z.array(DraftSchema),
});

export function registerDraftRoutes(app: FastifyInstance, db: DbAdapter): void {
  const r = app.withTypeProvider<ZodTypeProvider>();
  r.post(
    "/api/v1/plans/:planId/customer-drafts",
    {
      preHandler: requireDemoOrToken,
      schema: {
        tags: ["plans"],
        params: z.object({ planId: z.string().min(1) }),
        response: { 200: CustomerDraftsResponseSchema },
      },
    },
    async (request) => ({
      plan_id: request.params.planId,
      status: "DRAFT" as const,
      drafts: await createCustomerDrafts(db, request.params.planId),
    }),
  );
}
