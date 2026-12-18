import {
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  GitBranch,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  X,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { isEndpointUnavailableError } from "@/api/client";
import type {
  AffectedOrder,
  BlastRadiusGraph as BlastGraphPayload,
  ImpactSummary,
  NetworkInventoryItem,
} from "@/api/types";
import {
  BlastRadiusNodeCard,
  getBlastStatusStyle,
  type BlastFlowNode,
} from "@/components/command-center/BlastRadiusNodeCard";
import { EndpointUnavailableState } from "@/components/layout/EndpointUnavailableState";
import { StatusPill } from "@/components/layout/StatusPill";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { formatQuantity, formatTimestamp } from "@/lib/formatters";
import { computeDynamicBlastLayout } from "@/lib/graphLayout";
import { buildDynamicTraceSteps, makeEdgeId } from "@/lib/graphTrace";

const NODE_TYPES = {
  blastNode: BlastRadiusNodeCard,
};

const LEGEND_ITEMS = [
  { label: "Normal", color: "bg-[var(--brand-primary)]" },
  { label: "Delayed", color: "bg-[var(--status-warning)]" },
  { label: "At Risk / Shortage", color: "bg-[var(--status-danger)]" },
  { label: "Disrupted", color: "bg-[var(--status-danger)]" },
  { label: "Protected / Safe", color: "bg-[var(--status-success)]" },
] as const;

interface BlastRadiusGraphProps {
  graph: BlastGraphPayload | null | undefined;
  impactSummary?: ImpactSummary | null;
  affectedOrders?: AffectedOrder[];
  networkInventory?: NetworkInventoryItem[];
  newlyAtRiskOrderIds?: string[];
  externalSelectedNodeId?: string | null;
  onSelectNodeId?: (id: string | null) => void;
  isLoading: boolean;
  error: unknown;
  onRetry?: () => void;
  hasActiveDisruption: boolean;
  isSimulated?: boolean;
}

function BlastRadiusCanvasInner({
  graph,
  impactSummary,
  affectedOrders = [],
  networkInventory = [],
  newlyAtRiskOrderIds = [],
  externalSelectedNodeId,
  onSelectNodeId,
  isLoading,
  error,
  onRetry,
  hasActiveDisruption,
  isSimulated = false,
}: BlastRadiusGraphProps) {
  const prefersReducedMotion = useReducedMotion();
  const { fitView } = useReactFlow();

  const [internalSelectedNodeId, setInternalSelectedNodeId] = useState<string | null>(null);
  const selectedNodeId =
    externalSelectedNodeId !== undefined ? externalSelectedNodeId : internalSelectedNodeId;
  const setSelectedNodeId = (id: string | null) => {
    setInternalSelectedNodeId(id);
    onSelectNodeId?.(id);
  };
  const [traceActive, setTraceActive] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [traceStepIndex, setTraceStepIndex] = useState(-1);

  const traceSteps = useMemo(() => {
    if (!graph) return [];
    return buildDynamicTraceSteps(graph.nodes, graph.edges);
  }, [graph]);

  useEffect(() => {
    setSelectedNodeId(null);
    setTraceActive(false);
    setIsPlaying(false);
    setTraceStepIndex(-1);
  }, [graph]);

  useEffect(() => {
    if (!isPlaying || traceSteps.length === 0) return;

    const intervalMs = prefersReducedMotion ? 450 : 950;
    const timer = window.setInterval(() => {
      setTraceStepIndex((prev) => {
        const next = prev + 1;
        if (next >= traceSteps.length - 1) {
          setIsPlaying(false);
          return traceSteps.length - 1;
        }
        return next;
      });
    }, intervalMs);

    return () => window.clearInterval(timer);
  }, [isPlaying, traceSteps.length, prefersReducedMotion]);

  const activeTraceSets = useMemo(() => {
    const nodeIds = new Set<string>();
    const edgeIds = new Set<string>();
    if (!traceActive || traceStepIndex < 0) {
      return { nodeIds, edgeIds };
    }
    for (let i = 0; i <= Math.min(traceStepIndex, traceSteps.length - 1); i++) {
      for (const nid of traceSteps[i].nodeIds) nodeIds.add(nid);
      for (const eid of traceSteps[i].edgeIds) edgeIds.add(eid);
    }
    return { nodeIds, edgeIds };
  }, [traceActive, traceStepIndex, traceSteps]);

  const orderLookup = useMemo(
    () => new Map(affectedOrders.map((o) => [o.order_number, o])),
    [affectedOrders],
  );
  const inventoryLookup = useMemo(
    () => new Map(networkInventory.map((inv) => [inv.warehouse_code, inv])),
    [networkInventory],
  );
  const newlyAtRiskSet = useMemo(() => new Set(newlyAtRiskOrderIds), [newlyAtRiskOrderIds]);

  const flowNodes: BlastFlowNode[] = useMemo(() => {
    if (!graph) return [];
    const positioned = computeDynamicBlastLayout(graph.nodes, graph.edges);
    return positioned.map(({ node, x, y }) => {
      const orderMeta = orderLookup.get(node.id);
      const invMeta = inventoryLookup.get(node.id);
      let metaText: string | undefined;
      if (orderMeta) {
        metaText = `${formatQuantity(orderMeta.quantity)} • Due ${orderMeta.delivery_deadline}`;
      } else if (invMeta) {
        metaText = `ATP: ${formatQuantity(invMeta.available_to_promise)}`;
      }

      const effectiveStatus =
        isSimulated && newlyAtRiskSet.has(node.id)
          ? "NEWLY_AT_RISK"
          : isSimulated && orderMeta
            ? (orderMeta.risk_status ?? orderMeta.status ?? node.status)
            : node.status;

      const isTraced = traceActive && activeTraceSets.nodeIds.has(node.id);
      const isDimmed = traceActive && !activeTraceSets.nodeIds.has(node.id);

      return {
        id: node.id,
        type: "blastNode",
        position: { x, y },
        data: {
          id: node.id,
          nodeType: node.type,
          label: node.label,
          status: effectiveStatus,
          metaText,
          isSelected: selectedNodeId === node.id,
          isTraced,
          isDimmed,
        },
      };
    });
  }, [
    graph,
    orderLookup,
    inventoryLookup,
    selectedNodeId,
    traceActive,
    activeTraceSets,
    isSimulated,
    newlyAtRiskSet,
  ]);

  const flowEdges: Edge[] = useMemo(() => {
    if (!graph) return [];
    return graph.edges.map((edge, idx) => {
      const edgeId = makeEdgeId(edge, idx);
      const isEdgeTraced = traceActive && activeTraceSets.edgeIds.has(edgeId);
      const isEdgeDimmed = traceActive && !isEdgeTraced;
      const targetIsNewlyAtRisk = isSimulated && newlyAtRiskSet.has(edge.target);
      const strokeColor = targetIsNewlyAtRisk
        ? "var(--status-danger)"
        : isEdgeTraced
          ? "var(--brand-primary)"
          : "#94A3B8";

      return {
        id: edgeId,
        source: edge.source,
        target: edge.target,
        label: edge.label,
        animated: (isEdgeTraced || targetIsNewlyAtRisk) && !prefersReducedMotion,
        className:
          (isEdgeTraced || targetIsNewlyAtRisk) && !prefersReducedMotion
            ? "dm-traced-edge"
            : undefined,
        markerEnd: {
          type: MarkerType.ArrowClosed,
          color: strokeColor,
        },
        style: {
          stroke: strokeColor,
          strokeWidth: isEdgeTraced || targetIsNewlyAtRisk ? 2.4 : 1.6,
          opacity: isEdgeDimmed ? 0.25 : 1,
        },
        labelStyle: {
          fill: targetIsNewlyAtRisk ? "var(--status-danger)" : isEdgeTraced ? "var(--brand-primary)" : "var(--text-secondary)",
          fontSize: 10,
          fontWeight: 600,
        },
        labelBgStyle: {
          fill: "var(--bg-card)",
          fillOpacity: 0.95,
          stroke: "var(--border-subtle)",
          strokeWidth: 1,
        },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 6,
      };
    });
  }, [graph, traceActive, activeTraceSets, prefersReducedMotion, isSimulated, newlyAtRiskSet]);

  const selectedNode = useMemo(
    () => graph?.nodes.find((n) => n.id === selectedNodeId) ?? null,
    [graph, selectedNodeId],
  );

  const handleStartTrace = () => {
    if (traceSteps.length === 0) return;
    setTraceActive(true);
    if (traceStepIndex < 0 || traceStepIndex >= traceSteps.length - 1) {
      setTraceStepIndex(0);
    }
    setIsPlaying(true);
  };

  const handlePauseTrace = () => {
    setIsPlaying(false);
  };

  const handleReplayTrace = () => {
    if (traceSteps.length === 0) return;
    setTraceActive(true);
    setTraceStepIndex(0);
    setIsPlaying(true);
  };

  const handleResetGraph = () => {
    setTraceActive(false);
    setIsPlaying(false);
    setTraceStepIndex(-1);
    setSelectedNodeId(null);
    void fitView({ padding: 0.2, duration: prefersReducedMotion ? 0 : 250 });
  };

  const currentStep =
    traceActive && traceStepIndex >= 0 ? traceSteps[traceStepIndex] ?? null : null;

  return (
    <Card className="flex flex-col min-h-[560px]">
      <CardHeader className="flex-row flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--brand-soft)] text-[var(--brand-primary)]">
              <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
            </div>
            <CardTitle className="text-base">Interactive Blast-Radius Graph</CardTitle>
            <StatusPill
              label={isSimulated ? "Simulated Impact" : "Verified Impact Model"}
              tone={isSimulated ? "warning" : "primary"}
              showDot={false}
            />
          </div>
          <CardDescription>
            Dynamic entity traversal derived from backend impact relationships. Click any node to inspect operational details.
          </CardDescription>
        </div>

        {/* Progressive Tracing Controls */}
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            type="button"
            variant="primary"
            size="sm"
            onClick={handleStartTrace}
            disabled={!graph || graph.nodes.length === 0 || isPlaying}
          >
            <Play className="h-3 w-3" aria-hidden="true" />
            Start Trace
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handlePauseTrace}
            disabled={!isPlaying}
          >
            <Pause className="h-3 w-3" aria-hidden="true" />
            Pause
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={handleReplayTrace}
            disabled={!graph || graph.nodes.length === 0}
          >
            <RotateCw className="h-3 w-3" aria-hidden="true" />
            Replay
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleResetGraph}
            disabled={!graph || graph.nodes.length === 0}
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            Reset Graph
          </Button>
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3 p-4">
        {/* Legend + Active Trace Banner */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 py-2 text-[11px]">
          <div className="flex flex-wrap items-center gap-3.5">
            {LEGEND_ITEMS.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)]">
                <span className={`h-2 w-2 rounded-full ${item.color}`} aria-hidden="true" />
                {item.label}
              </span>
            ))}
          </div>

          {currentStep ? (
            <div className="flex items-center gap-2 text-[var(--text-primary)]">
              <span className="rounded bg-[var(--brand-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--brand-primary)]">
                Step {currentStep.stepIndex + 1}/{traceSteps.length}
              </span>
              <span className="font-semibold">{currentStep.title}:</span>
              <span className="text-[var(--text-secondary)] truncate max-w-[260px]">
                {currentStep.description}
              </span>
            </div>
          ) : (
            impactSummary && (
              <span className="text-[var(--text-secondary)] tabular-nums">
                Shortfall:{" "}
                <strong className="text-[var(--status-danger)]">
                  {formatQuantity(impactSummary.net_shortfall_boxes)}
                </strong>{" "}
                • Last verified: {formatTimestamp(impactSummary.last_verified_at)}
              </span>
            )
          )}
        </div>

        {/* Graph Viewport */}
        {isLoading ? (
          <div className="flex-1 space-y-3 py-4">
            <Skeleton className="h-[420px] w-full" />
          </div>
        ) : error ? (
          <div className="flex flex-1 items-center justify-center">
            <EndpointUnavailableState
              endpoint="GET /api/v1/disruptions/{id}/blast-radius"
              title={
                isEndpointUnavailableError(error)
                  ? "Blast-Radius Endpoint Not Yet Available"
                  : "Failed to Load Blast-Radius Graph"
              }
              description="The interactive dependency graph will render automatically once GET /api/v1/disruptions/{id}/blast-radius is implemented."
              isUnavailable={isEndpointUnavailableError(error)}
              errorMessage={error instanceof Error ? error.message : undefined}
              onRetry={onRetry}
            />
          </div>
        ) : !graph || graph.nodes.length === 0 ? (
          <div className="dm-graph-surface flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border-subtle)] px-6 py-16 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--border-subtle)] bg-[var(--bg-card)] text-[var(--brand-primary)] shadow-2xs">
              <GitBranch className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-3 text-sm font-semibold text-[var(--text-primary)]">
              {hasActiveDisruption
                ? "No Blast-Radius Nodes Returned"
                : "No Active Disruption Selected"}
            </p>
            <p className="mt-1.5 max-w-md text-xs text-[var(--text-secondary)] leading-relaxed">
              {hasActiveDisruption
                ? "This disruption either requires human confirmation first or returned an empty relationship graph."
                : "Ingest a supplier delay notice or select an active disruption to dynamically render its supply-chain blast radius."}
            </p>
          </div>
        ) : (
          <div className="relative flex-1 flex flex-col">
            <div className="dm-graph-surface relative h-[400px] sm:h-[460px] w-full overflow-hidden rounded-xl border border-[var(--border-subtle)]">
              {/* Subtle concentric radar rings */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
              >
                <div className="h-[180px] w-[180px] rounded-full border border-[var(--brand-primary)]/15" />
                <div className="absolute h-[300px] w-[300px] rounded-full border border-[var(--brand-primary)]/10" />
                <div className="absolute h-[420px] w-[420px] rounded-full border border-[var(--brand-primary)]/5" />
              </div>
              <ReactFlow
                nodes={flowNodes}
                edges={flowEdges}
                nodeTypes={NODE_TYPES}
                onNodeClick={(_, node) => setSelectedNodeId(node.id)}
                onPaneClick={() => setSelectedNodeId(null)}
                fitView
                fitViewOptions={{ padding: 0.2 }}
                minZoom={0.3}
                maxZoom={1.8}
                proOptions={{ hideAttribution: true }}
              >
                <Background variant={BackgroundVariant.Dots} gap={20} size={1.2} color="var(--graph-dot)" />
                <Controls className="!bg-[var(--bg-card)] !border-[var(--border-subtle)] !text-[var(--text-primary)] !shadow-sm [&>button]:!bg-[var(--bg-card)] [&>button]:!border-[var(--border-subtle)] [&>button]:!fill-[var(--text-primary)] hover:[&>button]:!bg-[var(--bg-elevated)]" />
                <MiniMap
                  pannable
                  zoomable
                  nodeColor="var(--brand-primary)"
                  maskColor="var(--overlay-backdrop)"
                  className="hidden sm:block !bg-[var(--bg-card)] !border !border-[var(--border-subtle)] !shadow-sm"
                />
              </ReactFlow>
            </div>

            {/* Node Detail Inspector (docked below on mobile, floating on sm+) */}
            <AnimatePresence>
              {selectedNode && (
                <motion.aside
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                  transition={{ duration: 0.16 }}
                  aria-label="Node detail inspector"
                  className="mt-3 sm:mt-0 sm:absolute sm:right-3 sm:top-3 z-10 w-full sm:w-72 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)]/95 p-4 text-xs shadow-xl backdrop-blur-sm"
                >
                  <div className="flex items-start justify-between gap-2 border-b border-[var(--border-subtle)] pb-2.5">
                    <div>
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-[var(--brand-primary)]">
                        {selectedNode.type.replace("_", " ")}
                      </p>
                      <p className="mt-0.5 font-semibold text-[var(--text-primary)]">{selectedNode.label}</p>
                    </div>
                    <button
                      type="button"
                      aria-label="Close node inspector"
                      onClick={() => setSelectedNodeId(null)}
                      className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--bg-canvas)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <dl className="mt-3 space-y-2 text-[11px]">
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--text-secondary)]">Identifier</dt>
                      <dd className="font-mono font-medium text-[var(--text-primary)]">{selectedNode.id}</dd>
                    </div>
                    <div className="flex justify-between gap-2">
                      <dt className="text-[var(--text-secondary)]">Status</dt>
                      <dd className="font-semibold text-[var(--text-primary)]">
                        {getBlastStatusStyle(selectedNode.status).label}
                      </dd>
                    </div>

                    {orderLookup.has(selectedNode.id) && (
                      <>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">Order Qty</dt>
                          <dd className="tabular-nums text-[var(--text-primary)]">
                            {formatQuantity(orderLookup.get(selectedNode.id)!.quantity)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">Shortfall</dt>
                          <dd className="tabular-nums text-[var(--status-danger)] font-semibold">
                            {formatQuantity(orderLookup.get(selectedNode.id)!.shortfall_boxes)}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">Deadline</dt>
                          <dd className="tabular-nums text-[var(--text-primary)]">
                            {orderLookup.get(selectedNode.id)!.delivery_deadline}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">Priority</dt>
                          <dd className="font-mono font-medium text-[var(--text-primary)]">
                            {orderLookup.get(selectedNode.id)!.priority}
                          </dd>
                        </div>
                      </>
                    )}

                    {inventoryLookup.has(selectedNode.id) && (
                      <>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">Available to Promise</dt>
                          <dd className="tabular-nums text-[var(--brand-primary)] font-bold">
                            {formatQuantity(
                              inventoryLookup.get(selectedNode.id)!.available_to_promise,
                            )}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">Physical / Reserved</dt>
                          <dd className="tabular-nums text-[var(--text-primary)]">
                            {inventoryLookup.get(selectedNode.id)!.physical} /{" "}
                            {inventoryLookup.get(selectedNode.id)!.reserved} boxes
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">Source</dt>
                          <dd className="font-mono text-[var(--text-primary)]">
                            {inventoryLookup.get(selectedNode.id)!.stock_source}
                          </dd>
                        </div>
                        <div className="flex justify-between gap-2">
                          <dt className="text-[var(--text-secondary)]">Last Verified</dt>
                          <dd className="font-mono text-[var(--text-muted)]">
                            {formatTimestamp(inventoryLookup.get(selectedNode.id)!.last_verified_at)}
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                </motion.aside>
              )}
            </AnimatePresence>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function BlastRadiusGraph(props: BlastRadiusGraphProps) {
  return (
    <ReactFlowProvider>
      <BlastRadiusCanvasInner {...props} />
    </ReactFlowProvider>
  );
}
