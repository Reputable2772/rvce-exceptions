import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  apiClient,
  getSessionDemoToken,
  isEndpointUnavailableError,
  NormalizedApiError,
  setSessionDemoToken,
} from "../../api/client";
import type { AuditLogsResponse, OverviewResponse } from "../../api/types";
import { AuditTimelineTable } from "../../components/audit/AuditTimelineTable";
import { ManualVsMilpChart } from "../../components/audit/ManualVsMilpChart";
import { SupplierReliabilityChart } from "../../components/audit/SupplierReliabilityChart";
import { ToastProvider } from "../../components/ui/toast";
import { TooltipProvider } from "../../components/ui/tooltip";
import { AuditPage } from "../../pages/AuditPage";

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
    <QueryClientProvider client={qc}>
      <TooltipProvider>
        <ToastProvider>{ui}</ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>,
  );
}

describe("Phase 6 & 7: Audit Analytics, Error Handling & Live Integration Boundaries", () => {
  it("shows explicit unavailable states on AuditPage when overview and audit-logs return 404", async () => {
    vi.spyOn(apiClient, "get").mockRejectedValue(
      new NormalizedApiError(404, "NOT_FOUND", "Route not implemented"),
    );

    renderWithProviders(<AuditPage />);

    await waitFor(() => {
      expect(screen.getByText(/Audit Logs Endpoint Unavailable/i)).toBeInTheDocument();
    });

    const analyticsTab = screen.getByRole("tab", { name: /Summary & Analytics/i });
    fireEvent.mouseDown(analyticsTab);
    fireEvent.click(analyticsTab);

    await waitFor(() => {
      expect(screen.getByText(/Warehouse Inventory Endpoint Unavailable/i)).toBeInTheDocument();
      expect(screen.getByText(/Supplier Reliability Endpoint Unavailable/i)).toBeInTheDocument();
    });
  });

  it("renders Manual vs MILP comparison and empty state cleanly", () => {
    const { rerender } = renderWithProviders(<ManualVsMilpChart baseline={null} />);
    expect(screen.getByText(/No Baseline Comparison Available Yet/i)).toBeInTheDocument();

    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TooltipProvider>
          <ToastProvider>
            <ManualVsMilpChart
              baseline={{
                manual_naive_expedite_cost_usd: 6800,
                manual_orders_protected_count: 3,
                manual_completion_hours: 48,
                manual_additional_actions_count: 5,
                recommended_plan_cost_usd: 2705,
                recommended_orders_protected_count: 4,
                recommended_completion_hours: 28,
                recommended_additional_actions_count: 3,
                estimated_savings_usd: 4095,
                sla_penalties_avoided_usd: 3550,
              }}
            />
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByText("$4,095.00")).toBeInTheDocument();
    expect(screen.getByText("$3,550.00")).toBeInTheDocument();
    expect(screen.getByText("20 hrs")).toBeInTheDocument();
  });

  it("filters and sorts supplier reliability without inventing scores", () => {
    const suppliers: OverviewResponse["suppliers"] = [
      { code: "SUP-01", name: "Hammermill", reliability_score: 0.86, expedite_lead_hours: 36 },
      { code: "SUP-02", name: "Georgia-Pacific", reliability_score: 0.95, expedite_lead_hours: 20 },
    ];

    renderWithProviders(
      <SupplierReliabilityChart
        suppliers={suppliers}
        disruptions={[]}
        isLoading={false}
        error={null}
        onRetry={() => {}}
      />,
    );

    expect(screen.getByText("95%")).toBeInTheDocument();
    expect(screen.getByText("86%")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Search suppliers"), {
      target: { value: "Georgia" },
    });
    expect(screen.getByText("95%")).toBeInTheDocument();
    expect(screen.queryByText("86%")).not.toBeInTheDocument();
  });

  it("filters audit timeline and expands previous/new state JSON diff", () => {
    const logs: AuditLogsResponse["audit_logs"] = [
      {
        id: "aud_01",
        actor: "Michael Scott",
        entity_type: "RECOVERY_PLAN",
        entity_id: "pln_protect_03",
        action: "PLAN_VERIFIED",
        previous_state: { status: "EXECUTING" },
        new_state: { status: "VERIFIED" },
        created_at: "2026-12-17T13:10:00Z",
      },
      {
        id: "aud_02",
        actor: "System",
        entity_type: "DISRUPTION",
        entity_id: "dis_01",
        action: "DISRUPTION_INGESTED",
        previous_state: null,
        new_state: { status: "ANALYZED" },
        created_at: "2026-12-17T13:00:00Z",
      },
    ];

    renderWithProviders(
      <AuditTimelineTable logs={logs} isLoading={false} error={null} onRetry={() => {}} />,
    );

    fireEvent.change(screen.getByLabelText("Filter by entity type"), {
      target: { value: "RECOVERY_PLAN" },
    });
    expect(screen.getByText("pln_protect_03")).toBeInTheDocument();
    expect(screen.queryByText("dis_01")).not.toBeInTheDocument();

    fireEvent.click(screen.getByText("pln_protect_03"));
    expect(screen.getByText("Previous State")).toBeInTheDocument();
    expect(screen.getByText("New State")).toBeInTheDocument();
  });

  it("handles session X-Demo-Token and HTTP status classification (400/401/403/404/409/422/429/500)", () => {
    setSessionDemoToken("dm-secret-token");
    expect(getSessionDemoToken()).toBe("dm-secret-token");

    const cases = [
      { status: 400, code: "VALIDATION_ERROR", unavailable: false },
      { status: 401, code: "UNAUTHORIZED_NON_DEMO", unavailable: false },
      { status: 403, code: "FORBIDDEN", unavailable: false },
      { status: 404, code: "NOT_FOUND", unavailable: true },
      { status: 409, code: "STALE_PLAN", unavailable: false },
      { status: 422, code: "SOLVER_INFEASIBLE", unavailable: false },
      { status: 429, code: "RATE_LIMITED", unavailable: false },
      { status: 500, code: "INTERNAL_ERROR", unavailable: false },
      { status: 0, code: "NETWORK_ERROR", unavailable: true },
    ];

    for (const c of cases) {
      const err = new NormalizedApiError(c.status, c.code, `Status ${c.status}`);
      expect(isEndpointUnavailableError(err)).toBe(c.unavailable);
    }
  });
});
