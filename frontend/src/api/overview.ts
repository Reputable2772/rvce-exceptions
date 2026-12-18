import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "./client";
import type { DemoResetResponse, OverviewResponse } from "./types";

export const OVERVIEW_QUERY_KEY = ["overview"] as const;
export const BASELINE_CACHE_KEY = ["baseline-comparison"] as const;

export async function fetchOverview(): Promise<OverviewResponse> {
  const { data } = await apiClient.get<OverviewResponse>("/overview");
  return data;
}

export async function resetDemoState(): Promise<DemoResetResponse> {
  const { data } = await apiClient.post<DemoResetResponse>("/demo/reset");
  return data;
}

export function useOverviewQuery() {
  return useQuery({
    queryKey: OVERVIEW_QUERY_KEY,
    queryFn: fetchOverview,
    refetchInterval: 10000,
    retry: false,
  });
}

export function useDemoResetMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resetDemoState,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: OVERVIEW_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["audit-logs"] });
      void queryClient.invalidateQueries({ queryKey: ["mqtt", "events"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      queryClient.setQueryData(BASELINE_CACHE_KEY, null);
    },
  });
}
