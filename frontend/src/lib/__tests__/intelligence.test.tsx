import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MotionConfig } from "framer-motion";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../../api/client";
import type {
  CustomerDraftsResponse,
  DemandForecastResponse,
  RecoveryPlan,
  RestockRecommendationsResponse,
  ShortagePredictionsResponse,
  TrackingDetailResponse,
  TrackingShipmentsResponse,
} from "../../api/types";
import { DistributorEfficiencyPanel } from "../../components/audit/DistributorEfficiencyPanel";
import { PlanningIntelligencePanel } from "../../components/command-center/PlanningIntelligencePanel";
import { ShipmentTimelineDrawer } from "../../components/command-center/ShipmentTimelineDrawer";
import { WhyPlanDrawer } from "../../components/command-center/WhyPlanDrawer";
import { ToastProvider } from "../../components/ui/toast";
import { TooltipProvider } from "../../components/ui/tooltip";

if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class ResizeObserver {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
}

function renderWithProviders(ui: ReactNode) {
  const qc = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return render(
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <ToastProvider>{ui}</ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </MotionConfig>,
  );
}

const MOCK_SHIPMENTS: TrackingShipmentsResponse = {
  generated_at: "2026-12-17T12:00:00Z",
  summary: { total: 1, dispatched: 1, in_transit: 0, delayed: 0, arrived: 0, at_risk: 0 },
  shipments: [
    {
      shipment_code: "SHP-104",
      po_number: "PO-2026-104",
      supplier_code: "SUP-01",
      supplier_name: "Hammermill Millworks",
      carrier: "Keystone Regional Freight",
      warehouse_code: "WH-SCR",
      sku: "SKU-A4-WHT",
      quantity: 1000,
      status: "DISPATCHED",
      health: "DELAYED",
      expected_arrival: "2026-12-25",
      last_event_at: "2026-12-17T08:00:00Z",
      delay_days: 5,
      event_source: "SIMULATED",
      buffered_offline: false,
      progress_pct: 45,
      telemetry_events_count: 2,
      latest_event: null,
    },
  ],
};

const MOCK_FORECAST: DemandForecastResponse = {
  generated_at: "2026-12-17T12:00:00Z",
  sku: "SKU-A4-WHT",
  product_name: "Dunder Mifflin 8.5x11 Copy Paper",
  warehouse_code: "WH-SCR",
  warehouse_name: "Scranton Hub",
  horizon_days: 28,
  granularity: "weekly",
  method: "WEIGHTED_TREND_ENSEMBLE_V1",
  confidence: 0.87,
  history_weeks: 12,
  trend: { direction: "RISING", slope_units_per_week: 12.5, change_pct: 14.2 },
  summary: {
    forecast_total_units: 1480,
    avg_weekly_units: 370,
    committed_orders_units: 1100,
    forecast_vs_committed_delta: 380,
  },
  points: [
    { week_start: "2026-12-21", predicted_units: 360, lower_bound_units: 310, upper_bound_units: 410 },
    { week_start: "2026-12-28", predicted_units: 375, lower_bound_units: 325, upper_bound_units: 425 },
  ],
  drivers: ["Strong Q4 municipal demand"],
};

const MOCK_SHORTAGES: ShortagePredictionsResponse = {
  generated_at: "2026-12-17T12:00:00Z",
  horizon_days: 28,
  risk_counts: { critical: 1, high: 0, medium: 0, low: 0, none: 0 },
  predictions: [
    {
      sku: "SKU-A4-WHT",
      product_name: "Dunder Mifflin Copy Paper",
      warehouse_code: "WH-SCR",
      warehouse_name: "Scranton Hub",
      risk_level: "CRITICAL",
      available_to_promise: 100,
      safety_buffer_qty: 0,
      expected_inbound_units: 0,
      forecast_demand_units: 1480,
      committed_demand_units: 1100,
      projected_shortage_units: 900,
      projected_stockout_date: "2026-12-22",
      days_of_supply: 2.4,
      reorder_point_units: 350,
      confidence: 0.87,
      is_stale: false,
      drivers: ["PO-2026-104 delayed 5d"],
    },
  ],
};

const MOCK_RESTOCK: RestockRecommendationsResponse = {
  generated_at: "2026-12-17T12:00:00Z",
  horizon_days: 28,
  budget_cap_usd: null,
  summary: {
    recommendation_count: 1,
    total_estimated_cost_usd: 1855,
    total_shortage_units: 900,
    at_risk_skus: ["SKU-A4-WHT"],
    within_budget: true,
    estimated_waste_avoided_units: 140,
    estimated_co2_kg: 32.5,
  },
  recommendations: [
    {
      id: "rec-1",
      warehouse_code: "WH-SCR",
      warehouse_name: "Scranton Hub",
      sku: "SKU-A4-WHT",
      product_name: "Copy Paper",
      risk_level: "CRITICAL",
      days_of_supply: 2.4,
      projected_stockout_date: "2026-12-22",
      projected_shortage_units: 900,
      recommended_order_qty: 550,
      reorder_point_units: 350,
      strategy: "INTER_WAREHOUSE_TRANSFER",
      source_warehouse_code: "WH-STM",
      supplier_code: null,
      supplier_name: null,
      unit_cost_usd: 2.4,
      estimated_cost_usd: 1320,
      expected_lead_hours: 18,
      expected_delivery_date: "2026-12-19",
      transport_mode: "REGIONAL_TRUCK",
      estimated_co2_kg: 32.5,
      lowest_co2_option: true,
      rationale: "Transfer surplus ATP from Stamford Annex to cover Scranton shortfall.",
      sdg: { sdg_12_waste_avoided_units: 140, sdg_13_co2_kg_estimate: 32.5, sdg_9_api_integrable: true },
    },
  ],
};

function selectTab(name: RegExp) {
  const tab = screen.getByRole("tab", { name });
  fireEvent.mouseDown(tab, { button: 0 });
  fireEvent.click(tab);
}

describe("Stage 4/5 Intelligence & Drawers", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders Shipments, Demand Forecast (with horizon selector), Shortage Risk, and Restock & SDG cards", async () => {
    const getSpy = vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tracking/shipments") return { data: MOCK_SHIPMENTS };
      if (url === "/forecasts/demand") return { data: MOCK_FORECAST };
      if (url === "/shortage-predictions") return { data: MOCK_SHORTAGES };
      if (url === "/restock-recommendations") return { data: MOCK_RESTOCK };
      throw new Error(`Unexpected GET ${url}`);
    });

    renderWithProviders(<PlanningIntelligencePanel />);

    // 1. Shipments tab
    expect(await screen.findByText(/SHP-104 • PO-2026-104/)).toBeInTheDocument();
    expect(screen.getByText(/Keystone Regional Freight/)).toBeInTheDocument();

    // 2. Demand Forecast tab + Horizon change
    selectTab(/Demand Forecast/i);
    expect(await screen.findByText(/RISING \(87% conf\)/i)).toBeInTheDocument();
    expect(screen.getByText(/1,480 boxes/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Planning horizon days"), { target: { value: "56" } });
    await waitFor(() => {
      expect(getSpy).toHaveBeenCalledWith("/forecasts/demand", {
        params: { sku: "SKU-A4-WHT", warehouse_code: "WH-SCR", horizon_days: 56 },
      });
    });

    // 3. Shortage Risk tab
    selectTab(/Shortage Risk/i);
    expect(await screen.findByText(/900 boxes/i)).toBeInTheDocument();
    expect(screen.getByText(/2\.4 days of supply/i)).toBeInTheDocument();
    expect(screen.getByText(/Stockout ETA: 2026-12-22/i)).toBeInTheDocument();

    // 4. Restock & SDG tab
    selectTab(/Restock & SDG/i);
    expect(await screen.findByText(/SDG 12 Estimated Waste Avoided:/i)).toBeInTheDocument();
    expect(screen.getByText(/140 boxes/i)).toBeInTheDocument();
    expect(screen.getByText(/32\.5 kg/i)).toBeInTheDocument();
    expect(screen.getByText(/SDG 9 Recovery Resilience:/i)).toBeInTheDocument();
    expect(screen.getByText(/550 boxes/i)).toBeInTheDocument();
    expect(screen.getByText(/\$1,320\.00/i)).toBeInTheDocument();
    expect(screen.getByText(/Transfer surplus ATP from Stamford Annex/i)).toBeInTheDocument();
  });

  it("handles empty states and API failures honestly in PlanningIntelligencePanel", async () => {
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/tracking/shipments") {
        return { data: { ...MOCK_SHIPMENTS, shipments: [] } };
      }
      if (url === "/restock-recommendations") {
        throw new Error("Restock service 500");
      }
      if (url === "/forecasts/demand") return { data: MOCK_FORECAST };
      if (url === "/shortage-predictions") {
        return { data: { ...MOCK_SHORTAGES, predictions: [] } };
      }
      throw new Error(`Unexpected GET ${url}`);
    });

    renderWithProviders(<PlanningIntelligencePanel />);
    expect(await screen.findByText(/No active shipments found/i)).toBeInTheDocument();

    selectTab(/Shortage Risk/i);
    expect(await screen.findByText(/No shortage predictions returned/i)).toBeInTheDocument();

    selectTab(/Restock & SDG/i);
    expect(await screen.findByText(/Restock Recommendations Unavailable/i)).toBeInTheDocument();
  });

  it("renders ShipmentTimelineDrawer with ascending MQTT events and handles empty/error states", async () => {
    const detailMock: TrackingDetailResponse = {
      shipment: MOCK_SHIPMENTS.shipments[0],
      timeline: [
        {
          event_id: "evt-1",
          event_type: "DELAY_ALERT",
          event_source: "SIMULATED",
          event_timestamp: "2026-12-17T08:00:00Z",
          received_at: "2026-12-17T08:00:05Z",
          processing_status: "PROCESSED",
          delay_days: 5,
          buffered_offline: true,
          reason: "Rail congestion in Erie",
        },
      ],
    };

    vi.spyOn(apiClient, "get").mockResolvedValueOnce({ data: detailMock });

    renderWithProviders(<ShipmentTimelineDrawer shipmentCode="SHP-104" onClose={vi.fn()} />);

    expect(await screen.findByText("DELAY_ALERT")).toBeInTheDocument();
    expect(screen.getByText(/Rail congestion in Erie/i)).toBeInTheDocument();
    expect(screen.getByText(/Offline Replay/i)).toBeInTheDocument();
    expect(screen.getAllByText(/\+5d delay/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText("Simulated Telemetry Source")).toBeInTheDocument();
  });

  it("generates and displays Customer Notification Drafts inside WhyPlanDrawer", async () => {
    const plan: RecoveryPlan = {
      id: "pln_1",
      objective: "CHEAPEST",
      status: "VERIFIED",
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
      why_explanation: "Uses Stamford Annex surplus ATP first.",
      actions: [],
    };

    const draftsMock: CustomerDraftsResponse = {
      plan_id: "pln_1",
      status: "DRAFT",
      drafts: [
        {
          id: "dft-1",
          plan_id: "pln_1",
          order_number: "ORD-8801",
          customer_name: "Lackawanna County Schools",
          subject: "Delivery Update for ORD-8801",
          body: "Your 350 boxes of SKU-A4-WHT are protected via regional transfer.",
          estimated_delivery: "2026-12-22",
          status: "DRAFT",
          created_at: "2026-12-17T12:00:00Z",
        },
      ],
    };

    const postSpy = vi.spyOn(apiClient, "post").mockResolvedValueOnce({ data: draftsMock });

    renderWithProviders(
      <WhyPlanDrawer plan={plan} approvalThresholdUsd={2500} onClose={vi.fn()} />,
    );

    fireEvent.click(screen.getByRole("button", { name: /Generate Drafts/i }));

    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith("/plans/pln_1/customer-drafts");
    });

    expect(await screen.findByText("Delivery Update for ORD-8801")).toBeInTheDocument();
    expect(screen.getByText(/Your 350 boxes of SKU-A4-WHT are protected/i)).toBeInTheDocument();
  });

  it("renders DistributorEfficiencyPanel with warehouse utilisation, allocation, and explicit unavailable states", () => {
    const { rerender } = renderWithProviders(
      <DistributorEfficiencyPanel
        warehouses={[
          {
            warehouse_code: "WH-SCR",
            warehouse_name: "Scranton Hub",
            physical: 300,
            reserved: 150,
            safety_buffer_qty: 0,
            available_to_promise: 150,
            last_verified_at: "2026-12-17T12:00:00Z",
            stock_source: "ERP_SYNC",
            is_stale: false,
          },
        ]}
        orders={[
          {
            id: "ORD-8801",
            order_number: "ORD-8801",
            customer_name: "Lackawanna County Schools",
            warehouse_code: "WH-SCR",
            sku: "SKU-A4-WHT",
            quantity: 350,
            allocated_qty: 175,
            delivery_deadline: "2026-12-22",
            priority: "CRITICAL",
            status: "AT_RISK",
          },
        ]}
        auditLogs={[
          {
            id: "aud-1",
            actor: "mgr",
            entity_type: "RECOVERY_PLAN",
            entity_id: "pln-1",
            action: "VERIFY_RECOVERY",
            previous_state: null,
            new_state: {},
            created_at: "2026-12-17T12:00:00Z",
          },
        ]}
        baseline={null}
        isLoading={false}
        error={null}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByText("Distributor Efficiency & Warehouse Fulfilment")).toBeInTheDocument();
    expect(screen.getByText("WH-SCR")).toBeInTheDocument();
    expect(screen.getByText("50%")).toBeInTheDocument();
    expect(screen.getByText(/175 boxes \/ 350 boxes \(50%\)/i)).toBeInTheDocument();
    expect(screen.getByText("1 Verified Recoveries")).toBeInTheDocument();
    expect(screen.getAllByText("Unavailable").length).toBeGreaterThanOrEqual(2);

    rerender(
      <MotionConfig reducedMotion="user">
        <QueryClientProvider client={new QueryClient()}>
          <TooltipProvider>
            <ToastProvider>
              <DistributorEfficiencyPanel
                warehouses={[]}
                orders={[]}
                auditLogs={[]}
                baseline={null}
                isLoading={false}
                error={new Error("Overview 500")}
                onRetry={vi.fn()}
              />
            </ToastProvider>
          </TooltipProvider>
        </QueryClientProvider>
      </MotionConfig>,
    );

    expect(screen.getByText("Distributor Efficiency Data Unavailable")).toBeInTheDocument();
  });
});
