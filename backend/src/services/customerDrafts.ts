import { randomUUID } from "node:crypto";
import type { DbAdapter } from "../db/client.js";
import { ApiError } from "../schemas/common.js";

export interface CustomerCommunicationDraft {
  id: string;
  plan_id: string;
  order_number: string;
  customer_name: string;
  subject: string;
  body: string;
  estimated_delivery: string;
  status: "DRAFT";
  created_at: string;
}

interface VerifiedPlanRow extends Record<string, unknown> {
  id: string;
  status: string;
  completion_hours: number;
  protected_order_numbers: string;
  at_risk_order_numbers: string;
  disruption_id: string;
  revised_delivery: string | null;
  reason: string | null;
}

interface CustomerOrderRow extends Record<string, unknown> {
  order_number: string;
  customer_name: string;
  delivery_deadline: string;
}

function addHours(date: Date, hours: number): string {
  return new Date(date.getTime() + Math.max(0, hours) * 3_600_000).toISOString();
}

function dateLabel(isoDate: string): string {
  return new Date(isoDate).toLocaleDateString("en-US", { timeZone: "UTC", dateStyle: "long" });
}

/** Create and persist unsent customer updates for the orders represented on a verified plan. */
export async function createCustomerDrafts(
  db: DbAdapter,
  planId: string,
  now: Date = new Date(),
): Promise<CustomerCommunicationDraft[]> {
  const plan = await db.get<VerifiedPlanRow>(
    `SELECT p.id, p.status, p.completion_hours, p.protected_order_numbers,
            p.at_risk_order_numbers, p.disruption_id, d.revised_delivery, d.reason
     FROM recovery_plans p JOIN disruption_events d ON d.id = p.disruption_id
     WHERE p.id = ?`,
    [planId],
  );
  if (!plan) throw new ApiError(404, "NOT_FOUND", `Recovery plan ${planId} not found`);
  if (plan.status !== "VERIFIED") {
    throw new ApiError(422, "INVALID_STATE_TRANSITION", "Customer drafts can be generated only after the recovery plan is verified.", {
      plan_id: planId,
      current_status: plan.status,
    });
  }

  const protectedOrders = JSON.parse(plan.protected_order_numbers) as string[];
  const atRiskOrders = JSON.parse(plan.at_risk_order_numbers) as string[];
  const orderNumbers = [...new Set([...protectedOrders, ...atRiskOrders])];
  if (orderNumbers.length === 0) return [];
  const placeholders = orderNumbers.map(() => "?").join(", ");
  const orders = await db.all<CustomerOrderRow>(
    `SELECT order_number, customer_name, delivery_deadline
     FROM customer_orders WHERE order_number IN (${placeholders}) ORDER BY delivery_deadline, order_number`,
    orderNumbers,
  );
  const estimatedDelivery = addHours(now, Number(plan.completion_hours));
  const atRisk = new Set(atRiskOrders);
  const createdAt = now.toISOString();
  const drafts = orders.map((order): CustomerCommunicationDraft => {
    const remainsAtRisk = atRisk.has(order.order_number);
    const updatedEta = remainsAtRisk && plan.revised_delivery
      ? `${plan.revised_delivery}T00:00:00.000Z`
      : estimatedDelivery;
    const arrivalText = dateLabel(updatedEta);
    const context = plan.reason ? ` The supplier reported: ${plan.reason}.` : "";
    const outcome = remainsAtRisk
      ? `Our recovery plan has been verified, but your order remains at risk. We currently expect delivery by ${arrivalText}.`
      : `Our recovery plan has been verified, and we currently expect your order to be fulfilled by ${arrivalText}.`;
    return {
      id: `drf_${randomUUID().slice(0, 12)}`,
      plan_id: planId,
      order_number: order.order_number,
      customer_name: String(order.customer_name),
      subject: `Delivery update for order ${order.order_number}`,
      body: `Hello ${String(order.customer_name)},\n\nWe are contacting you with an update about order ${order.order_number}.${context} ${outcome} We apologize for the disruption and will share further updates if the timing changes.\n\nDunder Mifflin Customer Operations`,
      estimated_delivery: updatedEta,
      status: "DRAFT",
      created_at: createdAt,
    };
  });

  await db.transaction(async (tx) => {
    for (const draft of drafts) {
      await tx.run(
        `INSERT INTO audit_logs (id, actor, entity_type, entity_id, action, previous_state, new_state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          `aud_${randomUUID().slice(0, 12)}`,
          "customer-draft-generator",
          "customer_draft",
          draft.id,
          "CUSTOMER_DRAFT_CREATED",
          null,
          JSON.stringify(draft),
          createdAt,
        ],
      );
    }
  });
  return drafts;
}
