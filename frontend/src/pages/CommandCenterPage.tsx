import { motion } from "framer-motion";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useAuditLogsQuery } from "@/api/audit";
import { useBlastRadiusQuery } from "@/api/disruptions";
import { useHealthQuery } from "@/api/health";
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
import { IncidentHeroBanner } from "@/components/command-center/IncidentHeroBanner";
import { InventoryImpactTable } from "@/components/command-center/InventoryImpactTable";
import { JudgeExperienceBar } from "@/components/command-center/JudgeExperienceBar";
import { MqttTelemetryTicker } from "@/components/command-center/MqttTelemetryTicker";
import { OperationalKpiStrip } from "@/components/command-center/OperationalKpiStrip";
import { RecoveryMissionTimeline } from "@/components/command-center/RecoveryMissionTimeline";
import { RecoveryPlansWorkspace } from "@/components/command-center/RecoveryPlansWorkspace";
import { WhatIfSimulatorPanel } from "@/components/command-center/WhatIfSimulatorPanel";
import { PageHeaderGlobe } from "@/components/layout/PageHeaderGlobe";
import { StatusPill } from "@/components/layout/StatusPill";
import { Skeleton } from "@/components/ui/skeleton";

const BlastRadiusGraph = lazy(() =>
  import("@/components/command-center/BlastRadiusGraph").then((m) => ({
    default: m.BlastRadiusGraph,
  })),
);

const SupplyNetworkMap = lazy(() =>
  import("@/components/command-center/SupplyNetworkMap").then((m) => ({
    default: m.SupplyNetworkMap,
  })),
);

const PlanningIntelligencePanel = lazy(() =>
  import("@/components/command-center/PlanningIntelligencePanel").then((m) => ({
    default: m.PlanningIntelligencePanel,
  })),
);

const CONTAINER_VARIANTS = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: { staggerChildren: 0.04 },
  },
};

const ITEM_VARIANTS = {
  hidden: { opacity: 0, y: 6 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.18, ease: [0.16, 1, 0.3, 1] as const },
  },
};

export function CommandCenterPage() {
  const { data: health, isLoading: healthLoading } = useHealthQuery();
  const { data: auditData } = useAuditLogsQuery();
  const {
    data: overview,
    isLoading: overviewLoading,
    error: overviewError,
    refetch: refetchOverview,
  } = useOverviewQuery();

  const [selectedDisruption, setSelectedDisruption] = useState<DisruptionRecord | null>(null);
  const [ingestSnapshot, setIngestSnapshot] = useState<DisruptionIngestResponse | null>(null);
  const [simulationResult, setSimulationResult] = useState<SimulateDisruptionResponse | null>(null);
  const [selectedGraphNodeId, setSelectedGraphNodeId] = useState<string | null>(null);
  const [plansSnapshot, setPlansSnapshot] = useState<GeneratePlansResponse | null>(null);
  const [selectedPlanSnapshot, setSelectedPlanSnapshot] = useState<RecoveryPlan | null>(null);

  const handlePlansSnapshot = useCallback(
    (plans: GeneratePlansResponse | null, selected: RecoveryPlan | null) => {
      setPlansSnapshot(plans);
      setSelectedPlanSnapshot(selected);
    },
    [],
  );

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
      setIngestSnapshot(null);
      setSimulationResult(null);
      setSelectedGraphNodeId(null);
    },
    [overview],
  );

  const resolvedGraph = blastRadiusData?.blast_radius ?? ingestSnapshot?.blast_radius ?? null;
  const resolvedImpact =
    simulationResult?.impact_summary ??
    blastRadiusData?.impact_summary ??
    ingestSnapshot?.impact_summary ??
    null;
  const resolvedOrders =
    simulationResult?.affected_orders ??
    blastRadiusData?.affected_orders ??
    ingestSnapshot?.affected_orders ??
    overview?.customer_orders ??
    [];
  const ordersAtRiskCount = useMemo(
    () =>
      resolvedOrders.filter((o) => {
        const s = (o.risk_status ?? o.status ?? "").toUpperCase();
        return s === "AT_RISK" || s === "NEWLY_AT_RISK" || s === "SHORTAGE";
      }).length,
    [resolvedOrders],
  );
  const resolvedInventory = useMemo(
    () => blastRadiusData?.network_inventory ?? overview?.warehouses,
    [blastRadiusData, overview],
  );
  const hasStaleInventory = useMemo(
    () => Boolean(resolvedInventory?.some((item) => item.is_stale)),
    [resolvedInventory],
  );

  return (
    <motion.div
      variants={CONTAINER_VARIANTS}
      initial="hidden"
      animate="visible"
      className="flex flex-col gap-5"
    >
      {/* Page Introduction with Faint Header Globe */}
      <motion.section
        variants={ITEM_VARIANTS}
        className="relative overflow-hidden flex flex-wrap items-end justify-between gap-4 border-b border-[#DCE4EE] pb-4"
      >
        <PageHeaderGlobe />
        <div className="relative z-10">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#172338]">
              Recovery Command Center
            </h1>
            <StatusPill label="Operational" tone="success" />
          </div>
          <p className="mt-1 text-xs font-medium text-[#52627A]">
            Disruption intelligence, network impact, recovery optimisation and operational verification.
          </p>
        </div>

        {overview?.active_disruptions && overview.active_disruptions.length > 0 && (
          <div className="relative z-10 flex items-center gap-2">
            <label htmlFor="active-disruption-select" className="text-xs font-medium text-[#52627A]">
              Active Disruption:
            </label>
            <select
              id="active-disruption-select"
              value={selectedDisruption?.id ?? ""}
              onChange={(e) => {
                const found = overview.active_disruptions.find((d) => d.id === e.target.value);
                if (found) {
                  setSelectedDisruption(found);
                  setIngestSnapshot(null);
                  setSimulationResult(null);
                  setSelectedGraphNodeId(null);
                }
              }}
              className="h-8 rounded-lg border border-[#DCE4EE] bg-white px-2.5 text-xs font-medium text-[#172338] focus-visible:outline-2 focus-visible:outline-[#1769AA]"
            >
              {overview.active_disruptions.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.po_number ?? d.id} ({d.status})
                </option>
              ))}
            </select>
          </div>
        )}
      </motion.section>

      {/* Judge Experience Walkthrough Bar */}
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

      {/* Deep Navy Incident Briefing Hero */}
      <motion.div variants={ITEM_VARIANTS}>
        <IncidentHeroBanner
          disruption={selectedDisruption}
          impactSummary={resolvedImpact}
          ordersAtRiskCount={ordersAtRiskCount}
        />
      </motion.div>

      {/* Row 1: 5 KPI Cards */}
      <motion.div variants={ITEM_VARIANTS}>
        <OperationalKpiStrip
          health={health}
          healthLoading={healthLoading}
          overview={overview}
          overviewLoading={overviewLoading}
          overviewError={overviewError}
          activeDisruption={selectedDisruption}
        />
      </motion.div>

      {/* Row 2: Disruption Intake (Left) + Large Blast-Radius Graph (Right) */}
      <motion.section
        variants={ITEM_VARIANTS}
        className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-stretch"
      >
        <div id="section-incident-intake" className="lg:col-span-4 xl:col-span-3 flex flex-col">
          <DisruptionIntakePanel
            activeDisruption={selectedDisruption}
            onDisruptionResult={handleDisruptionResult}
          />
        </div>

        <div id="section-blast-radius" className="lg:col-span-8 xl:col-span-9 flex flex-col">
          <Suspense fallback={<Skeleton className="h-[560px] w-full rounded-xl" />}>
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
      </motion.section>

      {/* Customer Impact Spotlight */}
      <motion.section id="section-customer-spotlight" variants={ITEM_VARIANTS}>
        <CustomerImpactSpotlight
          orders={resolvedOrders}
          newlyAtRiskOrderIds={
            simulationResult?.diff_from_baseline.newly_at_risk_orders ?? []
          }
          isSimulated={Boolean(simulationResult)}
          isLoading={overviewLoading && !blastRadiusData}
          selectedOrderId={selectedGraphNodeId}
          onSelectOrderId={setSelectedGraphNodeId}
        />
      </motion.section>

      {/* Row 3: Full-Width Lazy Supply Network Map */}
      <motion.section id="section-network-map" variants={ITEM_VARIANTS}>
        <Suspense fallback={<Skeleton className="h-[260px] w-full rounded-xl" />}>
          <SupplyNetworkMap
            warehouses={overview?.warehouses ?? resolvedInventory}
            suppliers={overview?.suppliers}
            orders={overview?.customer_orders ?? resolvedOrders}
            graph={resolvedGraph}
            selectedNodeId={selectedGraphNodeId}
            onSelectNodeId={setSelectedGraphNodeId}
          />
        </Suspense>
      </motion.section>

      {/* Row 4: What-If Simulator & Recovery Decision Arena */}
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

      {/* Recovery Mission Timeline (9-stage operational ledger) */}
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

      {/* Row 5: Live Telemetry & Inventory ATP */}
      <motion.section
        variants={ITEM_VARIANTS}
        className="grid grid-cols-1 gap-5 xl:grid-cols-12 items-start"
      >
        <div className="xl:col-span-5 min-w-0">
          <MqttTelemetryTicker />
        </div>
        <div className="xl:col-span-7 min-w-0">
          <InventoryImpactTable
            items={resolvedInventory}
            isLoading={overviewLoading && !blastRadiusData}
            error={!resolvedInventory ? overviewError : null}
            onRetry={() => void refetchOverview()}
          />
        </div>
      </motion.section>

      {/* Row 5: Proactive Planning & Tracking Intelligence */}
      <motion.section variants={ITEM_VARIANTS}>
        <Suspense fallback={<Skeleton className="h-56 w-full rounded-xl" />}>
          <PlanningIntelligencePanel />
        </Suspense>
      </motion.section>
    </motion.div>
  );
}
