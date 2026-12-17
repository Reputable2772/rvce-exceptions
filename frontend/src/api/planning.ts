import { useQuery } from "@tanstack/react-query";
import { apiClient } from "./client";
import type {
  DemandForecastResponse,
  RestockRecommendationsResponse,
  ShortagePredictionsResponse,
  TrackingDetailResponse,
  TrackingShipmentsResponse,
} from "./types";

export function useTrackingShipmentsQuery() {
  return useQuery({
    queryKey: ["tracking", "shipments"],
    queryFn: async () => {
      const { data } = await apiClient.get<TrackingShipmentsResponse>("/tracking/shipments");
      return data;
    },
    refetchInterval: 10000,
    retry: false,
  });
}

export function useTrackingShipmentDetailQuery(shipmentCode: string | null) {
  return useQuery({
    queryKey: ["tracking", "shipment", shipmentCode],
    queryFn: async () => {
      const { data } = await apiClient.get<TrackingDetailResponse>(
        `/tracking/shipments/${encodeURIComponent(shipmentCode!)}`,
      );
      return data;
    },
    enabled: Boolean(shipmentCode),
    retry: false,
  });
}

export function useDemandForecastQuery(sku: string, warehouseCode: string, horizonDays = 28) {
  return useQuery({
    queryKey: ["forecasts", "demand", sku, warehouseCode, horizonDays],
    queryFn: async () => {
      const { data } = await apiClient.get<DemandForecastResponse>("/forecasts/demand", {
        params: { sku, warehouse_code: warehouseCode, horizon_days: horizonDays },
      });
      return data;
    },
    enabled: Boolean(sku && warehouseCode),
    retry: false,
  });
}

export function useShortagePredictionsQuery(horizonDays = 28) {
  return useQuery({
    queryKey: ["shortage-predictions", horizonDays],
    queryFn: async () => {
      const { data } = await apiClient.get<ShortagePredictionsResponse>("/shortage-predictions", {
        params: { horizon_days: horizonDays },
      });
      return data;
    },
    refetchInterval: 15000,
    retry: false,
  });
}

export function useRestockRecommendationsQuery(horizonDays = 28) {
  return useQuery({
    queryKey: ["restock-recommendations", horizonDays],
    queryFn: async () => {
      const { data } = await apiClient.get<RestockRecommendationsResponse>(
        "/restock-recommendations",
        { params: { horizon_days: horizonDays } },
      );
      return data;
    },
    refetchInterval: 15000,
    retry: false,
  });
}
