import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { DbAdapter } from "../db/client.js";
import { AMBIGUOUS_EMAIL_FIXTURE, CANONICAL_5D_EMAIL } from "../db/seed.js";
import { ApiError } from "../schemas/common.js";
import {
  BlastRadiusResponseSchema,
  ConfirmDisruptionRequestSchema,
  IngestDisruptionRequestSchema,
  IngestDisruptionResponseSchema,
} from "../schemas/disruptions.js";
import {
  GeneratePlansRequestSchema,
  GeneratePlansResponseSchema,
  SimulateRequestSchema,
  SimulateResponseSchema,
} from "../schemas/plans.js";
import { analyzeImpact, type ImpactAnalysisResult } from "../services/impactEngine.js";
import {
  extractAndValidateDisruption,
  extractPdfText,
  validateAgainstDb,
  type ValidatedExtractionResult,
} from "../services/llmExtractor.js";
import { simulateWhatIf, solveRecoveryPlans } from "../services/solver.js";

export function mapDisruptionRow(
  row: Record<string, unknown>,
  supplierName: string | null,
  warehouseCode: string | null,
) {
  const status = String(row.status) as
    | "INGESTED"
    | "NEEDS_CONFIRMATION"
    | "ANALYZED"
    | "PLANNED"
    | "RESOLVED";
  return {
    id: String(row.id),
    source_type: String(row.source_type) as "EMAIL" | "PDF" | "MQTT" | "MANUAL",
    extraction_mode: String(row.extraction_mode) as
      | "LLM"
      | "REGEX_FALLBACK"
      | "HUMAN_CONFIRMED"
      | "MQTT",
    raw_payload: String(row.raw_payload),
    supplier_id: row.supplier_id ? String(row.supplier_id) : null,
    supplier_name: supplierName,
    po_number: row.po_id ? String(row.po_id) : null,
    sku: row.product_id ? String(row.product_id) : null,
    warehouse_code: warehouseCode,
    affected_qty: row.affected_qty !== null ? Number(row.affected_qty) : null,
    original_delivery: row.original_delivery ? String(row.original_delivery) : null,
    revised_delivery: row.revised_delivery ? String(row.revised_delivery) : null,
    delay_days: row.delay_days !== null ? Number(row.delay_days) : null,
    reason: row.reason ? String(row.reason) : null,
    requires_confirmation: status === "NEEDS_CONFIRMATION",
    field_confidences: JSON.parse(String(row.field_confidences ?? "{}")) as Record<string, number>,
    validation_errors: JSON.parse(String(row.validation_errors ?? "[]")) as string[],
    confirmed_by: row.confirmed_by ? String(row.confirmed_by) : null,
    confirmed_at: row.confirmed_at ? String(row.confirmed_at) : null,
    parent_disruption_id: row.parent_disruption_id ? String(row.parent_disruption_id) : null,
    status,
    created_at: row.created_at ? String(row.created_at) : undefined,
  };
}

export async function persistAndAnalyzeDisruption(
  db: DbAdapter,
  sourceType: "EMAIL" | "PDF" | "MQTT" | "MANUAL",
  extracted: ValidatedExtractionResult,
  parentDisruptionId: string | null = null,
) {
  const id = `dis_${randomUUID().slice(0, 10)}`;
  const now = new Date().toISOString();

  await db.run(
    `INSERT INTO disruption_events (
      id, source_type, extraction_mode, raw_payload, supplier_id, po_id, product_id,
      affected_qty, original_delivery, revised_delivery, delay_days, reason,
      field_confidences, validation_errors, parent_disruption_id, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      sourceType,
      sourceType === "MQTT" ? "MQTT" : extracted.extraction_mode,
      extracted.raw_payload,
      extracted.supplier_id,
      extracted.po_id,
      extracted.product_id,
      extracted.affected_qty,
      extracted.original_delivery,
      extracted.revised_delivery,
      extracted.delay_days,
      extracted.reason,
      JSON.stringify(extracted.field_confidences),
      JSON.stringify(extracted.validation_errors),
      parentDisruptionId,
      extracted.status,
      now,
    ],
  );

  let impact: ImpactAnalysisResult | null = null;
  if (extracted.status === "ANALYZED" && extracted.po_number && extracted.sku && extracted.delay_days !== null) {
    impact = await analyzeImpact(db, {
      poNumber: extracted.po_number,
      sku: extracted.sku,
      delayDays: extracted.delay_days,
      affectedQty: extracted.affected_qty,
      originalDelivery: extracted.original_delivery,
    });
  }

  return {
    disruption: {
      id,
      source_type: sourceType,
      extraction_mode: (sourceType === "MQTT" ? "MQTT" : extracted.extraction_mode) as
        | "LLM"
        | "REGEX_FALLBACK"
        | "HUMAN_CONFIRMED"
        | "MQTT",
      raw_payload: extracted.raw_payload,
      supplier_id: extracted.supplier_code,
      supplier_name: extracted.supplier_name,
      po_number: extracted.po_number,
      sku: extracted.sku,
      warehouse_code: extracted.warehouse_code,
      affected_qty: extracted.affected_qty,
      original_delivery: extracted.original_delivery,
      revised_delivery: extracted.revised_delivery,
      delay_days: extracted.delay_days,
      reason: extracted.reason,
      requires_confirmation: extracted.requires_confirmation,
      field_confidences: extracted.field_confidences,
      validation_errors: extracted.validation_errors,
      confirmed_by: null,
      confirmed_at: null,
      parent_disruption_id: parentDisruptionId,
      status: extracted.status,
      created_at: now,
    },
    impact_summary: impact?.impact_summary ?? null,
    affected_orders: impact?.affected_orders ?? [],
    blast_radius: impact?.blast_radius ?? null,
  };
}

export function registerDisruptionRoutes(app: FastifyInstance, db: DbAdapter): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/api/v1/disruptions/ingest",
    {
      schema: {
        tags: ["disruptions"],
        response: { 201: IngestDisruptionResponseSchema },
      },
    },
    async (request, reply) => {
      let sourceType: "EMAIL" | "PDF" | "MQTT" | "MANUAL" = "EMAIL";
      let rawText = "";

      if (request.isMultipart()) {
        const file = await request.file();
        if (!file) {
          throw new ApiError(400, "VALIDATION_ERROR", "Multipart upload missing PDF file.");
        }
        const buf = await file.toBuffer();
        rawText = await extractPdfText(new Uint8Array(buf));
        sourceType = "PDF";
      } else {
        const body = IngestDisruptionRequestSchema.parse(request.body ?? {});
        sourceType = body.source_type;
        if (body.preset_key === "dunder_mifflin_5d") {
          rawText = CANONICAL_5D_EMAIL;
        } else if (body.preset_key === "dunder_mifflin_ambiguous") {
          rawText = AMBIGUOUS_EMAIL_FIXTURE;
        } else {
          rawText = body.raw_text?.trim() ?? "";
        }
      }

      if (!rawText) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "Provide raw_text, a valid preset_key, or a selectable-text PDF file.",
        );
      }

      const extracted = await extractAndValidateDisruption(db, rawText);
      const result = await persistAndAnalyzeDisruption(db, sourceType, extracted);
      return reply.code(201).send(result);
    },
  );

  r.post(
    "/api/v1/disruptions/:disruptionId/confirm",
    {
      schema: {
        tags: ["disruptions"],
        params: z.object({ disruptionId: z.string() }),
        body: ConfirmDisruptionRequestSchema,
        response: { 200: IngestDisruptionResponseSchema },
      },
    },
    async (request) => {
      const { disruptionId } = request.params;
      const existing = await db.get<Record<string, unknown>>(
        "SELECT * FROM disruption_events WHERE id = ?",
        [disruptionId],
      );
      if (!existing) {
        throw new ApiError(404, "NOT_FOUND", `Disruption ${disruptionId} not found`);
      }

      const b = request.body;
      const validated = await validateAgainstDb(
        db,
        String(existing.raw_payload),
        {
          supplier_hint: b.supplier_id,
          po_number: b.po_number,
          sku: b.sku,
          affected_qty: b.affected_qty,
          original_delivery: b.original_delivery,
          revised_delivery: b.revised_delivery,
          delay_days: null,
          reason: existing.reason ? String(existing.reason) : "Confirmed by operations manager",
          field_confidences: {
            supplier_id: 1,
            po_number: 1,
            sku: 1,
            affected_qty: 1,
            original_delivery: 1,
            revised_delivery: 1,
          },
        },
        "REGEX_FALLBACK",
      );

      if (validated.requires_confirmation) {
        throw new ApiError(
          422,
          "VALIDATION_ERROR",
          "Confirmed fields still fail database validation.",
          { validation_errors: validated.validation_errors },
        );
      }

      const now = new Date().toISOString();
      await db.run(
        `UPDATE disruption_events
         SET extraction_mode = 'HUMAN_CONFIRMED', supplier_id = ?, po_id = ?, product_id = ?,
             affected_qty = ?, original_delivery = ?, revised_delivery = ?, delay_days = ?,
             field_confidences = ?, validation_errors = '[]', confirmed_by = ?, confirmed_at = ?,
             status = 'ANALYZED'
         WHERE id = ?`,
        [
          validated.supplier_id,
          validated.po_id,
          validated.product_id,
          validated.affected_qty,
          validated.original_delivery,
          validated.revised_delivery,
          validated.delay_days,
          JSON.stringify(validated.field_confidences),
          b.confirmed_by,
          now,
          disruptionId,
        ],
      );

      const impact = await analyzeImpact(db, {
        poNumber: validated.po_number!,
        sku: validated.sku!,
        delayDays: validated.delay_days!,
        affectedQty: validated.affected_qty,
        originalDelivery: validated.original_delivery,
      });

      const updated = await db.get<Record<string, unknown>>(
        "SELECT * FROM disruption_events WHERE id = ?",
        [disruptionId],
      );

      return {
        disruption: {
          ...mapDisruptionRow(
            updated!,
            validated.supplier_name,
            validated.warehouse_code,
          ),
          supplier_id: validated.supplier_code,
          po_number: validated.po_number,
          sku: validated.sku,
        },
        impact_summary: impact.impact_summary,
        affected_orders: impact.affected_orders,
        blast_radius: impact.blast_radius,
      };
    },
  );

  r.get(
    "/api/v1/disruptions/:disruptionId/blast-radius",
    {
      schema: {
        tags: ["disruptions"],
        params: z.object({ disruptionId: z.string() }),
        response: { 200: BlastRadiusResponseSchema },
      },
    },
    async (request) => {
      const { disruptionId } = request.params;
      const row = await db.get<Record<string, unknown>>(
        "SELECT * FROM disruption_events WHERE id = ?",
        [disruptionId],
      );
      if (!row) {
        throw new ApiError(404, "NOT_FOUND", `Disruption ${disruptionId} not found`);
      }
      if (String(row.status) === "NEEDS_CONFIRMATION") {
        throw new ApiError(
          422,
          "CONFIRMATION_REQUIRED",
          "Disruption requires human confirmation before blast-radius analysis.",
          { disruption_id: disruptionId },
        );
      }

      const impact = await analyzeImpact(db, {
        poNumber: String(row.po_id),
        sku: String(row.product_id),
        delayDays: Number(row.delay_days ?? 0),
        affectedQty: row.affected_qty !== null ? Number(row.affected_qty) : null,
        originalDelivery: row.original_delivery ? String(row.original_delivery) : null,
      });

      return {
        impact_summary: impact.impact_summary,
        affected_orders: impact.affected_orders,
        blast_radius: impact.blast_radius,
        network_inventory: impact.network_inventory,
      };
    },
  );

  r.post(
    "/api/v1/disruptions/:disruptionId/plans/generate",
    {
      schema: {
        tags: ["disruptions"],
        params: z.object({ disruptionId: z.string() }),
        body: GeneratePlansRequestSchema.optional(),
        response: { 200: GeneratePlansResponseSchema },
      },
    },
    async (request) => {
      const { disruptionId } = request.params;
      const body = request.body ?? {
        budget_cap_usd: null,
        allow_relaxed: false,
        include_baseline_comparison: true,
      };

      const row = await db.get<Record<string, unknown>>(
        "SELECT * FROM disruption_events WHERE id = ?",
        [disruptionId],
      );
      if (!row) {
        throw new ApiError(404, "NOT_FOUND", `Disruption ${disruptionId} not found`);
      }
      if (String(row.status) === "NEEDS_CONFIRMATION") {
        throw new ApiError(
          422,
          "CONFIRMATION_REQUIRED",
          "Cannot generate recovery plans while disruption status is NEEDS_CONFIRMATION.",
          { disruption_id: disruptionId },
        );
      }

      const impact = await analyzeImpact(db, {
        poNumber: String(row.po_id),
        sku: String(row.product_id),
        delayDays: Number(row.delay_days ?? 0),
        affectedQty: row.affected_qty !== null ? Number(row.affected_qty) : null,
        originalDelivery: row.original_delivery ? String(row.original_delivery) : null,
      });

      const solved = await solveRecoveryPlans(impact, {
        budgetCapUsd: body.budget_cap_usd ?? null,
        allowRelaxed: body.allow_relaxed ?? false,
      });

      if (solved.feasible_count === 0) {
        throw new ApiError(
          422,
          "SOLVER_INFEASIBLE",
          "No strict recovery plan satisfies all hard constraints.",
          {
            disruption_id: disruptionId,
            budget_cap_usd: body.budget_cap_usd ?? null,
            blocking_constraints: solved.blocking_constraints,
          },
        );
      }

      const now = new Date().toISOString();
      await db.transaction(async (tx) => {
        for (const p of solved.plans) {
          await tx.run(
            `INSERT INTO recovery_plans (
              id, disruption_id, objective, estimated_cost_usd, completion_hours,
              orders_protected_count, orders_at_risk_count, protected_order_numbers,
              at_risk_order_numbers, constraint_status, is_relaxed, relaxed_constraints,
              blocking_constraints, snapshot_hash, snapshot_payload, requires_manager_override,
              why_explanation, is_simulated, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [
              p.id,
              disruptionId,
              p.objective,
              p.estimated_cost_usd,
              p.completion_hours,
              p.orders_protected_count,
              p.orders_at_risk_count,
              JSON.stringify(p.protected_order_numbers),
              JSON.stringify(p.at_risk_order_numbers),
              p.constraint_status,
              p.is_relaxed ? 1 : 0,
              JSON.stringify(p.relaxed_constraints),
              JSON.stringify(solved.blocking_constraints),
              impact.snapshot_hash,
              JSON.stringify(impact.snapshot_payload),
              p.requires_manager_override ? 1 : 0,
              p.why_explanation,
              1,
              p.status,
              now,
            ],
          );

          for (let idx = 0; idx < p.actions.length; idx += 1) {
            const act = p.actions[idx];
            await tx.run(
              `INSERT INTO recovery_actions (
                id, plan_id, action_index, action_type, product_id, quantity,
                source_warehouse_id, dest_warehouse_id, alt_supplier_id,
                target_order_id, cost_usd, eta_hours, status
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                `act_${randomUUID().slice(0, 10)}`,
                p.id,
                idx,
                act.action_type,
                impact.product_id,
                act.quantity,
                act.action_type === "WAREHOUSE_TRANSFER" ? act.source : null,
                act.dest,
                act.action_type === "ALT_SUPPLIER_PO" ? act.source : null,
                null,
                act.cost_usd,
                act.eta_hours,
                "PLANNED",
              ],
            );
          }
        }
        await tx.run("UPDATE disruption_events SET status = 'PLANNED' WHERE id = ?", [
          disruptionId,
        ]);
      });

      return {
        disruption_id: disruptionId,
        delay_days: impact.delay_days,
        snapshot_hash: impact.snapshot_hash,
        feasible_count: solved.feasible_count,
        blocking_constraints: solved.blocking_constraints,
        approval_threshold_usd: solved.approval_threshold_usd,
        plans: solved.plans,
        baseline_comparison:
          body.include_baseline_comparison === false ? null : solved.baseline_comparison,
      };
    },
  );

  r.post(
    "/api/v1/disruptions/:disruptionId/simulate",
    {
      schema: {
        tags: ["disruptions"],
        params: z.object({ disruptionId: z.string() }),
        body: SimulateRequestSchema,
        response: { 200: SimulateResponseSchema },
      },
    },
    async (request) => {
      const { disruptionId } = request.params;
      const row = await db.get<Record<string, unknown>>(
        "SELECT * FROM disruption_events WHERE id = ?",
        [disruptionId],
      );
      if (!row) {
        throw new ApiError(404, "NOT_FOUND", `Disruption ${disruptionId} not found`);
      }
      if (String(row.status) === "NEEDS_CONFIRMATION") {
        throw new ApiError(
          422,
          "CONFIRMATION_REQUIRED",
          "Cannot simulate What-If scenario while disruption is NEEDS_CONFIRMATION.",
          { disruption_id: disruptionId },
        );
      }

      const sim = await simulateWhatIf(db, {
        disruptionId,
        poNumber: String(row.po_id),
        sku: String(row.product_id),
        originalDelivery: String(row.original_delivery),
        originalDelayDays: Number(row.delay_days ?? 0),
        affectedQty: Number(row.affected_qty ?? 0),
        simulatedDelayDays: request.body.delay_days,
        budgetCapUsd: request.body.budget_cap_usd ?? null,
        allowRelaxed: request.body.allow_relaxed ?? false,
      });

      return {
        disruption_id: disruptionId,
        delay_days: sim.delay_days,
        feasible_count: sim.feasible_count,
        blocking_constraints: sim.blocking_constraints,
        impact_summary: sim.impact.impact_summary,
        affected_orders: sim.impact.affected_orders,
        plans: sim.plans,
        baseline_comparison: sim.baseline_comparison,
        diff_from_baseline: sim.diff_from_baseline,
      };
    },
  );
}
