import { ChevronRight, Compass, Lock, CheckCircle2, Circle } from "lucide-react";
import { useState } from "react";
import type {
  DisruptionRecord,
  GeneratePlansResponse,
  ImpactSummary,
  RecoveryPlan,
  SimulateDisruptionResponse,
} from "@/api/types";
import { cn } from "@/lib/utils";

interface JudgeExperienceBarProps {
  disruption: DisruptionRecord | null;
  impactSummary: ImpactSummary | null;
  ordersAtRiskCount: number;
  simulationResult: SimulateDisruptionResponse | null;
  plansResult: GeneratePlansResponse | null;
  selectedPlan: RecoveryPlan | null;
}

interface JudgeStep {
  id: string;
  title: string;
  targetId: string;
  status: "completed" | "ready" | "blocked";
  hint: string;
}

export function JudgeExperienceBar({
  disruption,
  impactSummary,
  ordersAtRiskCount,
  simulationResult,
  plansResult,
  selectedPlan,
}: JudgeExperienceBarProps) {
  const [activeStepId, setActiveStepId] = useState<string>("incident");

  const needsConfirm =
    disruption?.status === "NEEDS_CONFIRMATION" || disruption?.requires_confirmation === true;
  const planStatus = selectedPlan?.status;
  const isApproved =
    planStatus === "APPROVED" ||
    planStatus === "EXECUTING" ||
    planStatus === "PARTIALLY_EXECUTED" ||
    planStatus === "VERIFIED";

  const steps: JudgeStep[] = [
    {
      id: "incident",
      title: "1. INCIDENT",
      targetId: "section-incident-intake",
      status: disruption && !needsConfirm ? "completed" : "ready",
      hint: !disruption
        ? "Ingest a supplier delay notice (Email, PDF, or Preset) in Disruption Intake."
        : needsConfirm
          ? "Disruption extracted — operator confirmation is required before solver planning."
          : `Confirmed ${disruption.po_number ?? disruption.id} (+${disruption.delay_days ?? "?"}d delay).`,
    },
    {
      id: "impact",
      title: "2. IMPACT",
      targetId: "section-blast-radius",
      status: !disruption || needsConfirm ? "blocked" : impactSummary ? "completed" : "ready",
      hint:
        !disruption || needsConfirm
          ? "Blocked: Ingest and confirm a disruption first to unlock Blast-Radius & Customer Impact."
          : `Impact mapped: ${ordersAtRiskCount} order(s) at risk, ${impactSummary?.net_shortfall_boxes ?? 0} boxes net shortfall.`,
    },
    {
      id: "simulation",
      title: "3. SIMULATION",
      targetId: "section-what-if",
      status: !disruption || needsConfirm ? "blocked" : simulationResult ? "completed" : "ready",
      hint:
        !disruption || needsConfirm
          ? "Blocked: Confirm the disruption to run stateless 2–14 day What-If delay simulations."
          : simulationResult
            ? `Simulated ${simulationResult.diff_from_baseline.simulated_delay_days}d delay (${simulationResult.diff_from_baseline.newly_at_risk_orders.length} newly at-risk order(s)).`
            : "Test 5d → 7d delay sensitivity in the What-If Simulator without mutating baseline stock.",
    },
    {
      id: "recovery",
      title: "4. RECOVERY OPTIONS",
      targetId: "section-recovery-arena",
      status:
        !disruption || needsConfirm
          ? "blocked"
          : plansResult && plansResult.feasible_count > 0
            ? "completed"
            : "ready",
      hint:
        !disruption || needsConfirm
          ? "Blocked: Confirm the disruption before generating HiGHS MILP recovery plans."
          : plansResult
            ? `${plansResult.feasible_count} feasible MILP plan(s) ready for trade-off comparison.`
            : "Click Generate Plans in the Recovery Decision Arena to compute feasible options.",
    },
    {
      id: "approval",
      title: "5. APPROVAL",
      targetId: "section-recovery-arena",
      status:
        !plansResult || plansResult.feasible_count === 0
          ? "blocked"
          : isApproved
            ? "completed"
            : "ready",
      hint:
        !plansResult || plansResult.feasible_count === 0
          ? "Blocked: Generate feasible recovery plans before manager approval."
          : isApproved
            ? `Plan ${selectedPlan?.id} approved. Proceed to Execute in the lifecycle bar.`
            : "Review $2,500 threshold and approve or reject the selected plan manually.",
    },
    {
      id: "verification",
      title: "6. VERIFICATION",
      targetId: "section-mission-timeline",
      status:
        !isApproved
          ? "blocked"
          : planStatus === "VERIFIED"
            ? "completed"
            : "ready",
      hint: !isApproved
        ? "Blocked: Approve and execute a recovery plan before running independent verification."
        : planStatus === "VERIFIED"
          ? "Recovery independently verified and logged to the Audit Ledger."
          : "Execute the approved plan, then click Verify Recovery to confirm operational outcome.",
    },
  ];

  const activeStep = steps.find((s) => s.id === activeStepId) ?? steps[0];

  const handleSelectStep = (step: JudgeStep) => {
    setActiveStepId(step.id);
    const el = document.getElementById(step.targetId);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  return (
    <div className="rounded-xl border border-[#2D2929] bg-[#1B1919] px-4 py-3 shadow-[0_2px_10px_rgba(16,39,71,0.04)]">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#2D2929]/70">
        <div className="flex items-center gap-2">
          <span className="flex h-6 w-6 items-center justify-center rounded-md bg-[#461921] text-[#00A3FE]">
            <Compass className="h-3.5 w-3.5" aria-hidden="true" />
          </span>
          <span className="text-xs font-bold uppercase tracking-wider text-[#FAF7F7]">
            Judge Experience Walkthrough
          </span>
          <span className="hidden sm:inline text-[11px] text-[#B2ACAD]">
            Click any stage to focus &amp; inspect live readiness
          </span>
        </div>
        <span className="text-[11px] font-medium text-[#B2ACAD]">{activeStep.hint}</span>
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {steps.map((step, idx) => {
          const isActive = step.id === activeStepId;
          const Icon =
            step.status === "completed"
              ? CheckCircle2
              : step.status === "blocked"
                ? Lock
                : Circle;
          return (
            <div key={step.id} className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleSelectStep(step)}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-semibold transition-all cursor-pointer",
                  isActive
                    ? "border-[#00A3FE] bg-[#461921] text-[#FAF7F7] shadow-2xs"
                    : step.status === "completed"
                      ? "border-[#61DF84]/35 bg-[#61DF84]/10 text-[#61DF84] hover:bg-[#61DF84]/15"
                      : step.status === "blocked"
                        ? "border-[#2D2929] bg-[#232020] text-[#8A8384] hover:text-[#B2ACAD]"
                        : "border-[#2D2929] bg-[#1B1919] text-[#FAF7F7] hover:border-[#00A3FE]/50",
                )}
              >
                <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
                <span>{step.title}</span>
              </button>
              {idx < steps.length - 1 && (
                <ChevronRight className="h-3.5 w-3.5 text-[#8A8384] hidden sm:block" aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
