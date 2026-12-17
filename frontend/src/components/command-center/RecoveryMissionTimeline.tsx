import { CheckCircle2, Circle, Clock, Lock, XCircle } from "lucide-react";
import type {
  DisruptionRecord,
  GeneratePlansResponse,
  ImpactSummary,
  RecoveryPlan,
} from "@/api/types";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatTimestamp } from "@/lib/formatters";
import { cn } from "@/lib/utils";

interface RecoveryMissionTimelineProps {
  disruption: DisruptionRecord | null;
  impactSummary: ImpactSummary | null;
  ordersAtRiskCount: number;
  plansResult: GeneratePlansResponse | null;
  selectedPlan: RecoveryPlan | null;
  auditCount?: number;
}

type StageState = "completed" | "active" | "blocked" | "failed" | "pending";

interface MissionStage {
  id: string;
  label: string;
  state: StageState;
  detail: string;
  timestamp?: string | null;
}

function getStateStyle(state: StageState) {
  switch (state) {
    case "completed":
      return {
        icon: CheckCircle2,
        ring: "border-[#61DF84]/40 bg-[#61DF84]/10 text-[#61DF84]",
        badge: "text-[#61DF84]",
        label: "Completed",
      };
    case "active":
      return {
        icon: Clock,
        ring: "border-[#00A3FE]/50 bg-[#461921] text-[#00A3FE]",
        badge: "text-[#00A3FE]",
        label: "In Progress",
      };
    case "blocked":
      return {
        icon: Lock,
        ring: "border-[#FFC047]/50 bg-[#FFC047]/12 text-[#B87414]",
        badge: "text-[#B87414]",
        label: "Blocked",
      };
    case "failed":
      return {
        icon: XCircle,
        ring: "border-[#FF676F]/50 bg-[#FF676F]/12 text-[#FF676F]",
        badge: "text-[#FF676F]",
        label: "Failed",
      };
    default:
      return {
        icon: Circle,
        ring: "border-[#2D2929] bg-[#232020] text-[#8A8384]",
        badge: "text-[#8A8384]",
        label: "Pending",
      };
  }
}

export function RecoveryMissionTimeline({
  disruption,
  impactSummary,
  ordersAtRiskCount,
  plansResult,
  selectedPlan,
  auditCount = 0,
}: RecoveryMissionTimelineProps) {
  const needsConfirm =
    disruption?.status === "NEEDS_CONFIRMATION" || disruption?.requires_confirmation === true;
  const planStatus = selectedPlan?.status;

  const isApprovedOrBeyond =
    planStatus === "APPROVED" ||
    planStatus === "EXECUTING" ||
    planStatus === "PARTIALLY_EXECUTED" ||
    planStatus === "VERIFIED";

  const isExecutedOrBeyond =
    planStatus === "EXECUTING" ||
    planStatus === "PARTIALLY_EXECUTED" ||
    planStatus === "VERIFIED";

  const stages: MissionStage[] = [
    {
      id: "received",
      label: "1. Disruption Received",
      state: disruption ? "completed" : "pending",
      detail: disruption ? `${disruption.source_type} • ${disruption.id}` : "Awaiting intake",
      timestamp: disruption?.created_at,
    },
    {
      id: "extracted",
      label: "2. Info Extracted",
      state: disruption ? "completed" : "pending",
      detail: disruption ? disruption.extraction_mode ?? "Structured" : "Not extracted",
      timestamp: disruption?.created_at,
    },
    {
      id: "confirmed",
      label: "3. Critical Fields Confirmed",
      state: !disruption ? "pending" : needsConfirm ? "blocked" : "completed",
      detail: !disruption
        ? "Waiting"
        : needsConfirm
          ? "Operator confirmation required"
          : disruption.confirmed_by ?? "Confirmed",
      timestamp: disruption?.confirmed_at,
    },
    {
      id: "impact",
      label: "4. Impact Calculated",
      state: !disruption
        ? "pending"
        : needsConfirm
          ? "blocked"
          : impactSummary
            ? "completed"
            : "active",
      detail: impactSummary
        ? `${ordersAtRiskCount} at risk • ${impactSummary.net_shortfall_boxes} shortfall`
        : needsConfirm
          ? "Blocked by confirmation gate"
          : "Ready to analyze",
    },
    {
      id: "plans",
      label: "5. Recovery Options",
      state: !disruption || needsConfirm
        ? "pending"
        : plansResult
          ? plansResult.feasible_count > 0
            ? "completed"
            : "blocked"
          : "pending",
      detail: plansResult
        ? `${plansResult.feasible_count} feasible plan(s)`
        : "Generate MILP plans",
    },
    {
      id: "approval",
      label: "6. Manager Approval",
      state:
        planStatus === "REJECTED"
          ? "failed"
          : isApprovedOrBeyond
            ? "completed"
            : plansResult && plansResult.feasible_count > 0
              ? "active"
              : "pending",
      detail: planStatus ? planStatus.replace(/_/g, " ") : "Awaiting decision",
    },
    {
      id: "execution",
      label: "7. Execution",
      state:
        planStatus === "FAILED"
          ? "failed"
          : planStatus === "PARTIALLY_EXECUTED"
            ? "blocked"
            : planStatus === "EXECUTING"
              ? "active"
              : planStatus === "VERIFIED"
                ? "completed"
                : isApprovedOrBeyond
                  ? "active"
                  : "pending",
      detail: isExecutedOrBeyond
        ? planStatus!.replace(/_/g, " ")
        : isApprovedOrBeyond
          ? "Ready to execute"
          : "Requires approval",
    },
    {
      id: "verification",
      label: "8. Verification",
      state:
        planStatus === "VERIFIED"
          ? "completed"
          : planStatus === "FAILED"
            ? "failed"
            : isExecutedOrBeyond
              ? "active"
              : "pending",
      detail: planStatus === "VERIFIED" ? "Recovery verified" : "Separate verification step",
    },
    {
      id: "audit",
      label: "9. Audit Record",
      state: auditCount > 0 ? "completed" : "pending",
      detail: auditCount > 0 ? `${auditCount} logged event(s)` : "Append-only ledger",
    },
  ];

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle>Recovery Mission Timeline</CardTitle>
        <CardDescription>
          End-to-end operational lifecycle from disruption intake to independent verification and audit logging.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <ol className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 lg:grid-cols-9">
          {stages.map((stage) => {
            const meta = getStateStyle(stage.state);
            const Icon = meta.icon;
            return (
              <li
                key={stage.id}
                className="flex flex-col justify-between rounded-xl border border-[#2D2929] bg-[#232020] p-3 text-left"
              >
                <div>
                  <div className="flex items-center justify-between gap-1.5">
                    <span
                      className={cn(
                        "flex h-6 w-6 shrink-0 items-center justify-center rounded-full border",
                        meta.ring,
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                    <span className={cn("text-[9px] font-bold uppercase tracking-wider", meta.badge)}>
                      {meta.label}
                    </span>
                  </div>
                  <p className="mt-2 text-[11px] font-bold text-[#FAF7F7] leading-snug">
                    {stage.label}
                  </p>
                  <p className="mt-1 text-[10px] text-[#B2ACAD] leading-snug">{stage.detail}</p>
                </div>
                {stage.timestamp && (
                  <p className="mt-2 font-mono text-[9px] text-[#8A8384] truncate">
                    {formatTimestamp(stage.timestamp)}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
