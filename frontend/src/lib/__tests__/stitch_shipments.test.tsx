import "@testing-library/jest-dom/vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MotionConfig } from "framer-motion";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { apiClient } from "../../api/client";
import { ToastProvider } from "../../components/ui/toast";
import { TooltipProvider } from "../../components/ui/tooltip";
import { IncidentProvider } from "../../context/IncidentContext";
import { OrdersPage } from "../../pages/OrdersPage";
import { ShipmentsPage } from "../../pages/ShipmentsPage";

function renderWithProviders(ui: ReactNode, initialEntry = "/shipments") {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 0 } },
  });
  return render(
    <MotionConfig reducedMotion="user">
      <QueryClientProvider client={qc}>
        <TooltipProvider>
          <ToastProvider>
            <IncidentProvider>
              <MemoryRouter initialEntries={[initialEntry]}>{ui}</MemoryRouter>
            </IncidentProvider>
          </ToastProvider>
        </TooltipProvider>
      </QueryClientProvider>
    </MotionConfig>,
  );
}

describe("Stitch ShipmentsPage & Delivery Route Optimizer", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders Shipment Tracking view with telemetry overlay, filters, and Stitch fallback table", async () => {
    vi.spyOn(apiClient, "get").mockRejectedValue(new Error("offline"));

    renderWithProviders(<ShipmentsPage />);

    expect(screen.getByText("Live Telemetry Map & Warehouse Overlay")).toBeInTheDocument();
    expect(screen.getByText("Simulated Telemetry")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Search shipments by ID or carrier")).toBeInTheDocument();
    expect(await screen.findByText("Penn Central Freight")).toBeInTheDocument();
    expect(screen.getAllByText(/SHP-1042/).length).toBeGreaterThan(0);

    // Filter by search input
    const table = screen.getByRole("table");
    const search = screen.getByPlaceholderText("Search shipments by ID or carrier");
    fireEvent.change(search, { target: { value: "Valley Express" } });
    expect(within(table).getByText(/SHP-1043/)).toBeInTheDocument();
    expect(within(table).queryByText(/SHP-1042/)).not.toBeInTheDocument();

    // Clear search and test Delayed chip
    fireEvent.change(search, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Delayed" }));
    expect(within(table).getByText(/SHP-1042/)).toBeInTheDocument();
    expect(within(table).queryByText(/SHP-1043/)).not.toBeInTheDocument();
  });

  it("switches to Delivery Route Optimizer and updates KPIs across route modes", () => {
    vi.spyOn(apiClient, "get").mockRejectedValue(new Error("offline"));

    renderWithProviders(<OrdersPage />, "/orders");

    fireEvent.click(screen.getByRole("button", { name: "Delivery Route Optimizer" }));

    expect(
      screen.getByText("Delivery Route Optimizer · Multi-Stop VRP & MILP Dispatch"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Optimized Multi-Stop Delivery Sequence (VRP-SCR-01)"),
    ).toBeInTheDocument();
    expect(screen.getByText(/WH-WB → WH-SCR \(ACT-501\)/)).toBeInTheDocument();

    // Default Balanced mode
    expect(screen.getByText("142 mi")).toBeInTheDocument();
    expect(screen.getByText("4h 15m")).toBeInTheDocument();
    expect(screen.getByText("$420")).toBeInTheDocument();

    // Switch to Fastest ETA
    fireEvent.click(screen.getByRole("button", { name: "Fastest ETA" }));
    expect(screen.getByText("136 mi")).toBeInTheDocument();
    expect(screen.getByText("3h 35m")).toBeInTheDocument();
    expect(screen.getByText("$565")).toBeInTheDocument();

    // Switch to Lowest Cost
    fireEvent.click(screen.getByRole("button", { name: "Lowest Cost" }));
    expect(screen.getByText("148 mi")).toBeInTheDocument();
    expect(screen.getByText("4h 50m")).toBeInTheDocument();
    expect(screen.getByText("$360")).toBeInTheDocument();
  });

  it("consumes live /routes/optimize and dispatches via /routes/dispatch", async () => {
    vi.spyOn(apiClient, "get").mockImplementation(async (url) => {
      if (url === "/overview") {
        return {
          data: {
            warehouses: [],
            customer_orders: [],
            suppliers: [],
            active_disruptions: [],
          },
        } as never;
      }
      if (url === "/products") {
        return { data: { products: [] } } as never;
      }
      if (url === "/tracking/shipments") {
        return { data: { shipments: [] } } as never;
      }
      if (url === "/routes/optimize") {
        return {
          data: {
            route_id: "VRP-SCR-01",
            warehouse_code: "WH-SCR",
            mode: "balanced",
            generated_at: "2026-12-18T05:00:00Z",
            kpis: {
              total_distance_miles: 140,
              distance_saved_miles: 24,
              stops_sequenced: 2,
              total_stops: 2,
              total_load_boxes: 650,
              estimated_transit_minutes: 252,
              estimated_transit_label: "4h 12m",
              route_cost_usd: 413,
              fuel_savings_pct: 18,
              co2_saved_tonnes: 0.42,
              all_sla_windows_met: true,
            },
            stops: [
              {
                stop_number: 1,
                order_number: "ORD-8801",
                customer_name: "Lackawanna County Schools",
                priority: "CRITICAL",
                load_boxes: 350,
                leg_distance_miles: 18,
                eta_window: "08:45 AM · On Time",
                on_time: true,
              },
              {
                stop_number: 2,
                order_number: "ORD-8802",
                customer_name: "Prince Family Printing",
                priority: "HIGH",
                load_boxes: 300,
                leg_distance_miles: 34,
                eta_window: "09:50 AM · On Time",
                on_time: true,
              },
            ],
            upstream_lanes: [
              {
                action_id: "LANE-1",
                lane_label: "WH-STM → WH-SCR (LANE-1)",
                mode: "Inter-warehouse Transfer",
                quantity_label: "Available ATP",
                eta_hours: 18,
                eta_tone: "warning",
                solver_cost_usd: 320,
              },
            ],
          },
        } as never;
      }
      throw new Error("offline");
    });

    const postSpy = vi.spyOn(apiClient, "post").mockResolvedValueOnce({
      data: {
        route_id: "VRP-SCR-01",
        status: "DISPATCHED",
        dispatched_at: "2026-12-18T05:05:00Z",
        audit_log_id: "aud_test_1",
      },
    } as never);

    renderWithProviders(<OrdersPage />, "/orders");
    fireEvent.click(screen.getByRole("button", { name: "Delivery Route Optimizer" }));

    expect(await screen.findByText("140 mi")).toBeInTheDocument();
    expect(screen.getByText("4h 12m")).toBeInTheDocument();
    expect(screen.getByText(/\$413/)).toBeInTheDocument();
    expect(screen.getByText(/WH-STM → WH-SCR \(LANE-1\)/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("link", { name: "Dispatch Route" }));
    await waitFor(() => {
      expect(postSpy).toHaveBeenCalledWith(
        "/routes/dispatch",
        expect.objectContaining({
          route_id: "VRP-SCR-01",
          warehouse_code: "WH-SCR",
          mode: "balanced",
        }),
      );
    });
  });
});
