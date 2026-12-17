import type { BlastNodeType, BlastRadiusEdge, BlastRadiusNode } from "@/api/types";

const TYPE_COLUMN_ORDER: Record<BlastNodeType, number> = {
  SUPPLIER: 0,
  PURCHASE_ORDER: 1,
  PRODUCT: 2,
  WAREHOUSE: 3,
  CUSTOMER_ORDER: 4,
};

const X_GAP = 280;
const Y_GAP = 132;

export interface PositionedBlastNode {
  node: BlastRadiusNode;
  x: number;
  y: number;
  column: number;
}

/**
 * Computes deterministic 2D coordinates for any blast-radius graph returned by the backend.
 * Does not hardcode scenario IDs; handles arbitrary node counts, missing tiers, and disconnected nodes.
 */
export function computeDynamicBlastLayout(
  nodes: BlastRadiusNode[],
  edges: BlastRadiusEdge[],
): PositionedBlastNode[] {
  if (nodes.length === 0) return [];

  // Map incoming/outgoing relationships to help order nodes within a column cleanly
  const inDegree = new Map<string, number>();
  for (const n of nodes) {
    inDegree.set(n.id, 0);
  }
  for (const e of edges) {
    if (inDegree.has(e.target)) {
      inDegree.set(e.target, (inDegree.get(e.target) ?? 0) + 1);
    }
  }

  const columns = new Map<number, BlastRadiusNode[]>();
  for (const node of nodes) {
    const col = TYPE_COLUMN_ORDER[node.type] ?? 5;
    const list = columns.get(col) ?? [];
    list.push(node);
    columns.set(col, list);
  }

  const sortedColKeys = Array.from(columns.keys()).sort((a, b) => a - b);
  const positioned: PositionedBlastNode[] = [];

  sortedColKeys.forEach((colKey, visualColIdx) => {
    const colNodes = columns.get(colKey) ?? [];
    // Stable sort: connected nodes first, then by id
    const ordered = [...colNodes].sort((a, b) => {
      const degDiff = (inDegree.get(b.id) ?? 0) - (inDegree.get(a.id) ?? 0);
      if (degDiff !== 0) return degDiff;
      return a.id.localeCompare(b.id);
    });

    const totalHeight = (ordered.length - 1) * Y_GAP;
    const startY = -totalHeight / 2;

    ordered.forEach((node, rowIdx) => {
      positioned.push({
        node,
        x: visualColIdx * X_GAP,
        y: startY + rowIdx * Y_GAP,
        column: visualColIdx,
      });
    });
  });

  return positioned;
}
