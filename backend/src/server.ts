import cors from "@fastify/cors";
import multipart from "@fastify/multipart";
import swagger from "@fastify/swagger";
import swaggerUi from "@fastify/swagger-ui";
import Fastify, { type FastifyInstance } from "fastify";
import {
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
} from "fastify-type-provider-zod";
import highs from "highs";
import { getDb, type DbAdapter } from "./db/client.js";
import { registerDraftRoutes } from "./routes/drafts.js";
import { registerDisruptionRoutes } from "./routes/disruptions.js";
import { registerMqttRoutes } from "./routes/mqtt.js";
import { registerOverviewRoutes } from "./routes/overview.js";
import { registerPlanningRoutes } from "./routes/planning.js";
import { registerPlanRoutes } from "./routes/plans.js";
import { ApiError } from "./schemas/common.js";

function isDemoMode(): boolean {
  const raw = (process.env.DEMO_MODE ?? "true").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export async function buildApp(
  options: { db?: DbAdapter } = {},
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  const db = options.db ?? (await getDb());

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.setErrorHandler((err, _request, reply) => {
    if (err instanceof ApiError) {
      return reply.code(err.statusCode).send(err.toEnvelope());
    }
    const statusCode =
      typeof (err as { statusCode?: number }).statusCode === "number"
        ? (err as { statusCode: number }).statusCode
        : 500;
    const message =
      err instanceof Error ? err.message : "Internal server error";
    return reply.code(statusCode).send({
      error: {
        code: statusCode === 400 ? "VALIDATION_ERROR" : "INTERNAL_ERROR",
        message,
        details: {},
      },
    });
  });

  await app.register(cors, { origin: true });
  await app.register(multipart);
  await app.register(swagger, {
    openapi: {
      info: {
        title: "Dunder Mifflin Supply Chain Recovery API",
        version: "0.1.0",
        description:
          "Neuro-symbolic supply chain disruption recovery backend (Node.js + TypeScript + HiGHS MILP).",
      },
    },
    transform: jsonSchemaTransform,
  });
  await app.register(swaggerUi, { routePrefix: "/docs" });

  app.get("/openapi.json", async () => app.swagger());

  app.get("/api/v1/health", async () => {
    let solverStatus = "down";
    try {
      const solver = await highs();
      const result = solver.solve(
        "Minimize\n obj: x\nSubject To\n c1: x >= 1\nEnd",
      );
      if (result.Status === "Optimal") {
        solverStatus = "up";
      }
    } catch {
      solverStatus = "down";
    }

    return {
      status: "ok",
      demo_mode: isDemoMode(),
      components: {
        database: "up",
        milp_solver: solverStatus,
        llm_provider: process.env.GEMINI_MODEL ?? "gemini-2.5-flash",
        mqtt_simulator: "ready",
      },
    };
  });

  registerDisruptionRoutes(app, db);
  registerMqttRoutes(app, db);
  registerPlanRoutes(app, db);
  registerOverviewRoutes(app, db);
  registerDraftRoutes(app, db);
  registerPlanningRoutes(app, db);

  return app;
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/"));

if (isMain) {
  const host = process.env.API_HOST ?? "0.0.0.0";
  const port = Number(process.env.API_PORT ?? "8000");
  const app = await buildApp();
  await app.listen({ host, port });
}
