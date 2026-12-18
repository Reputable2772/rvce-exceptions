import { GoogleGenAI } from "@google/genai";
import type { RecoveryActionDto, RecoveryPlanDto } from "../schemas/plans.js";

function isDemoMode(): boolean {
  const raw = (process.env.DEMO_MODE ?? "false").trim().toLowerCase();
  return raw === "1" || raw === "true" || raw === "yes";
}

export function buildDeterministicPlanExplanation(
  plan: Omit<RecoveryPlanDto, "why_explanation">,
  localAtpBoxes: number,
  warehouseCode: string,
  approvalThresholdUsd: number,
): string {
  const actionParts = plan.actions.map((a: RecoveryActionDto) => {
    if (a.action_type === "WAREHOUSE_TRANSFER") {
      return `${a.quantity} ATP boxes from ${a.source} ($${a.cost_usd.toLocaleString("en-US")}, ${a.eta_hours}h)`;
    }
    return `${a.quantity} hotshot boxes from ${a.source} ($${a.cost_usd.toLocaleString("en-US")}, ${a.eta_hours}h)`;
  });

  const actionSummary =
    actionParts.length > 0
      ? actionParts.join(" + ")
      : "0 external recovery actions (covered by local stock)";
  const overrideNote = plan.requires_manager_override
    ? ` Requires manager override (cost $${plan.estimated_cost_usd.toLocaleString("en-US")} > $${approvalThresholdUsd.toLocaleString("en-US")} or relaxed constraints).`
    : "";
  const riskNote =
    plan.at_risk_order_numbers.length > 0
      ? ` Orders still at risk: ${plan.at_risk_order_numbers.join(", ")}.`
      : " Protects 100% of affected customer orders before SLA deadlines.";
  const relaxedNote = plan.is_relaxed
    ? ` [RELAXED: ${plan.relaxed_constraints.join("; ")}]`
    : "";

  return `${plan.objective}: ${actionSummary} plus ${localAtpBoxes} local ATP boxes at ${warehouseCode}. Total cost $${plan.estimated_cost_usd.toLocaleString("en-US")} in ${plan.completion_hours}h (${plan.orders_protected_count} protected, ${plan.orders_at_risk_count} at risk).${riskNote}${overrideNote}${relaxedNote}`;
}

export async function explainRecoveryPlan(
  plan: Omit<RecoveryPlanDto, "why_explanation">,
  localAtpBoxes: number,
  warehouseCode: string,
  approvalThresholdUsd: number,
): Promise<string> {
  const deterministic = buildDeterministicPlanExplanation(
    plan,
    localAtpBoxes,
    warehouseCode,
    approvalThresholdUsd,
  );
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
  if (isDemoMode() || apiKey.length === 0) {
    return deterministic;
  }

  const ai = new GoogleGenAI({ apiKey });
  const model = process.env.GEMINI_MODEL ?? "gemini-2.5-flash";
  const prompt =
    "Write a concise 2-sentence operations explanation grounded strictly in these exact numbers (do not alter any number or order ID):\n" +
    deterministic;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const resp = await ai.models.generateContent({
        model,
        contents: prompt,
        config: { abortSignal: controller.signal },
      });
      const text = resp.text?.trim();
      if (text) {
        return text;
      }
    } catch {
      // Retry once then fall back to deterministic grounded summary
    } finally {
      clearTimeout(timer);
    }
  }
  return deterministic;
}
