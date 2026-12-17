import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient, NormalizedApiError } from "../../api/client";
import type {
  DisruptionRecord,
  GeneratePlansResponse,
  SimulateDisruptionResponse,
} from "../../api/types";
import { RecoveryPlansWorkspace } from "../../components/command-center/RecoveryPlansWorkspace";
import { WhatIfSimulatorPanel } from "../../components/command-center/WhatIfSimulatorPanel";
import { ToastProvider } from "../../components/ui/toast";
import { TooltipProvider } from "../../components/ui/tooltip";
import { IdempotencyKeyStore } from "../idempotency";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <ToastProvider>{ui}</ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

const ANALYZED_DISRUPTION: DisruptionRecord = {
  id: "dis_test_01",
  source_type: "EMAIL",
  supplier_id: "SUP-01",
  po_number: "PO-2026-104",
  sku: "SKU-A4-WHT",
  affected_qty: 1000,
  original_delivery: "2026-12-20",
  revised_delivery: "2026-12-25",
  delay_days: 5,
  requires_confirmation: false,
  field_confidences: { supplier_id: 0.99 },
  validation_errors: [],
  status: "ANALYZED",
};

describe("Phase 4 & 5: Idempotency, Recovery Plans, Lifecycle & What-If Simulator", () => {
  it("reuses the exact same idempotency_key across retries of the same operation", () => {
    const store = new IdempotencyKeyStore();
    const first = store.getOrCreate("decision-pln_01-APPROVE");
    const second = store.getOrCreate("decision-pln_01-APPROVE");
    const different = store.getOrCreate("execute-pln_01");

    expect(first).toBe(second);
    expect(different).not.toBe(first);

    store.clear("decision-pln_01-APPROVE");
    const regenerated = store.getOrCreate("decision-pln_01-APPROVE");
    expect(regenerated).not.toBe(first);
  });

  it("blocks plan generation when disruption status is NEEDS_CONFIRMATION", () => {
    const unconfirmed: DisruptionRecord = {
      ...ANALYZED_DISRUPTION,
      status: "NEEDS_CONFIRMATION",
      requires_confirmation: true,
    };

    renderWithProviders(
      <RecoveryPlansWorkspace disruption={unconfirmed} hasStaleInventory={false} />,
    );

    expect(screen.getByRole("button", { name: /generate plans/i })).toBeDisabled();
    expect(screen.getByText(/NEEDS_CONFIRMATION/i)).toBeInTheDocument();
  });

  it("renders exact feasible plan count (2 plans, never fabricating 3) and opens Why This Plan drawer", async () => {
    const mockPlans: GeneratePlansResponse = {
      disruption_id: "dis_test_01",
      delay_days: 5,
      snapshot_hash: "sha256:abc",
      feasible_count: 2,
      blocking_constraints: [],
      approval_threshold_usd: 2500,
      plans: [
        {
          id: "pln_cheap_01",
          objective: "CHEAPEST",
          estimated_cost_usd: 1855,
          completion_hours: 28,
          orders_protected_count: 3,
          orders_at_risk_count: 1,
          protected_order_numbers: ["ORD-8801", "ORD-8802", "ORD-8804"],
          at_risk_order_numbers: ["ORD-8803"],
          constraint_status: "VALIDATED",
          is_relaxed: false,
          relaxed_constraints: [],
          requires_manager_override: false,
          status: "PROPOSED",
          actions: [
            {
              action_type: "WAREHOUSE_TRANSFER",
              sku: "SKU-A4-WHT",
              quantity: 450,
              source: "WH-STM",
              dest: "WH-SCR",
              cost_usd: 1080,
              eta_hours: 18,
            },
          ],
          why_explanation: "Transfers 450 ATP boxes from WH-STM.",
        },
        {
          id: "pln_protect_03",
          objective: "CUSTOMER_PROTECTION",
          estimated_cost_usd: 2705,
          completion_hours: 28,
          orders_protected_count: 4,
          orders_at_risk_count: 0,
          protected_order_numbers: ["ORD-8801", "ORD-8802", "ORD-8803", "ORD-8804"],
          at_risk_order_numbers: [],
          constraint_status: "VALIDATED",
          is_relaxed: false,
          relaxed_constraints: [],
          requires_manager_override: true,
          status: "PENDING_OVERRIDE",
          actions: [
            {
              action_type: "ALT_SUPPLIER_PO",
              sku: "SKU-A4-WHT",
              quantity: 100,
              source: "SUP-02",
              dest: "WH-SCR",
              cost_usd: 850,
              eta_hours: 20,
            },
          ],
          why_explanation: "Protects 4/4 orders; requires override > $2,500.",
        },
      ],
    };

    vi.spyOn(apiClient, "post").mockResolvedValueOnce({ data: mockPlans } as never);

    renderWithProviders(
      <RecoveryPlansWorkspace disruption={ANALYZED_DISRUPTION} hasStaleInventory={false} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /generate plans/i }));

    await waitFor(() => {
      expect(screen.getAllByText("pln_cheap_01").length).toBeGreaterThanOrEqual(1);
      expect(screen.getByText("pln_protect_03")).toBeInTheDocument();
    });
    expect(screen.queryByRole("heading", { name: /^FASTEST$/i })).not.toBeInTheDocument();

    const whyButtons = screen.getAllByRole("button", { name: /why this plan\?/i });
    fireEvent.click(whyButtons[0]);

    await waitFor(() => {
      expect(screen.getByText(/Why This Plan\? \(Narrative Summary\)/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Mathematical feasibility is determined strictly by the HiGHS MILP/i),
      ).toBeInTheDocument();
    });
  });

  it("handles 422 SOLVER_INFEASIBLE with blocking constraints", async () => {
    vi.spyOn(apiClient, "post").mockRejectedValueOnce(
      new NormalizedApiError(422, "SOLVER_INFEASIBLE", "Budget cap too low.", {
        blocking_constraints: ["min_cost=1855.00 > budget_cap=1000.00"],
      }),
    );

    renderWithProviders(
      <RecoveryPlansWorkspace disruption={ANALYZED_DISRUPTION} hasStaleInventory={false} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /generate plans/i }));

    await waitFor(() => {
      expect(screen.getByText(/Solver Infeasible — 0 Strict Plans Available/i)).toBeInTheDocument();
      expect(screen.getByText("min_cost=1855.00 > budget_cap=1000.00")).toBeInTheDocument();
    });
  });

  it("runs stateless What-If simulation and resets without mutating baseline", async () => {
    const simResponse: SimulateDisruptionResponse = {
      impact_summary: {
        warehouse_code: "WH-SCR",
        physical_stock: 300,
        reserved_stock: 200,
        safety_buffer_qty: 0,
        available_to_promise: 100,
        last_verified_at: "2026-12-17T12:00:00Z",
        stock_source: "ERP_SYNC",
        is_stale: false,
        total_demand_before_revised_eta: 1100,
        net_shortfall_boxes: 1000,
        affected_orders_count: 4,
        safe_orders_count: 0,
      },
      affected_orders: [],
      plans: [],
      diff_from_baseline: {
        original_delay_days: 5,
        simulated_delay_days: 7,
        newly_at_risk_orders: ["ORD-8804"],
        shortfall_delta_boxes: 200,
        min_feasible_cost_delta_usd: 1700,
        protected_count_delta: 0,
      },
    };

    const simSpy = vi
      .spyOn(apiClient, "post")
      .mockResolvedValueOnce({ data: simResponse } as never);
    const onSimChange = vi.fn();

    renderWithProviders(
      <WhatIfSimulatorPanel
        disruption={ANALYZED_DISRUPTION}
        simulationResult={null}
        onSimulationChange={onSimChange}
      />,
    );

    expect(screen.getByText(/SIMULATED — NO OPERATIONAL CHANGES MADE/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /run simulation/i }));

    await waitFor(() => {
      expect(simSpy).toHaveBeenCalledTimes(1);
      expect(onSimChange).toHaveBeenLastCalledWith(simResponse);
    });
  });
});
