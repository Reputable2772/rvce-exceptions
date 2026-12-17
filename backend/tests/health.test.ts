import { describe, expect, it } from "vitest";
import { buildApp } from "../src/server.js";

describe("health endpoint & solver smoke check", () => {
  it("returns 200 with HiGHS MILP solver up and hides secrets", async () => {
    const app = await buildApp();
    const res = await app.inject({ method: "GET", url: "/api/v1/health" });

    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.status).toBe("ok");
    expect(typeof body.demo_mode).toBe("boolean");
    expect(body.components.milp_solver).toBe("up");
    expect(body.components.database).toBe("up");
    expect(body.components.mqtt_simulator).toBe("ready");
    expect(JSON.stringify(body)).not.toContain("GEMINI_API_KEY");
    expect(JSON.stringify(body)).not.toContain("DATABASE_URL");
    await app.close();
  });
});
