import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import {
  computeAvailableToPromise,
  lockClause,
  type DbAdapter,
  type DbExecutor,
} from "../db/client.js";
import { ApiError } from "../schemas/common.js";
import {
  PlanDecisionRequestSchema,
  PlanDecisionResponseSchema,
  PlanExecuteRequestSchema,
  PlanExecuteResponseSchema,
  PlanVerifyRequestSchema,
  PlanVerifyResponseSchema,
} from "../schemas/plans.js";
import { analyzeImpact } from "../services/impactEngine.js";

async function appendAuditLog(
  tx: DbExecutor,
  params: {
    actor: string;
    entityType: string;
    entityId: string;
    action: string;
    previousState: Record<string, unknown> | null;
    newState: Record<string, unknown>;
  },
): Promise<string> {
  const id = `aud_${randomUUID().slice(0, 10)}`;
  await tx.run(
    `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      params.actor,
      params.entityType,
      params.entityId,
      params.action,
      params.previousState ? JSON.stringify(params.previousState) : null,
      JSON.stringify(params.newState),
      new Date().toISOString(),
    ],
  );
  return id;
}

export function registerPlanRoutes(app: FastifyInstance, db: DbAdapter): void {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    "/api/v1/plans/:planId/decision",
    {
      schema: {
        tags: ["plans"],
        params: z.object({ planId: z.string() }),
        body: PlanDecisionRequestSchema,
        response: { 200: PlanDecisionResponseSchema },
      },
    },
    async (request) => {
      const { planId } = request.params;
      const body = request.body;

      type DecisionResult =
        | {
            staleError: {
              expected_snapshot_hash: string;
              current_snapshot_hash: string;
            };
          }
        | {
            staleError?: undefined;
            payload: z.infer<typeof PlanDecisionResponseSchema>;
          };

      const txResult = await db.transaction<DecisionResult>(async (tx) => {
        const existingApproval = await tx.get<Record<string, unknown>>(
          `SELECT * FROM approvals WHERE idempotency_key = ?${lockClause(tx)}`,
          [body.idempotency_key],
        );
        if (existingApproval) {
          const existingPlanId = String(existingApproval.plan_id);
          const existingDecision = String(existingApproval.decision);
          if (existingPlanId !== planId || existingDecision !== body.decision) {
            throw new ApiError(
              409,
              "DUPLICATE_IDEMPOTENCY_KEY",
              "Idempotency key has already been used for a different plan or decision.",
              {
                idempotency_key: body.idempotency_key,
                existing_plan_id: existingPlanId,
                existing_decision: existingDecision,
              },
            );
          }
          const planRow = await tx.get<{ status: string }>(
            "SELECT status FROM recovery_plans WHERE id = ?",
            [existingPlanId],
          );
          return {
            payload: {
              plan_id: existingPlanId,
              plan_status: (planRow?.status ?? "APPROVED") as "APPROVED" | "REJECTED",
              revalidation_status:
                existingDecision === "APPROVE"
                  ? ("VALIDATED" as const)
                  : ("REJECTED" as const),
              idempotent_replay: true,
              approval: {
                id: String(existingApproval.id),
                approver_name: String(existingApproval.approver_name),
                decision: existingDecision as "APPROVE" | "REJECT",
                override_applied: Boolean(existingApproval.override_applied),
                auth_mode: "DEMO_SIMULATED" as const,
                decided_at: String(existingApproval.decided_at),
              },
            },
          };
        }

        const plan = await tx.get<Record<string, unknown>>(
          `SELECT * FROM recovery_plans WHERE id = ?${lockClause(tx)}`,
          [planId],
        );
        if (!plan) {
          throw new ApiError(404, "NOT_FOUND", `Recovery plan ${planId} not found`);
        }

        const status = String(plan.status);
        if (status !== "PROPOSED" && status !== "PENDING_OVERRIDE") {
          throw new ApiError(
            422,
            "INVALID_STATE_TRANSITION",
            `Plan ${planId} is in state ${status} and cannot be decided.`,
            { plan_id: planId, current_status: status },
          );
        }

        const disruption = await tx.get<Record<string, unknown>>(
          "SELECT * FROM disruption_events WHERE id = ?",
          [String(plan.disruption_id)],
        );
        if (!disruption) {
          throw new ApiError(404, "NOT_FOUND", "Parent disruption not found");
        }

        const po = disruption.po_id
          ? await tx.get<{ po_number: string }>("SELECT po_number FROM purchase_orders WHERE id = ?", [
              String(disruption.po_id),
            ])
          : undefined;
        const prod = disruption.product_id
          ? await tx.get<{ sku: string }>("SELECT sku FROM products WHERE id = ?", [
              String(disruption.product_id),
            ])
          : undefined;

        const currentImpact = await analyzeImpact(tx, {
          poNumber: po?.po_number ?? String(disruption.po_id),
          sku: prod?.sku ?? String(disruption.product_id),
          delayDays: Number(disruption.delay_days ?? 0),
          affectedQty: disruption.affected_qty !== null ? Number(disruption.affected_qty) : null,
          originalDelivery: disruption.original_delivery
            ? String(disruption.original_delivery)
            : null,
          lockForUpdate: true,
        });

        if (currentImpact.snapshot_hash !== String(plan.snapshot_hash)) {
          await tx.run("UPDATE recovery_plans SET status = 'STALE' WHERE id = ?", [planId]);
          return {
            staleError: {
              expected_snapshot_hash: String(plan.snapshot_hash),
              current_snapshot_hash: currentImpact.snapshot_hash,
            },
          };
        }

        const actions = await tx.all<{ warehouse_code: string | null }>(
          `SELECT w.code AS warehouse_code
           FROM recovery_actions ra
           LEFT JOIN warehouses w ON w.id = ra.source_warehouse_id
           WHERE ra.plan_id = ?`,
          [planId],
        );
        const usesStaleSource = actions.some((a) => {
          if (!a.warehouse_code) return false;
          const inv = currentImpact.network_inventory.find(
            (n) => n.warehouse_code === a.warehouse_code,
          );
          return inv?.is_stale ?? false;
        });
        if (body.decision === "APPROVE" && usesStaleSource && !body.confirm_stale_stock) {
          throw new ApiError(
            422,
            "STALE_INVENTORY_CONFIRMATION_REQUIRED",
            "Plan transfers stock from a stale/unverified warehouse; set confirm_stale_stock=true to proceed.",
            { plan_id: planId },
          );
        }

        const requiresOverride = Boolean(plan.requires_manager_override);
        if (body.decision === "APPROVE" && requiresOverride && !body.override_confirmed) {
          throw new ApiError(
            422,
            "APPROVAL_OVERRIDE_REQUIRED",
            "Plan exceeds $2,500.00 threshold or uses relaxed constraints; override_confirmed=true is required.",
            { plan_id: planId, estimated_cost_usd: Number(plan.estimated_cost_usd) },
          );
        }

        const nextStatus = body.decision === "APPROVE" ? "APPROVED" : "REJECTED";
        const approvalId = `apr_${randomUUID().slice(0, 10)}`;
        const decidedAt = new Date().toISOString();

        await tx.run(
          `INSERT INTO approvals (id, plan_id, idempotency_key, approver_name, decision, override_applied, auth_mode, notes, decided_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            approvalId,
            planId,
            body.idempotency_key,
            body.approver_name,
            body.decision,
            requiresOverride && body.override_confirmed ? 1 : 0,
            "DEMO_SIMULATED",
            body.notes,
            decidedAt,
          ],
        );
        await tx.run("UPDATE recovery_plans SET status = ? WHERE id = ?", [nextStatus, planId]);
        await appendAuditLog(tx, {
          actor: body.approver_name,
          entityType: "recovery_plan",
          entityId: planId,
          action: `PLAN_${body.decision}`,
          previousState: { status },
          newState: { status: nextStatus, auth_mode: "DEMO_SIMULATED" },
        });

        return {
          payload: {
            plan_id: planId,
            plan_status: nextStatus as "APPROVED" | "REJECTED",
            revalidation_status:
              body.decision === "APPROVE" ? ("VALIDATED" as const) : ("REJECTED" as const),
            idempotent_replay: false,
            approval: {
              id: approvalId,
              approver_name: body.approver_name,
              decision: body.decision,
              override_applied: requiresOverride && body.override_confirmed,
              auth_mode: "DEMO_SIMULATED" as const,
              decided_at: decidedAt,
            },
          },
        };
      });

      if (txResult.staleError) {
        throw new ApiError(
          409,
          "STALE_PLAN",
          "Operational inventory or order state changed since this plan was generated; regenerate plans.",
          {
            plan_id: planId,
            ...txResult.staleError,
          },
        );
      }

      return txResult.payload;
    },
  );

  r.post(
    "/api/v1/plans/:planId/execute",
    {
      schema: {
        tags: ["plans"],
        params: z.object({ planId: z.string() }),
        body: PlanExecuteRequestSchema,
        response: { 200: PlanExecuteResponseSchema },
      },
    },
    async (request) => {
      const { planId } = request.params;
      const body = request.body;

      type ExecuteTxResult =
        | {
            staleError: {
              warehouse_id: string;
              required_atp: number;
              available_atp: number;
            };
          }
        | {
            staleError?: undefined;
            payload: z.infer<typeof PlanExecuteResponseSchema>;
          };

      const txResult = await db.transaction<ExecuteTxResult>(async (tx) => {
        const existingIdem = await tx.get<{
          operation: string;
          entity_id: string;
          response_payload: string;
        }>(
          `SELECT operation, entity_id, response_payload FROM idempotency_records WHERE idempotency_key = ?${lockClause(tx)}`,
          [body.idempotency_key],
        );
        if (existingIdem) {
          if (existingIdem.entity_id !== planId || existingIdem.operation !== "PLAN_EXECUTE") {
            throw new ApiError(
              409,
              "DUPLICATE_IDEMPOTENCY_KEY",
              "Idempotency key has already been used for a different plan or operation.",
              {
                idempotency_key: body.idempotency_key,
                existing_entity_id: existingIdem.entity_id,
                existing_operation: existingIdem.operation,
              },
            );
          }
          const cached = JSON.parse(existingIdem.response_payload) as Record<string, unknown>;
          return {
            payload: {
              ...(cached as z.infer<typeof PlanExecuteResponseSchema>),
              idempotent_replay: true,
            },
          };
        }

        const plan = await tx.get<Record<string, unknown>>(
          `SELECT * FROM recovery_plans WHERE id = ?${lockClause(tx)}`,
          [planId],
        );
        if (!plan) {
          throw new ApiError(404, "NOT_FOUND", `Recovery plan ${planId} not found`);
        }
        if (String(plan.status) !== "APPROVED") {
          throw new ApiError(
            422,
            "INVALID_STATE_TRANSITION",
            `Plan ${planId} must be APPROVED before execution (current: ${String(plan.status)}).`,
            { plan_id: planId, current_status: String(plan.status) },
          );
        }

        const actions = await tx.all<Record<string, unknown>>(
          `SELECT * FROM recovery_actions WHERE plan_id = ? ORDER BY action_index ASC${lockClause(tx)}`,
          [planId],
        );

        // Pre-validate source ATP under lock before mutating inventory
        for (let idx = 0; idx < actions.length; idx += 1) {
          if (
            body.simulate_failure_action_index !== null &&
            body.simulate_failure_action_index !== undefined &&
            body.simulate_failure_action_index === idx
          ) {
            continue;
          }
          const act = actions[idx];
          if (String(act.action_type) === "WAREHOUSE_TRANSFER" && act.source_warehouse_id) {
            const qty = Number(act.quantity);
            const srcInv = await tx.get<{
              physical_quantity: number;
              reserved_quantity: number;
              safety_buffer_qty: number;
              last_verified_at: string;
              stock_source: string;
              is_stale: number;
            }>(
              `SELECT physical_quantity, reserved_quantity, safety_buffer_qty,
                      last_verified_at, stock_source, is_stale
               FROM inventory
               WHERE warehouse_id = ? AND product_id = ?${lockClause(tx)}`,
              [String(act.source_warehouse_id), String(act.product_id)],
            );
            const availableAtp = srcInv ? computeAvailableToPromise(srcInv) : 0;
            if (!srcInv || availableAtp < qty) {
              await tx.run("UPDATE recovery_plans SET status = 'STALE' WHERE id = ?", [planId]);
              return {
                staleError: {
                  warehouse_id: String(act.source_warehouse_id),
                  required_atp: qty,
                  available_atp: availableAtp,
                },
              };
            }
          }
        }

        let executedCount = 0;
        let failedCount = 0;
        let replanDisruptionId: string | null = null;
        let auditLogId = "";

        const destWarehouseId = actions[0]?.dest_warehouse_id
          ? String(actions[0].dest_warehouse_id)
          : "WH-SCR";
        const productId = actions[0]?.product_id ? String(actions[0].product_id) : "SKU-A4-WHT";

        for (let idx = 0; idx < actions.length; idx += 1) {
          const act = actions[idx];
          if (
            body.simulate_failure_action_index !== null &&
            body.simulate_failure_action_index !== undefined &&
            body.simulate_failure_action_index === idx
          ) {
            failedCount += 1;
            await tx.run(
              "UPDATE recovery_actions SET status = 'FAILED', failure_reason = ? WHERE id = ?",
              ["Simulated carrier/transfer execution failure", String(act.id)],
            );
            continue;
          }

          const qty = Number(act.quantity);
          if (String(act.action_type) === "WAREHOUSE_TRANSFER" && act.source_warehouse_id) {
            await tx.run(
              "UPDATE inventory SET physical_quantity = physical_quantity - ? WHERE warehouse_id = ? AND product_id = ?",
              [qty, String(act.source_warehouse_id), String(act.product_id)],
            );
            await tx.run(
              "UPDATE inventory SET physical_quantity = physical_quantity + ? WHERE warehouse_id = ? AND product_id = ?",
              [qty, String(act.dest_warehouse_id), String(act.product_id)],
            );
          } else if (String(act.action_type) === "ALT_SUPPLIER_PO") {
            await tx.run(
              "UPDATE inventory SET physical_quantity = physical_quantity + ? WHERE warehouse_id = ? AND product_id = ?",
              [qty, String(act.dest_warehouse_id), String(act.product_id)],
            );
          }
          executedCount += 1;
          await tx.run("UPDATE recovery_actions SET status = 'EXECUTED' WHERE id = ?", [
            String(act.id),
          ]);
        }

        // Reserve newly available destination stock only up to protected order demand while preserving safety buffers
        const protectedNums = JSON.parse(String(plan.protected_order_numbers ?? "[]")) as string[];
        if (protectedNums.length > 0 && failedCount === 0) {
          const placeholders = protectedNums.map(() => "?").join(", ");
          const protectedItems = await tx.all<{
            item_id: string;
            quantity: number;
            allocated_qty: number;
          }>(
            `SELECT coi.id AS item_id, coi.quantity, coi.allocated_qty
             FROM customer_orders co
             JOIN customer_order_items coi ON coi.order_id = co.id
             WHERE co.order_number IN (${placeholders}) AND coi.product_id = ?${lockClause(tx, "coi")}`,
            [...protectedNums, productId],
          );

          let newlyAllocatedUnits = 0;
          for (const item of protectedItems) {
            const unallocated = Math.max(0, item.quantity - item.allocated_qty);
            newlyAllocatedUnits += unallocated;
            if (unallocated > 0) {
              await tx.run("UPDATE customer_order_items SET allocated_qty = ? WHERE id = ?", [
                item.quantity,
                item.item_id,
              ]);
            }
          }

          const destInv = await tx.get<{
            physical_quantity: number;
            reserved_quantity: number;
            safety_buffer_qty: number;
          }>(
            `SELECT physical_quantity, reserved_quantity, safety_buffer_qty
             FROM inventory WHERE warehouse_id = ? AND product_id = ?${lockClause(tx)}`,
            [destWarehouseId, productId],
          );
          if (destInv && newlyAllocatedUnits > 0) {
            const maxReservable = Math.max(
              destInv.reserved_quantity,
              destInv.physical_quantity - destInv.safety_buffer_qty,
            );
            const nextReserved = Math.min(
              maxReservable,
              destInv.reserved_quantity + newlyAllocatedUnits,
            );
            await tx.run(
              "UPDATE inventory SET reserved_quantity = ? WHERE warehouse_id = ? AND product_id = ?",
              [nextReserved, destWarehouseId, productId],
            );
          }
        }

        const nextPlanStatus =
          failedCount === 0
            ? "EXECUTING"
            : executedCount > 0
              ? "PARTIALLY_EXECUTED"
              : "FAILED";

        await tx.run("UPDATE recovery_plans SET status = ? WHERE id = ?", [
          nextPlanStatus,
          planId,
        ]);

        if (failedCount > 0) {
          const parent = await tx.get<Record<string, unknown>>(
            "SELECT * FROM disruption_events WHERE id = ?",
            [String(plan.disruption_id)],
          );
          if (parent) {
            replanDisruptionId = `dis_${randomUUID().slice(0, 10)}`;
            await tx.run(
              `INSERT INTO disruption_events (
                id, source_type, extraction_mode, raw_payload, supplier_id, po_id, product_id,
                affected_qty, original_delivery, revised_delivery, delay_days, reason,
                field_confidences, validation_errors, parent_disruption_id, status, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                replanDisruptionId,
                "MANUAL",
                "HUMAN_CONFIRMED",
                `Secondary failure during execution of ${planId}`,
                parent.supplier_id ? String(parent.supplier_id) : null,
                parent.po_id ? String(parent.po_id) : null,
                parent.product_id ? String(parent.product_id) : null,
                parent.affected_qty !== null ? Number(parent.affected_qty) : null,
                parent.original_delivery ? String(parent.original_delivery) : null,
                parent.revised_delivery ? String(parent.revised_delivery) : null,
                parent.delay_days !== null ? Number(parent.delay_days) : null,
                "Secondary action failure triggered re-planning",
                "{}",
                "[]",
                String(plan.disruption_id),
                "ANALYZED",
                new Date().toISOString(),
              ],
            );
          }
        }

        auditLogId = await appendAuditLog(tx, {
          actor: "execution-engine",
          entityType: "recovery_plan",
          entityId: planId,
          action: "PLAN_EXECUTE",
          previousState: { status: "APPROVED" },
          newState: {
            status: nextPlanStatus,
            executed_actions: executedCount,
            failed_actions: failedCount,
            is_simulated: body.simulate_execution,
          },
        });

        const invRows = await tx.all<{
          warehouse_code: string;
          sku: string;
          physical_quantity: number;
          reserved_quantity: number;
          safety_buffer_qty: number;
          last_verified_at: string;
          stock_source: string;
          is_stale: number;
        }>(
          `SELECT w.code AS warehouse_code, p.sku, i.physical_quantity, i.reserved_quantity,
                  i.safety_buffer_qty, i.last_verified_at, i.stock_source, i.is_stale
           FROM inventory i
           JOIN warehouses w ON w.id = i.warehouse_id
           JOIN products p ON p.id = i.product_id
           WHERE p.sku = ? OR p.id = ?
           ORDER BY w.code ASC`,
          [productId, productId],
        );

        const finalStatus =
          failedCount === 0
            ? ("EXECUTING" as const)
            : executedCount > 0
              ? ("PARTIALLY_EXECUTED" as const)
              : ("FAILED" as const);

        const responsePayload: z.infer<typeof PlanExecuteResponseSchema> = {
          plan_id: planId,
          plan_status: finalStatus,
          is_simulated: body.simulate_execution,
          idempotent_replay: false,
          executed_actions: executedCount,
          failed_actions: failedCount,
          replan_disruption_id: replanDisruptionId,
          updated_inventory: invRows.map((row) => ({
            warehouse_code: row.warehouse_code,
            sku: row.sku,
            physical: row.physical_quantity,
            reserved: row.reserved_quantity,
            safety_buffer_qty: row.safety_buffer_qty,
            available_to_promise: computeAvailableToPromise(row),
          })),
          audit_log_id: auditLogId,
        };

        await tx.run(
          "INSERT INTO idempotency_records (idempotency_key, operation, entity_id, response_payload, created_at) VALUES (?, ?, ?, ?, ?)",
          [
            body.idempotency_key,
            "PLAN_EXECUTE",
            planId,
            JSON.stringify(responsePayload),
            new Date().toISOString(),
          ],
        );

        return { payload: responsePayload };
      });

      if (txResult.staleError) {
        throw new ApiError(
          409,
          "STALE_PLAN",
          "Insufficient source warehouse ATP during execution revalidation; regenerate recovery plans.",
          {
            plan_id: planId,
            ...txResult.staleError,
          },
        );
      }

      return txResult.payload;
    },
  );

  r.post(
    "/api/v1/plans/:planId/verify",
    {
      schema: {
        tags: ["plans"],
        params: z.object({ planId: z.string() }),
        body: PlanVerifyRequestSchema.optional(),
        response: { 200: PlanVerifyResponseSchema },
      },
    },
    async (request) => {
      const { planId } = request.params;
      const body = request.body ?? {
        simulate_delivery_confirmation: true,
        secondary_disruption: false,
      };

      const plan = await db.get<Record<string, unknown>>(
        "SELECT * FROM recovery_plans WHERE id = ?",
        [planId],
      );
      if (!plan) {
        throw new ApiError(404, "NOT_FOUND", `Recovery plan ${planId} not found`);
      }
      const status = String(plan.status);
      if (status !== "EXECUTING" && status !== "PARTIALLY_EXECUTED") {
        throw new ApiError(
          422,
          "INVALID_STATE_TRANSITION",
          `Plan ${planId} must be EXECUTING or PARTIALLY_EXECUTED before verification (current: ${status}).`,
          { plan_id: planId, current_status: status },
        );
      }

      const protectedOrders = JSON.parse(String(plan.protected_order_numbers ?? "[]")) as string[];
      const atRiskOrders = JSON.parse(String(plan.at_risk_order_numbers ?? "[]")) as string[];
      const failed = body.secondary_disruption || !body.simulate_delivery_confirmation;

      let replanDisruptionId: string | null = null;
      let auditLogId = "";

      await db.transaction(async (tx) => {
        if (failed) {
          await tx.run("UPDATE recovery_plans SET status = 'FAILED' WHERE id = ?", [planId]);
          const parent = await tx.get<Record<string, unknown>>(
            "SELECT * FROM disruption_events WHERE id = ?",
            [String(plan.disruption_id)],
          );
          if (parent) {
            replanDisruptionId = `dis_${randomUUID().slice(0, 10)}`;
            await tx.run(
              `INSERT INTO disruption_events (
                id, source_type, extraction_mode, raw_payload, supplier_id, po_id, product_id,
                affected_qty, original_delivery, revised_delivery, delay_days, reason,
                field_confidences, validation_errors, parent_disruption_id, status, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [
                replanDisruptionId,
                "MANUAL",
                "HUMAN_CONFIRMED",
                `Secondary disruption during verification of ${planId}`,
                parent.supplier_id ? String(parent.supplier_id) : null,
                parent.po_id ? String(parent.po_id) : null,
                parent.product_id ? String(parent.product_id) : null,
                parent.affected_qty !== null ? Number(parent.affected_qty) : null,
                parent.original_delivery ? String(parent.original_delivery) : null,
                parent.revised_delivery ? String(parent.revised_delivery) : null,
                parent.delay_days !== null ? Number(parent.delay_days) : null,
                "Secondary disruption detected at verification",
                "{}",
                "[]",
                String(plan.disruption_id),
                "ANALYZED",
                new Date().toISOString(),
              ],
            );
          }
        } else {
          await tx.run("UPDATE recovery_plans SET status = 'VERIFIED' WHERE id = ?", [planId]);
          await tx.run("UPDATE disruption_events SET status = 'RESOLVED' WHERE id = ?", [
            String(plan.disruption_id),
          ]);
          for (const ordNum of protectedOrders) {
            await tx.run("UPDATE customer_orders SET status = 'PROTECTED' WHERE order_number = ?", [
              ordNum,
            ]);
          }
        }

        auditLogId = await appendAuditLog(tx, {
          actor: "verification-engine",
          entityType: "recovery_plan",
          entityId: planId,
          action: failed ? "PLAN_VERIFY_FAILED" : "PLAN_VERIFIED",
          previousState: { status },
          newState: {
            status: failed ? "FAILED" : "VERIFIED",
            is_simulated: true,
            replan_disruption_id: replanDisruptionId,
          },
        });
      });

      return {
        plan_id: planId,
        plan_status: failed ? ("FAILED" as const) : ("VERIFIED" as const),
        recovery_status: failed ? ("FAILED" as const) : ("VERIFIED" as const),
        is_simulated: true,
        protected_orders: failed ? [] : protectedOrders,
        still_at_risk_orders: failed ? [...protectedOrders, ...atRiskOrders] : atRiskOrders,
        replan_disruption_id: replanDisruptionId,
        audit_log_id: auditLogId,
      };
    },
  );
}
