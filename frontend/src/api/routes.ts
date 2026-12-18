import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "@/api/client";

export type RouteOptimizationMode = "balanced" | "fastest" | "cheapest";

export interface RouteStopDto {
  stop_number: number;
  order_number: string;
  customer_name: string;
  priority: string;
  load_boxes: number;
  leg_distance_miles: number;
  eta_window: string;
  on_time: boolean;
  lat?: number | null;
  lng?: number | null;
}

export interface RouteUpstreamLaneDto {
  action_id: string;
  lane_label: string;
  mode: string;
  quantity_label: string;
  eta_hours: number;
  eta_tone: "success" | "warning" | "default";
  solver_cost_usd: number;
}

export interface OptimizeRouteResponse {
  route_id: string;
  warehouse_code: string;
  warehouse_name?: string;
  origin_lat?: number | null;
  origin_lng?: number | null;
  mode: RouteOptimizationMode;
  generated_at: string;
  kpis: {
    total_distance_miles: number;
    distance_saved_miles: number;
    stops_sequenced: number;
    total_stops: number;
    total_load_boxes: number;
    estimated_transit_minutes: number;
    estimated_transit_label: string;
    route_cost_usd: number;
    fuel_savings_pct: number;
    co2_saved_tonnes: number;
    all_sla_windows_met: boolean;
  };
  stops: RouteStopDto[];
  upstream_lanes: RouteUpstreamLaneDto[];
}

export interface DispatchRouteRequest {
  route_id: string;
  warehouse_code: string;
  mode: RouteOptimizationMode;
  idempotency_key: string;
}

export interface DispatchRouteResponse {
  route_id: string;
  status: "DISPATCHED";
  dispatched_at: string;
  audit_log_id: string;
}

export function useRouteOptimizeQuery(
  warehouseCode = "WH-SCR",
  mode: RouteOptimizationMode = "balanced",
  disruptionId?: string,
) {
  return useQuery({
    queryKey: ["routes", "optimize", warehouseCode, mode, disruptionId ?? null] as const,
    queryFn: async () => {
      const { data } = await apiClient.get<OptimizeRouteResponse>("/routes/optimize", {
        params: {
          warehouse_code: warehouseCode,
          mode,
          ...(disruptionId ? { disruption_id: disruptionId } : {}),
        },
      });
      return data;
    },
    retry: false,
  });
}

export function useRouteDispatchMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: DispatchRouteRequest) => {
      const { data } = await apiClient.post<DispatchRouteResponse>("/routes/dispatch", body);
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["audit-logs"] });
    },
  });
}
