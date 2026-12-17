import { useQuery } from "@tanstack/react-query";
import { apiClient } from "./client";
import type { AuditLogsResponse } from "./types";

export const AUDIT_LOGS_QUERY_KEY = ["audit-logs"] as const;

export async function fetchAuditLogs(): Promise<AuditLogsResponse> {
  const { data } = await apiClient.get<AuditLogsResponse>("/audit-logs");
  return data;
}

export function useAuditLogsQuery() {
  return useQuery({
    queryKey: AUDIT_LOGS_QUERY_KEY,
    queryFn: fetchAuditLogs,
    refetchInterval: 15000,
    retry: false,
  });
}
