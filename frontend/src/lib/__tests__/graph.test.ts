import { describe, expect, it } from "vitest";
import { isEndpointUnavailableError, NormalizedApiError } from "../../api/client";
import type { BlastRadiusEdge, BlastRadiusNode } from "../../api/types";
import { computeDynamicBlastLayout } from "../graphLayout";
import { buildDynamicTraceSteps } from "../graphTrace";

describe("dynamic blast-radius layout & progressive tracing", () => {
  it("handles empty graphs gracefully", () => {
    expect(computeDynamicBlastLayout([], [])).toEqual([]);
    expect(buildDynamicTraceSteps([], [])).toEqual([]);
  });

  it("computes non-overlapping layout and dynamic trace for arbitrary non-seeded IDs", () => {
    const nodes: BlastRadiusNode[] = [
      { id: "VND-900", type: "SUPPLIER", label: "Acme Pulp", status: "DISRUPTED" },
      { id: "VND-901", type: "SUPPLIER", label: "Backup Mill", status: "NORMAL" },
      { id: "PO-77", type: "PURCHASE_ORDER", label: "PO-77", status: "DELAYED" },
      { id: "MAT-X", type: "PRODUCT", label: "Kraft Roll", status: "AT_RISK" },
      { id: "HUB-WEST", type: "WAREHOUSE", label: "Reno Hub", status: "SHORTAGE" },
      { id: "HUB-EAST", type: "WAREHOUSE", label: "Newark Hub", status: "SAFE" },
      { id: "SO-1", type: "CUSTOMER_ORDER", label: "Client A", status: "AT_RISK" },
      { id: "SO-2", type: "CUSTOMER_ORDER", label: "Client B", status: "SAFE" },
      { id: "SO-3", type: "CUSTOMER_ORDER", label: "Client C", status: "PROTECTED" },
    ];
    const edges: BlastRadiusEdge[] = [
      { source: "VND-900", target: "PO-77", label: "+4d delay" },
      { source: "PO-77", target: "MAT-X", label: "500 units" },
      { source: "MAT-X", target: "HUB-WEST", label: "Shortfall: 200" },
      { source: "HUB-WEST", target: "SO-1", label: "Due tomorrow" },
      { source: "HUB-EAST", target: "SO-2", label: "On track" },
    ];

    const positioned = computeDynamicBlastLayout(nodes, edges);
    expect(positioned).toHaveLength(nodes.length);

    // Every node must have unique (x, y) coordinates
    const coords = new Set(positioned.map((p) => `${p.x}:${p.y}`));
    expect(coords.size).toBe(nodes.length);

    // Trace steps must cover all nodes, including disconnected HUB-EAST / SO-2 / SO-3
    const steps = buildDynamicTraceSteps(nodes, edges);
    expect(steps.length).toBeGreaterThanOrEqual(5);
    const tracedNodeIds = new Set(steps.flatMap((s) => s.nodeIds));
    expect(tracedNodeIds.size).toBe(nodes.length);
  });

  it("identifies unavailable endpoints cleanly without treating business errors as 404", () => {
    expect(isEndpointUnavailableError(new NormalizedApiError(404, "NOT_FOUND", "Missing"))).toBe(
      true,
    );
    expect(
      isEndpointUnavailableError(new NormalizedApiError(0, "NETWORK_ERROR", "Offline")),
    ).toBe(true);
    expect(
      isEndpointUnavailableError(
        new NormalizedApiError(422, "CONFIRMATION_REQUIRED", "Needs confirmation"),
      ),
    ).toBe(false);
  });
});
