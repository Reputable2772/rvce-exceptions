import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "./client";
import type {
  BlastRadiusResponse,
  DisruptionConfirmRequest,
  DisruptionIngestRequest,
  DisruptionIngestResponse,
} from "./types";

export const blastRadiusQueryKey = (disruptionId: string | null) =>
  ["disruption", disruptionId, "blast-radius"] as const;

export async function ingestDisruption(
  payload: DisruptionIngestRequest | FormData,
): Promise<DisruptionIngestResponse> {
  if (payload instanceof FormData) {
    const { data } = await apiClient.post<DisruptionIngestResponse>("/disruptions/ingest", payload, {
      headers: { "Content-Type": "multipart/form-data" },
    });
    return data;
  }
  const { data } = await apiClient.post<DisruptionIngestResponse>("/disruptions/ingest", payload);
  return data;
}

export async function confirmDisruption(
  disruptionId: string,
  payload: DisruptionConfirmRequest,
): Promise<DisruptionIngestResponse> {
  const { data } = await apiClient.post<DisruptionIngestResponse>(
    `/disruptions/${encodeURIComponent(disruptionId)}/confirm`,
    payload,
  );
  return data;
}

export async function fetchBlastRadius(disruptionId: string): Promise<BlastRadiusResponse> {
  const { data } = await apiClient.get<BlastRadiusResponse>(
    `/disruptions/${encodeURIComponent(disruptionId)}/blast-radius`,
  );
  return data;
}

export function useBlastRadiusQuery(disruptionId: string | null, enabled = true) {
  return useQuery({
    queryKey: blastRadiusQueryKey(disruptionId),
    queryFn: () => fetchBlastRadius(disruptionId!),
    enabled: Boolean(disruptionId) && enabled,
    retry: false,
  });
}

export function useIngestDisruptionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ingestDisruption,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}

export function useConfirmDisruptionMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      disruptionId,
      payload,
    }: {
      disruptionId: string;
      payload: DisruptionConfirmRequest;
    }) => confirmDisruption(disruptionId, payload),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({
        queryKey: blastRadiusQueryKey(variables.disruptionId),
      });
    },
  });
}
