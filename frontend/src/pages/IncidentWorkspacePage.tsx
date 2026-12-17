import { motion } from "framer-motion";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useAuditLogsQuery } from "@/api/audit";
import { useBlastRadiusQuery } from "@/api/disruptions";
import { useOverviewQuery } from "@/api/overview";
import type {
  DisruptionIngestResponse,
  DisruptionRecord,
  GeneratePlansResponse,
  RecoveryPlan,
  SimulateDisruptionResponse,
} from "@/api/types";
import { CustomerImpactSpotlight } from "@/components/command-center/CustomerImpactSpotlight";
import { DisruptionIntakePanel } from "@/components/command-center/DisruptionIntakePanel";
import { JudgeExperienceBar } from "@/components/command-center/JudgeExperienceBar";
import { RecoveryMissionTimeline } from "@/components/command-center/RecoveryMissionTimeline";
import { RecoveryPlansWorkspace } from "@/components/command-center/RecoveryPlansWorkspace";
import { WhatIfSimulatorPanel } from "@/components/command-center/WhatIfSimulatorPanel";
import { StatusPill } from "@/components/layout/StatusPill";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const BlastRadiusGraph = lazy(() =>
  import("@/components/command-center/BlastRadiusGraph").then((m) => ({
    default: m.BlastRadiusGraph,
  })),
);

const ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 6 },
  visible: { opacity: 1, y: 0, transition: { duration: 0.16, ease: [0.16, 1, 0.3, 1] as const } },
};

export function IncidentWorkspacePage() {
  const { data: auditData } = useAuditLogsQuery();
  const { data: overview, isLoading: overviewLoading } = useOverviewQuery();

  const [selectedDisruption, setSelectedDisruption] = useState<DisruptionRecord | null>(null);
  const [ingestSnapshot, setIngestSnapshot] = useState<DisruptionIngestResponse | null>(null);
  const [simulationResult, setSimulationResult] = useState<SimulateDisruptionResponse | null>(null);
  const [selectedGraphNodeId, setSelectedGraphNodeId] = useState<string | null>(null);
  const [plansSnapshot, setPlansSnapshot] = useState<GeneratePlansResponse | null>(null);
  const [selectedPlanSnapshot, setSelectedPlanSnapshot] = useState<RecoveryPlan | null>(null);
  const [stageTab, setStageTab] = useState("all");

  useEffect(() => {
    if (!selectedDisruption && overview?.active_disruptions?.length) {
      setSelectedDisruption(overview.active_disruptions[0]);
    }
  }, [overview, selectedDisruption]);

  const activeDisruptionId = selectedDisruption?.id ?? null;
  const canQueryBlastRadius =
    Boolean(activeDisruptionId) && selectedDisruption?.status !== "NEEDS_CONFIRMATION";

  const {
    data: blastRadiusData,
    isLoading: blastLoading,
    error: blastError,
    refetch: refetchBlast,
  } = useBlastRadiusQuery(activeDisruptionId, canQueryBlastRadius);

  const handleDisruptionResult = useCallback((res: DisruptionIngestResponse) => {
    setSelectedDisruption(res.disruption);
    setIngestSnapshot(res);
    setSimulationResult(null);
    setSelectedGraphNodeId(null);
  }, []);

  const handlePlansSnapshot = useCallback(
    (plans: GeneratePlansResponse | null, selected: RecoveryPlan | null) => {
      setPlansSnapshot(plans);
      setSelectedPlanSnapshot(selected);
    },
    [],
  );

  const handleSelectReplanDisruption = useCallback(
    (replanId: string) => {
      const found = overview?.active_disruptions?.find((d) => d.id === replanId);
      if (found) {
        setSelectedDisruption(found);
      } else {
        setSelectedDisruption({
          id: replanId,
          source_type: "MANUAL",
          supplier_id: null,
          po_number: null,
          sku: null,
          affected_qty: null,
          original_delivery: null,
          revised_delivery: null,
          delay_days: null,
          requires_confirmation: false,
          field_confidences: {},
          validation_errors: [],
          status: "ANALYZED",
        });
      }
      setSimulationResult(null);
      setSelectedGraphNodeId(null);
    },
    [overview],
  );

  const resolvedGraph = useMemo(() => {
    if (blastRadiusData?.blast_radius) return blastRadiusData.blast_radius;
    return ingestSnapshot?.blast_radius ?? null;
  }, [blastRadiusData, ingestSnapshot]);

  const resolvedImpact = useMemo(() => {
    if (simulationResult?.impact_summary) return simulationResult.impact_summary;
    if (blastRadiusData?.impact_summary) return blastRadiusData.impact_summary;
    return ingestSnapshot?.impact_summary ?? null;
  }, [simulationResult, blastRadiusData, ingestSnapshot]);

  const resolvedOrders = useMemo(() => {
    if (simulationResult?.affected_orders) return simulationResult.affected_orders;
    if (blastRadiusData?.affected_orders) return blastRadiusData.affected_orders;
    if (ingestSnapshot?.affected_orders) return ingestSnapshot.affected_orders;
    return overview?.customer_orders;
  }, [simulationResult, blastRadiusData, ingestSnapshot, overview]);

  const resolvedInventory = useMemo(() => {
    if (blastRadiusData?.network_inventory) return blastRadiusData.network_inventory;
    return overview?.warehouses;
  }, [blastRadiusData, overview]);

  const hasStaleInventory = Boolean(resolvedInventory?.some((item) => item.is_stale));
  const ordersAtRiskCount = useMemo(
    () =>
      resolvedOrders?.filter((o) => {
        const s = o.risk_status ?? o.status;
        return s === "AT_RISK" || s === "DELAYED";
      }).length ?? 0,
    [resolvedOrders],
  );

  return (
    <motion.div
      initial="hidden"
      animate="visible"
      variants={{ hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: 0.04 } } }}
      className="flex flex-col gap-5"
    >
      {/* Guided Workflow Bar */}
      <motion.div variants={ITEM_VARIANTS}>
        <JudgeExperienceBar
          disruption={selectedDisruption}
          impactSummary={resolvedImpact}
          ordersAtRiskCount={ordersAtRiskCount}
          simulationResult={simulationResult}
          plansResult={plansSnapshot}
          selectedPlan={selectedPlanSnapshot}
        />
      </motion.div>

      {/* Workflow Stage Filter Tabs */}
      <motion.div variants={ITEM_VARIANTS} className="flex flex-wrap items-center justify-between gap-3">
        <Tabs value={stageTab} onValueChange={setStageTab}>
          <TabsList className="flex-wrap">
            <TabsTrigger value="all">Full Recovery Workspace</TabsTrigger>
            <TabsTrigger value="intake">1. Intake &amp; Confirmation</TabsTrigger>
            <TabsTrigger value="impact">2. Blast Radius &amp; Orders</TabsTrigger>
            <TabsTrigger value="plans">3. What-If &amp; MILP Plans</TabsTrigger>
            <TabsTrigger value="timeline">4. Verification &amp; Timeline</TabsTrigger>
          </TabsList>
        </Tabs>

        {selectedDisruption && (
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs text-[#B2ACAD]">
              {selectedDisruption.po_number ?? selectedDisruption.id}
            </span>
            <StatusPill
              label={selectedDisruption.status}
              tone={selectedDisruption.status === "NEEDS_CONFIRMATION" ? "warning" : "primary"}
            />
          </div>
        )}
      </motion.div>

      {/* Stage 1 & 2: Intake + Blast-Radius Graph */}
      {(stageTab === "all" || stageTab === "intake" || stageTab === "impact") && (
        <motion.section
          variants={ITEM_VARIANTS}
          className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch"
        >
          {(stageTab === "all" || stageTab === "intake") && (
            <div
              id="section-incident-intake"
              className={stageTab === "intake" ? "lg:col-span-12" : "lg:col-span-4 flex flex-col"}
            >
              <DisruptionIntakePanel
                activeDisruption={selectedDisruption}
                onDisruptionResult={handleDisruptionResult}
              />
            </div>
          )}

          {(stageTab === "all" || stageTab === "impact") && (
            <div
              id="section-blast-radius"
              className={stageTab === "impact" ? "lg:col-span-12" : "lg:col-span-8 flex flex-col"}
            >
              <Suspense fallback={<Skeleton className="h-[540px] w-full" />}>
                <BlastRadiusGraph
                  graph={resolvedGraph}
                  impactSummary={resolvedImpact}
                  affectedOrders={resolvedOrders}
                  networkInventory={blastRadiusData?.network_inventory ?? overview?.warehouses}
                  newlyAtRiskOrderIds={
                    simulationResult?.diff_from_baseline.newly_at_risk_orders ?? []
                  }
                  externalSelectedNodeId={selectedGraphNodeId}
                  onSelectNodeId={setSelectedGraphNodeId}
                  isLoading={blastLoading && !ingestSnapshot?.blast_radius}
                  error={blastError}
                  onRetry={() => void refetchBlast()}
                  hasActiveDisruption={Boolean(selectedDisruption)}
                  isSimulated={Boolean(simulationResult)}
                />
              </Suspense>
            </div>
          )}
        </motion.section>
      )}

      {/* Affected Customer Orders Spotlight */}
      {(stageTab === "all" || stageTab === "impact") && (
        <motion.section id="section-customer-spotlight" variants={ITEM_VARIANTS}>
          <CustomerImpactSpotlight
            orders={resolvedOrders ?? []}
            newlyAtRiskOrderIds={simulationResult?.diff_from_baseline.newly_at_risk_orders ?? []}
            isSimulated={Boolean(simulationResult)}
            isLoading={overviewLoading && !blastRadiusData}
            selectedOrderId={selectedGraphNodeId}
            onSelectOrderId={setSelectedGraphNodeId}
          />
        </motion.section>
      )}

      {/* Stage 3: What-If Simulator & Recovery Planning + Approval + Execution */}
      {(stageTab === "all" || stageTab === "plans") && (
        <motion.section
          variants={ITEM_VARIANTS}
          className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start"
        >
          <div id="section-what-if" className="xl:col-span-5 min-w-0">
            <WhatIfSimulatorPanel
              disruption={selectedDisruption}
              simulationResult={simulationResult}
              onSimulationChange={setSimulationResult}
            />
          </div>
          <div id="section-recovery-arena" className="xl:col-span-7 min-w-0">
            <RecoveryPlansWorkspace
              disruption={selectedDisruption}
              hasStaleInventory={hasStaleInventory}
              onSelectReplanDisruption={handleSelectReplanDisruption}
              onPlansSnapshot={handlePlansSnapshot}
            />
          </div>
        </motion.section>
      )}

      {/* Stage 4: Verification & Mission Timeline */}
      {(stageTab === "all" || stageTab === "timeline") && (
        <motion.section id="section-mission-timeline" variants={ITEM_VARIANTS}>
          <RecoveryMissionTimeline
            disruption={selectedDisruption}
            impactSummary={resolvedImpact}
            ordersAtRiskCount={ordersAtRiskCount}
            plansResult={plansSnapshot}
            selectedPlan={selectedPlanSnapshot}
            auditCount={auditData?.audit_logs?.length ?? 0}
          />
        </motion.section>
      )}
    </motion.div>
  );
}
