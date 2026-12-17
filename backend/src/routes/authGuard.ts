import type { FastifyReply, FastifyRequest } from "fastify";
import { sendError } from "../schemas/common.js";

export function isDemoMode(): boolean {
  const raw = (process.env.DEMO_MODE ?? "true").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export async function requireDemoOrToken(
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<void> {
  if (isDemoMode()) {
    return;
  }
  const expected = process.env.DEMO_API_TOKEN?.trim() ?? "";
  const provided = request.headers["x-demo-token"];
  const token = Array.isArray(provided) ? provided[0] : provided;
  if (!expected || token !== expected) {
    sendError(
      reply,
      401,
      "UNAUTHORIZED_NON_DEMO",
      "Valid X-Demo-Token header is required for state-changing requests when DEMO_MODE=false.",
    );
  }
}
