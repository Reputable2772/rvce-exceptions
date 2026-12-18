import { useQuery } from "@tanstack/react-query";
import { apiClient } from "./client";
import type {
  DistributorEfficiencyResponse,
  SdgAlignmentResponse,
  SupplierReliabilityResponse,
} from "./types";

export const ANALYTICS_QUERY_KEYS = {
  distributorEfficiency: ["analytics", "distributor-efficiency"] as const,
  supplierReliability: ["analytics", "supplier-reliability"] as const,
  sdgAlignment: ["analytics", "sdg-alignment"] as const,
};

export function useDistributorEfficiencyQuery() {
  return useQuery({
    queryKey: ANALYTICS_QUERY_KEYS.distributorEfficiency,
    queryFn: async () => {
      const { data } = await apiClient.get<DistributorEfficiencyResponse>(
        "/analytics/distributor-efficiency",
      );
      return data;
    },
    refetchInterval: 15000,
    retry: false,
  });
}

export function useSupplierReliabilityQuery() {
  return useQuery({
    queryKey: ANALYTICS_QUERY_KEYS.supplierReliability,
    queryFn: async () => {
      const { data } = await apiClient.get<SupplierReliabilityResponse>(
        "/analytics/supplier-reliability",
      );
      return data;
    },
    refetchInterval: 15000,
    retry: false,
  });
}

export function useSdgAlignmentQuery() {
  return useQuery({
    queryKey: ANALYTICS_QUERY_KEYS.sdgAlignment,
    queryFn: async () => {
      const { data } = await apiClient.get<SdgAlignmentResponse>(
        "/analytics/sdg-alignment",
      );
      return data;
    },
    refetchInterval: 15000,
    retry: false,
  });
}
