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
  "INTERNAL_ERROR",
]);

export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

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

  toEnvelope() {
    return {
      error: {
        code: this.code,
        message: this.message,
        details: this.details,
      },
    };
  }
}
