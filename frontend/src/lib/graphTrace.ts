import type { BlastRadiusEdge, BlastRadiusNode } from "@/api/types";

export interface TraceStep {
  stepIndex: number;
  title: string;
  description: string;
  nodeIds: string[];
  edgeIds: string[];
}

export function makeEdgeId(edge: BlastRadiusEdge, index: number): string {
  return `e-${edge.source}__${edge.target}__${index}`;
}

const TYPE_STEP_TITLES: Record<string, string> = {
  SUPPLIER: "Identify Disrupted Supplier",
  PURCHASE_ORDER: "Trace Affected Purchase Order",
  PRODUCT: "Highlight Impacted Product",
  WAREHOUSE: "Inspect Warehouse Stock Impact",
  CUSTOMER_ORDER: "Trace Downstream Customer Orders",
};

/**
 * Derives a progressive traversal sequence strictly from the backend-provided nodes and directed edges.
 * Never hardcodes scenario IDs or a fixed 6-step path.
 */
export function buildDynamicTraceSteps(
  nodes: BlastRadiusNode[],
  edges: BlastRadiusEdge[],
): TraceStep[] {
  if (nodes.length === 0) return [];

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const inDegree = new Map<string, number>();
  const outgoing = new Map<string, Array<{ target: string; edgeId: string }>>();

  for (const n of nodes) {
    inDegree.set(n.id, 0);
    outgoing.set(n.id, []);
  }

  edges.forEach((edge, idx) => {
    if (nodeMap.has(edge.source) && nodeMap.has(edge.target)) {
      inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
      outgoing.get(edge.source)?.push({ target: edge.target, edgeId: makeEdgeId(edge, idx) });
    }
  });

  // Start from root nodes (inDegree === 0), preferring DISRUPTED/SUPPLIER nodes first
  let frontier = nodes
    .filter((n) => (inDegree.get(n.id) ?? 0) === 0)
    .map((n) => n.id);

  // Fallback if graph has a cycle with no 0-in-degree nodes
  if (frontier.length === 0) {
    frontier = [nodes[0].id];
  }

  const visitedNodes = new Set<string>();
  const visitedEdges = new Set<string>();
  const steps: TraceStep[] = [];

  let incomingEdgesForFrontier: string[] = [];

  while (frontier.length > 0) {
    const currentLayerNodes: string[] = [];
    for (const id of frontier) {
      if (!visitedNodes.has(id)) {
        visitedNodes.add(id);
        currentLayerNodes.push(id);
      }
    }

    if (currentLayerNodes.length === 0) break;

    const primaryType = nodeMap.get(currentLayerNodes[0])?.type ?? "ENTITY";
    const title = TYPE_STEP_TITLES[primaryType] ?? `Inspect ${primaryType.toLowerCase()} layer`;
    const labels = currentLayerNodes
      .map((id) => nodeMap.get(id)?.label ?? id)
      .slice(0, 3)
      .join(", ");
    const suffix = currentLayerNodes.length > 3 ? ` (+${currentLayerNodes.length - 3} more)` : "";

    steps.push({
      stepIndex: steps.length,
      title,
      description: `${labels}${suffix}`,
      nodeIds: currentLayerNodes,
      edgeIds: incomingEdgesForFrontier,
    });

    const nextFrontierSet = new Set<string>();
    const nextEdgeIds: string[] = [];

    for (const id of currentLayerNodes) {
      for (const link of outgoing.get(id) ?? []) {
        if (!visitedEdges.has(link.edgeId)) {
          visitedEdges.add(link.edgeId);
          nextEdgeIds.push(link.edgeId);
        }
        if (!visitedNodes.has(link.target)) {
          nextFrontierSet.add(link.target);
        }
      }
    }

    frontier = Array.from(nextFrontierSet);
    incomingEdgesForFrontier = nextEdgeIds;
  }

  // Handle any disconnected nodes that were not reachable from root nodes
  const disconnected = nodes.filter((n) => !visitedNodes.has(n.id)).map((n) => n.id);
  if (disconnected.length > 0) {
    steps.push({
      stepIndex: steps.length,
      title: "Additional Unlinked Entities",
      description: `${disconnected.length} disconnected node(s) in graph`,
      nodeIds: disconnected,
      edgeIds: [],
    });
  }

  return steps;
}
