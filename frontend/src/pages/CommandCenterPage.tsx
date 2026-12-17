import { motion } from "framer-motion";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { useBlastRadiusQuery } from "@/api/disruptions";
import { useHealthQuery } from "@/api/health";
import { useOverviewQuery } from "@/api/overview";
import type {
  DisruptionIngestResponse,
  DisruptionRecord,
  SimulateDisruptionResponse,
} from "@/api/types";
import { DisruptionIntakePanel } from "@/components/command-center/DisruptionIntakePanel";
import { InventoryImpactTable } from "@/components/command-center/InventoryImpactTable";
import { MqttTelemetryTicker } from "@/components/command-center/MqttTelemetryTicker";
import { OperationalKpiStrip } from "@/components/command-center/OperationalKpiStrip";
import { RecoveryPlansWorkspace } from "@/components/command-center/RecoveryPlansWorkspace";
import { WhatIfSimulatorPanel } from "@/components/command-center/WhatIfSimulatorPanel";
import { StatusPill } from "@/components/layout/StatusPill";
import { Skeleton } from "@/components/ui/skeleton";

const BlastRadiusGraph = lazy(() =>
  import("@/components/command-center/BlastRadiusGraph").then((m) => ({
    default: m.BlastRadiusGraph,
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
  const {
    data: overview,
    isLoading: overviewLoading,
    error: overviewError,
    refetch: refetchOverview,
  } = useOverviewQuery();

  const [selectedDisruption, setSelectedDisruption] = useState<DisruptionRecord | null>(null);
  const [ingestSnapshot, setIngestSnapshot] = useState<DisruptionIngestResponse | null>(null);
  const [simulationResult, setSimulationResult] = useState<SimulateDisruptionResponse | null>(null);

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
      {/* Page Introduction */}
      <motion.section
        variants={ITEM_VARIANTS}
        className="flex flex-wrap items-end justify-between gap-4 border-b border-[#DCE4EE] pb-4"
      >
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#172338]">
              Recovery Command Center
            </h1>
            <StatusPill label="Control Tower" tone="primary" showDot={false} />
          </div>
          <p className="mt-1 text-xs font-medium text-[#52627A]">
            Disruption intelligence, network impact, recovery optimisation and operational verification.
          </p>
        </div>

        {overview?.active_disruptions && overview.active_disruptions.length > 0 && (
          <div className="flex items-center gap-2">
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

      {/* Operational KPI Strip */}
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

      {/* Main 3-Zone Workspace */}
      <motion.section
        variants={ITEM_VARIANTS}
        className="grid grid-cols-1 gap-5 lg:grid-cols-12"
      >
        <div className="flex flex-col gap-5 lg:col-span-4 xl:col-span-3">
          <DisruptionIntakePanel
            activeDisruption={selectedDisruption}
            onDisruptionResult={handleDisruptionResult}
          />
          <MqttTelemetryTicker />
        </div>

        <div className="flex flex-col gap-5 lg:col-span-8 xl:col-span-9">
          <Suspense fallback={<Skeleton className="h-[560px] w-full rounded-xl" />}>
            <BlastRadiusGraph
              graph={resolvedGraph}
              impactSummary={resolvedImpact}
              affectedOrders={resolvedOrders}
              networkInventory={blastRadiusData?.network_inventory ?? overview?.warehouses}
              newlyAtRiskOrderIds={
                simulationResult?.diff_from_baseline.newly_at_risk_orders ?? []
              }
              isLoading={blastLoading && !ingestSnapshot?.blast_radius}
              error={blastError}
              onRetry={() => void refetchBlast()}
              hasActiveDisruption={Boolean(selectedDisruption)}
              isSimulated={Boolean(simulationResult)}
            />
          </Suspense>

          <WhatIfSimulatorPanel
            disruption={selectedDisruption}
            simulationResult={simulationResult}
            onSimulationChange={setSimulationResult}
          />

          <RecoveryPlansWorkspace
            disruption={selectedDisruption}
            hasStaleInventory={hasStaleInventory}
            onSelectReplanDisruption={handleSelectReplanDisruption}
          />

          <InventoryImpactTable
            items={resolvedInventory}
            isLoading={overviewLoading && !blastRadiusData}
            error={!resolvedInventory ? overviewError : null}
            onRetry={() => void refetchOverview()}
          />
        </div>
      </motion.section>
    </motion.div>
  );
}
