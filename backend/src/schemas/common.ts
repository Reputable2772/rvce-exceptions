import type { FastifyReply } from "fastify";
import { z } from "zod";

export const ErrorCodeSchema = z.enum([
  "VALIDATION_ERROR",
  "NOT_FOUND",
  "EXTRACTION_FAILED",
  "CONFIRMATION_REQUIRED",
  "STALE_INVENTORY_CONFIRMATION_REQUIRED",
  "STALE_PLAN",
  "DUPLICATE_IDEMPOTENCY_KEY",
  "SOLVER_INFEASIBLE",
  "APPROVAL_OVERRIDE_REQUIRED",
  "INVALID_STATE_TRANSITION",
  "MALFORMED_EVENT",
  "UNAUTHORIZED_NON_DEMO",
  "INTERNAL_ERROR",
]);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

export const ErrorEnvelopeSchema = z.object({
  error: z.object({
    code: ErrorCodeSchema,
    message: z.string(),
    details: z.record(z.unknown()).default({}),
  }),
});

export type ErrorEnvelope = z.infer<typeof ErrorEnvelopeSchema>;

export class ApiError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    details: Record<string, unknown> = {},
  ) {
    super(message);
    this.name = "ApiError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  toEnvelope(): ErrorEnvelope {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details,
      },
    };
  }
}

export function sendError(
  reply: FastifyReply,
  statusCode: number,
  code: ErrorCode,
  message: string,
  details: Record<string, unknown> = {},
): FastifyReply {
  return reply.code(statusCode).send({
    error: {
      code,
      message,
      details,
    },
  });
}

export const HealthResponseSchema = z.object({
  status: z.literal("ok"),
  demo_mode: z.boolean(),
  components: z.object({
    database: z.string(),
    milp_solver: z.string(),
    llm_provider: z.string(),
    mqtt_simulator: z.string(),
  }),
});
