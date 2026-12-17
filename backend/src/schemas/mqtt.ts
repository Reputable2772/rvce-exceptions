import { z } from "zod";
import { IngestDisruptionResponseSchema } from "./disruptions.js";

export const MqttEventSourceSchema = z.enum(["SIMULATED", "EXTERNAL"]);
export const MqttProcessingStatusSchema = z.enum([
  "PROCESSED",
  "DUPLICATE",
  "OUT_OF_ORDER",
  "MALFORMED",
]);

export const MqttSimulateRequestSchema = z.object({
  event_id: z.string().min(1),
  topic: z.string().min(1),
  shipment_code: z.string().min(1),
  po_number: z.string().min(1),
  event_type: z.enum(["DELAY_ALERT", "LOCATION_UPDATE", "ARRIVED"]),
  event_source: MqttEventSourceSchema.default("SIMULATED"),
  event_timestamp: z.string().min(1),
  delay_days: z.number().int().min(0).default(0),
  buffered_offline: z.boolean().default(false),
  reason: z.string().default(""),
  trigger_ingest: z.boolean().default(true),
});

export type MqttSimulateRequest = z.infer<typeof MqttSimulateRequestSchema>;

export const MqttEventRecordSchema = z.object({
  id: z.string(),
  event_id: z.string(),
  topic: z.string(),
  shipment_code: z.string(),
  po_number: z.string(),
  event_type: z.string(),
  event_source: MqttEventSourceSchema,
  event_timestamp: z.string(),
  delay_days: z.number().int(),
  buffered_offline: z.boolean(),
  processing_status: MqttProcessingStatusSchema,
  reason: z.string(),
  received_at: z.string(),
});

export type MqttEventRecord = z.infer<typeof MqttEventRecordSchema>;

export const MqttSimulateResponseSchema = z.object({
  mqtt_event: MqttEventRecordSchema,
  disruption: IngestDisruptionResponseSchema.nullable(),
});

export const MqttEventsListResponseSchema = z.object({
  events: z.array(MqttEventRecordSchema),
  total: z.number().int(),
});
