import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import { useBlastRadiusQuery } from "@/api/disruptions";
import { useOverviewQuery } from "@/api/overview";
import type {
  AffectedOrder,
  BlastRadiusGraph,
  CustomerDraftsResponse,
  DisruptionIngestResponse,
  DisruptionRecord,
  GeneratePlansResponse,
  ImpactSummary,
  NetworkInventoryItem,
  PlanDecisionResponse,
  PlanExecuteResponse,
  PlanStatus,
  PlanVerifyResponse,
  RecoveryPlan,
  SimulateDisruptionResponse,
} from "@/api/types";

interface IncidentContextValue {
  disruption: DisruptionRecord | null;
  setDisruption: (d: DisruptionRecord | null) => void;
  ingestSnapshot: DisruptionIngestResponse | null;
  handleDisruptionResult: (res: DisruptionIngestResponse) => void;
  selectReplanDisruption: (replanId: string) => void;

  impactSummary: ImpactSummary | null;
  affectedOrders: AffectedOrder[];
  blastRadiusGraph: BlastRadiusGraph | null;
  networkInventory: NetworkInventoryItem[];
  hasStaleInventory: boolean;
  blastLoading: boolean;
  blastError: unknown;
  refetchBlast: () => void;

  plansResult: GeneratePlansResponse | null;
  setPlansResult: (res: GeneratePlansResponse | null) => void;
  selectedPlan: RecoveryPlan | null;
  setSelectedPlanId: (id: string | null) => void;
  updatePlanStatus: (planId: string, status: PlanStatus) => void;

  simulationResult: SimulateDisruptionResponse | null;
  setSimulationResult: (res: SimulateDisruptionResponse | null) => void;

  decisionResult: PlanDecisionResponse | null;
  setDecisionResult: (res: PlanDecisionResponse | null) => void;
  executeResult: PlanExecuteResponse | null;
  setExecuteResult: (res: PlanExecuteResponse | null) => void;
  verifyResult: PlanVerifyResponse | null;
  setVerifyResult: (res: PlanVerifyResponse | null) => void;
  draftsResult: CustomerDraftsResponse | null;
  setDraftsResult: (res: CustomerDraftsResponse | null) => void;

  resetIncidentState: () => void;
}

const IncidentContext = createContext<IncidentContextValue | null>(null);

export function IncidentProvider({ children }: { children: ReactNode }) {
  const { data: overview } = useOverviewQuery();

  const [disruption, setDisruptionState] = useState<DisruptionRecord | null>(null);
  const [ingestSnapshot, setIngestSnapshot] = useState<DisruptionIngestResponse | null>(null);
  const [plansResult, setPlansResultState] = useState<GeneratePlansResponse | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null);
  const [simulationResult, setSimulationResult] = useState<SimulateDisruptionResponse | null>(null);
  const [decisionResult, setDecisionResult] = useState<PlanDecisionResponse | null>(null);
  const [executeResult, setExecuteResult] = useState<PlanExecuteResponse | null>(null);
  const [verifyResult, setVerifyResult] = useState<PlanVerifyResponse | null>(null);
  const [draftsResult, setDraftsResult] = useState<CustomerDraftsResponse | null>(null);

  useEffect(() => {
    if (!disruption && overview?.active_disruptions?.length) {
      setDisruptionState(overview.active_disruptions[0]);
    }
  }, [overview, disruption]);

  const canQueryBlastRadius =
    Boolean(disruption?.id) && disruption?.status !== "NEEDS_CONFIRMATION";

  const {
    data: blastRadiusData,
    isLoading: blastLoading,
    error: blastError,
    refetch: refetchBlast,
  } = useBlastRadiusQuery(disruption?.id ?? null, canQueryBlastRadius);

  const setDisruption = useCallback((d: DisruptionRecord | null) => {
    setDisruptionState(d);
    setSimulationResult(null);
    setPlansResultState(null);
    setSelectedPlanId(null);
    setDecisionResult(null);
    setExecuteResult(null);
    setVerifyResult(null);
    setDraftsResult(null);
  }, []);

  const handleDisruptionResult = useCallback((res: DisruptionIngestResponse) => {
    setDisruptionState(res.disruption);
    setIngestSnapshot(res);
    setSimulationResult(null);
    setPlansResultState(null);
    setSelectedPlanId(null);
    setDecisionResult(null);
    setExecuteResult(null);
    setVerifyResult(null);
    setDraftsResult(null);
  }, []);

  const selectReplanDisruption = useCallback(
    (replanId: string) => {
      const found = overview?.active_disruptions?.find((d) => d.id === replanId);
      setDisruption(
        found ?? {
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
        },
      );
    },
    [overview, setDisruption],
  );

  const setPlansResult = useCallback((res: GeneratePlansResponse | null) => {
    setPlansResultState(res);
    setSelectedPlanId(res?.plans[0]?.id ?? null);
    setDecisionResult(null);
    setExecuteResult(null);
    setVerifyResult(null);
    setDraftsResult(null);
  }, []);

  const updatePlanStatus = useCallback((planId: string, nextStatus: PlanStatus) => {
    setPlansResultState((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        plans: prev.plans.map((p) => (p.id === planId ? { ...p, status: nextStatus } : p)),
      };
    });
  }, []);

  const resetIncidentState = useCallback(() => {
    setDisruptionState(null);
    setIngestSnapshot(null);
    setPlansResultState(null);
    setSelectedPlanId(null);
    setSimulationResult(null);
    setDecisionResult(null);
    setExecuteResult(null);
    setVerifyResult(null);
    setDraftsResult(null);
  }, []);

  const selectedPlan = useMemo(
    () =>
      plansResult?.plans.find((p) => p.id === selectedPlanId) ?? plansResult?.plans[0] ?? null,
    [plansResult, selectedPlanId],
  );

  const impactSummary = useMemo(
    () =>
      simulationResult?.impact_summary ??
      blastRadiusData?.impact_summary ??
      ingestSnapshot?.impact_summary ??
      null,
    [simulationResult, blastRadiusData, ingestSnapshot],
  );

  const affectedOrders = useMemo(
    () =>
      simulationResult?.affected_orders ??
      blastRadiusData?.affected_orders ??
      ingestSnapshot?.affected_orders ??
      overview?.customer_orders ??
      [],
    [simulationResult, blastRadiusData, ingestSnapshot, overview],
  );

  const blastRadiusGraph = useMemo(
    () => blastRadiusData?.blast_radius ?? ingestSnapshot?.blast_radius ?? null,
    [blastRadiusData, ingestSnapshot],
  );

  const networkInventory = useMemo(
    () => blastRadiusData?.network_inventory ?? overview?.warehouses ?? [],
    [blastRadiusData, overview],
  );

  const hasStaleInventory = useMemo(
    () => networkInventory.some((item) => item.is_stale),
    [networkInventory],
  );

  const value: IncidentContextValue = {
    disruption,
    setDisruption,
    ingestSnapshot,
    handleDisruptionResult,
    selectReplanDisruption,
    impactSummary,
    affectedOrders,
    blastRadiusGraph,
    networkInventory,
    hasStaleInventory,
    blastLoading,
    blastError,
    refetchBlast: () => void refetchBlast(),
    plansResult,
    setPlansResult,
    selectedPlan,
    setSelectedPlanId,
    updatePlanStatus,
    simulationResult,
    setSimulationResult,
    decisionResult,
    setDecisionResult,
    executeResult,
    setExecuteResult,
    verifyResult,
    setVerifyResult,
    draftsResult,
    setDraftsResult,
    resetIncidentState,
  };

  return <IncidentContext.Provider value={value}>{children}</IncidentContext.Provider>;
}

export function useOptionalIncidentContext() {
  return useContext(IncidentContext);
}

export function useIncidentContext() {
  const ctx = useContext(IncidentContext);
  if (!ctx) {
    throw new Error("useIncidentContext must be used inside IncidentProvider");
  }
  return ctx;
}
