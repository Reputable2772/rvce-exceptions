import { useQuery } from "@tanstack/react-query";
import { apiClient } from "./client";
import type { HealthResponse } from "./types";

export const HEALTH_QUERY_KEY = ["health"] as const;

export async function fetchHealth(): Promise<HealthResponse> {
  const { data } = await apiClient.get<HealthResponse>("/health");
  return data;
}

export function useHealthQuery() {
  return useQuery({
    queryKey: HEALTH_QUERY_KEY,
    queryFn: fetchHealth,
    refetchInterval: 15000,
    retry: 1,
  });
}
