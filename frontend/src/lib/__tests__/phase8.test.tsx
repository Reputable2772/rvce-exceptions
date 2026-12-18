import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { MotionConfig } from "framer-motion";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient, getSessionDemoToken, setSessionDemoToken } from "../../api/client";
import type { BlastRadiusGraph as BlastGraphPayload } from "../../api/types";
import { BlastRadiusGraph } from "../../components/command-center/BlastRadiusGraph";
import { JudgeExperienceBar } from "../../components/command-center/JudgeExperienceBar";
import { RecoveryPlanScatterPlot } from "../../components/command-center/RecoveryPlanScatterPlot";
import { SupplyNetworkMap } from "../../components/command-center/SupplyNetworkMap";
import { AppShell } from "../../components/layout/AppShell";
import { ToastProvider } from "../../components/ui/toast";
import { TooltipProvider } from "../../components/ui/tooltip";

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
  window.sessionStorage.clear();
});

function renderWithProviders(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <ToastProvider>
            <MemoryRouter>{ui}</MemoryRouter>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </MotionConfig>,
  );
}

describe("Phase 8: Visual Polish, Graph Controls, Security & AppShell QA", () => {
  it("renders BlastRadiusGraph legend and progressive tracing controls", () => {
    const graph: BlastGraphPayload = {
      nodes: [
        { id: "S-1", type: "SUPPLIER", label: "Vendor A", status: "DISRUPTED" },
        { id: "PO-1", type: "PURCHASE_ORDER", label: "PO-1", status: "DELAYED" },
        { id: "ORD-1", type: "CUSTOMER_ORDER", label: "Order 1", status: "AT_RISK" },
      ],
      edges: [
        { source: "S-1", target: "PO-1", label: "+5d delay" },
        { source: "PO-1", target: "ORD-1", label: "Shortfall" },
      ],
    };

    renderWithProviders(
      <BlastRadiusGraph
        graph={graph}
        isLoading={false}
        error={null}
        hasActiveDisruption
      />,
    );

    expect(screen.getByText("Normal")).toBeInTheDocument();
    expect(screen.getAllByText("Delayed").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("At Risk / Shortage")).toBeInTheDocument();
    expect(screen.getAllByText("Disrupted").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Protected / Safe")).toBeInTheDocument();

    const startBtn = screen.getByRole("button", { name: /start trace/i });
    const pauseBtn = screen.getByRole("button", { name: /pause/i });
    const resetBtn = screen.getByRole("button", { name: /reset graph/i });

    expect(startBtn).toBeEnabled();
    expect(pauseBtn).toBeDisabled();

    fireEvent.click(startBtn);
    expect(pauseBtn).toBeEnabled();

    fireEvent.click(pauseBtn);
    expect(pauseBtn).toBeDisabled();

    fireEvent.click(resetBtn);
    expect(startBtn).toBeEnabled();
  });

  it("never embeds VITE secrets in session token storage", () => {
    expect(getSessionDemoToken()).toBe("");
    setSessionDemoToken("  runtime-token-123  ");
    expect(getSessionDemoToken()).toBe("runtime-token-123");
    setSessionDemoToken("");
    expect(getSessionDemoToken()).toBe("");
  });

  it("renders AppShell navigation and health status cleanly", async () => {
    vi.spyOn(apiClient, "get").mockResolvedValueOnce({
      data: {
        status: "ok",
        demo_mode: true,
        components: {
          database: "up",
          milp_solver: "up",
          llm_provider: "gemini-2.5-flash",
          mqtt_simulator: "ready",
        },
      },
    } as never);

    renderWithProviders(
      <AppShell>
        <div>Workspace Content</div>
      </AppShell>,
    );

    expect(screen.getByText("Workspace Content")).toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: /primary navigation/i })).toBeInTheDocument();
    expect(await screen.findByText("API Online")).toBeInTheDocument();
    expect(screen.getByText("MILP Solver Ready")).toBeInTheDocument();
  });

  it("renders OpenStreetMap empty state when locations are unavailable and plots geo nodes from backend coordinates", () => {
    const { rerender } = renderWithProviders(<SupplyNetworkMap warehouses={[]} />);
    expect(screen.getByText("Location data unavailable")).toBeInTheDocument();

    rerender(
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={new QueryClient()}>
          <TooltipProvider>
            <ToastProvider>
              <MemoryRouter>
                <SupplyNetworkMap
                  warehouses={[
                    {
                      warehouse_code: "WH-SCR",
                      warehouse_name: "Scranton Hub",
                      physical: 300,
                      reserved: 200,
                      safety_buffer_qty: 0,
                      available_to_promise: 100,
                      last_verified_at: "2026-12-17T12:00:00Z",
                      stock_source: "ERP_SYNC",
                      is_stale: false,
                      city: "Scranton, PA",
                      lat: 41.409,
                      lng: -75.6624,
                    } as never,
                    {
                      warehouse_code: "WH-STM",
                      warehouse_name: "Stamford Annex",
                      physical: 550,
                      reserved: 100,
                      safety_buffer_qty: 0,
                      available_to_promise: 450,
                      last_verified_at: "2026-12-17T12:00:00Z",
                      stock_source: "ERP_SYNC",
                      is_stale: false,
                      city: "Stamford, CT",
                      lat: 41.0534,
                      lng: -73.5387,
                    } as never,
                  ]}
                  graph={{
                    nodes: [
                      { id: "WH-SCR", type: "WAREHOUSE", label: "Scranton Hub", status: "SHORTAGE" },
                      { id: "WH-STM", type: "WAREHOUSE", label: "Stamford Annex", status: "SAFE" },
                    ],
                    edges: [{ source: "WH-STM", target: "WH-SCR", label: "Transfer" }],
                  }}
                />
              </MemoryRouter>
            </ToastProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </MotionConfig>,
    );

    expect(screen.getByText(/2 OpenStreetMap Nodes/i)).toBeInTheDocument();
    expect(screen.getByLabelText("OpenStreetMap Supply Network")).toBeInTheDocument();
  });

  it("opens CommandPalette on Ctrl+K and filters operational commands", async () => {
    renderWithProviders(
      <AppShell>
        <div>Workspace Content</div>
      </AppShell>,
    );

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const searchInput = await screen.findByLabelText("Command palette search");
    expect(searchInput).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: "Audit" } });
    expect(screen.getByText(/Audit & Sustainability \(\/audit\)/i)).toBeInTheDocument();
  });

  it("renders JudgeExperienceBar steps and blocks downstream steps when confirmation is pending", () => {
    renderWithProviders(
      <JudgeExperienceBar
        disruption={{
          id: "dis-1",
          source_type: "EMAIL",
          supplier_id: "SUP-01",
          po_number: "PO-2026-104",
          sku: "SKU-A4-WHT",
          affected_qty: 1000,
          original_delivery: "2026-12-20",
          revised_delivery: "2026-12-25",
          delay_days: 5,
          requires_confirmation: true,
          field_confidences: {},
          validation_errors: [],
          status: "NEEDS_CONFIRMATION",
        }}
        impactSummary={null}
        ordersAtRiskCount={0}
        simulationResult={null}
        plansResult={null}
        selectedPlan={null}
      />,
    );

    expect(screen.getByText("1. INCIDENT")).toBeInTheDocument();
    expect(screen.getByText("6. VERIFICATION")).toBeInTheDocument();
    fireEvent.click(screen.getByText("2. IMPACT"));
    expect(screen.getByText(/Blocked: Ingest and confirm a disruption first/i)).toBeInTheDocument();
  });

  it("renders RecoveryPlanScatterPlot only for actual returned plans without fabricating placeholders", () => {
    const { container, rerender } = renderWithProviders(
      <RecoveryPlanScatterPlot plans={[]} selectedPlanId={null} onSelectPlan={vi.fn()} />,
    );
    expect(container.querySelector(".recharts-responsive-container")).toBeNull();

    rerender(
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={new QueryClient()}>
          <TooltipProvider>
            <ToastProvider>
              <MemoryRouter>
                <RecoveryPlanScatterPlot
                  plans={[
                    {
                      id: "pln_cheapest",
                      objective: "CHEAPEST",
                      status: "PROPOSED",
                      estimated_cost_usd: 1855,
                      completion_hours: 28,
                      orders_protected_count: 3,
                      orders_at_risk_count: 1,
                      protected_order_numbers: ["ORD-8801", "ORD-8802", "ORD-8803"],
                      at_risk_order_numbers: ["ORD-8804"],
                      is_relaxed: false,
                      relaxed_constraints: [],
                      requires_manager_override: false,
                      constraint_status: "VALIDATED",
                      why_explanation: "Lowest cost",
                      actions: [],
                    },
                    {
                      id: "pln_fastest",
                      objective: "FASTEST",
                      status: "PROPOSED",
                      estimated_cost_usd: 4055,
                      completion_hours: 20,
                      orders_protected_count: 4,
                      orders_at_risk_count: 0,
                      protected_order_numbers: ["ORD-8801", "ORD-8802", "ORD-8803", "ORD-8804"],
                      at_risk_order_numbers: [],
                      is_relaxed: false,
                      relaxed_constraints: [],
                      requires_manager_override: true,
                      constraint_status: "VALIDATED",
                      why_explanation: "Fastest completion",
                      actions: [],
                    },
                  ]}
                  selectedPlanId="pln_cheapest"
                  onSelectPlan={vi.fn()}
                />
              </MemoryRouter>
            </ToastProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </MotionConfig>,
    );

    expect(screen.getByText(/Cost vs\. Recovery Time Trade-Off \(2 Returned Plans\)/i)).toBeInTheDocument();
  });

  it("toggles between Onyx Dark and Onyx Light and persists resilience-theme", async () => {
    window.localStorage.removeItem("resilience-theme");
    renderWithProviders(
      <AppShell>
        <div>Theme Test</div>
      </AppShell>,
    );

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    const toggleBtn = await screen.findByLabelText("Switch to Onyx Light mode");
    fireEvent.click(toggleBtn);

    expect(document.documentElement.classList.contains("light")).toBe(true);
    expect(window.localStorage.getItem("resilience-theme")).toBe("light");

    const backToDark = await screen.findByLabelText("Switch to Onyx Dark mode");
    fireEvent.click(backToDark);

    expect(document.documentElement.classList.contains("dark")).toBe(true);
    expect(window.localStorage.getItem("resilience-theme")).toBe("dark");
  });
});
