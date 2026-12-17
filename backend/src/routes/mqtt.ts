import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { DbAdapter } from "../db/client.js";
import { MqttEventsListResponseSchema, MqttSimulateResponseSchema } from "../schemas/mqtt.js";
import { extractAndValidateDisruption } from "../services/llmExtractor.js";
import { listMqttEvents, processMqttTelemetry } from "../services/mqttSimulator.js";
import { persistAndAnalyzeDisruption } from "./disruptions.js";

export function registerMqttRoutes(app: FastifyInstance, db: DbAdapter): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/api/v1/mqtt/simulate",
    {
      schema: {
        tags: ["mqtt"],
        response: {
          200: MqttSimulateResponseSchema,
          201: MqttSimulateResponseSchema,
        },
      },
    },
    async (request, reply) => {
      const processed = await processMqttTelemetry(db, request.body);
      let disruption: Awaited<ReturnType<typeof persistAndAnalyzeDisruption>> | null = null;

      if (processed.should_trigger_ingest) {
        const req = processed.parsed_request;
        const poItem = await db.get<{
          sku: string;
          quantity: number;
          expected_delivery: string;
          supplier_code: string;
        }>(
          `SELECT p.sku, poi.quantity, po.expected_delivery, s.code AS supplier_code
           FROM purchase_orders po
           JOIN suppliers s ON s.id = po.supplier_id
           JOIN purchase_order_items poi ON poi.po_id = po.id
           JOIN products p ON p.id = poi.product_id
           WHERE po.po_number = ?`,
          [req.po_number],
        );
        const syntheticMsg =
          `MQTT ${req.event_source} event ${req.event_id} on ${req.topic}: ` +
          `Purchase Order ${req.po_number} for ${poItem?.quantity ?? 1000} boxes of ${poItem?.sku ?? "SKU-A4-WHT"} ` +
          `from ${poItem?.supplier_code ?? "SUP-01"} originally scheduled for ${poItem?.expected_delivery ?? "2026-12-20"} ` +
          `is ${req.delay_days} days late due to ${req.reason || "carrier telemetry delay"}.`;
        const extracted = await extractAndValidateDisruption(db, syntheticMsg);
        disruption = await persistAndAnalyzeDisruption(db, "MQTT", extracted);
      }

      return reply.code(processed.is_duplicate ? 200 : 201).send({
        mqtt_event: processed.mqtt_event,
        disruption,
      });
    },
  );

  r.get(
    "/api/v1/mqtt/events",
    {
      schema: {
        tags: ["mqtt"],
        response: { 200: MqttEventsListResponseSchema },
      },
    },
    async () => {
      const events = await listMqttEvents(db);
      return { events, total: events.length };
    },
  );
}
