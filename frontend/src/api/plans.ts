import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "./client";
import { blastRadiusQueryKey } from "./disruptions";
import type {
  CustomerDraftsResponse,
  GeneratePlansRequest,
  GeneratePlansResponse,
  PlanDecisionRequest,
  PlanDecisionResponse,
  PlanExecuteRequest,
  PlanExecuteResponse,
  PlanVerifyRequest,
  PlanVerifyResponse,
  SimulateDisruptionRequest,
  SimulateDisruptionResponse,
} from "./types";

export async function generatePlans(
  disruptionId: string,
  payload: GeneratePlansRequest = {},
): Promise<GeneratePlansResponse> {
  const { data } = await apiClient.post<GeneratePlansResponse>(
    `/disruptions/${encodeURIComponent(disruptionId)}/plans/generate`,
    payload,
  );
  return data;
}

export async function submitPlanDecision(
  planId: string,
  payload: PlanDecisionRequest,
): Promise<PlanDecisionResponse> {
  const { data } = await apiClient.post<PlanDecisionResponse>(
    `/plans/${encodeURIComponent(planId)}/decision`,
    payload,
  );
  return data;
}

export async function executePlan(
  planId: string,
  payload: PlanExecuteRequest,
): Promise<PlanExecuteResponse> {
  const { data } = await apiClient.post<PlanExecuteResponse>(
    `/plans/${encodeURIComponent(planId)}/execute`,
    payload,
  );
  return data;
}

export async function verifyPlan(
  planId: string,
  payload: PlanVerifyRequest,
): Promise<PlanVerifyResponse> {
  const { data } = await apiClient.post<PlanVerifyResponse>(
    `/plans/${encodeURIComponent(planId)}/verify`,
    payload,
  );
  return data;
}

export async function simulateDisruption(
  disruptionId: string,
  payload: SimulateDisruptionRequest,
  signal?: AbortSignal,
): Promise<SimulateDisruptionResponse> {
  const { data } = await apiClient.post<SimulateDisruptionResponse>(
    `/disruptions/${encodeURIComponent(disruptionId)}/simulate`,
    payload,
    { signal },
  );
  return data;
}

export function useGeneratePlansMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      disruptionId,
      payload,
    }: {
      disruptionId: string;
      payload?: GeneratePlansRequest;
    }) => generatePlans(disruptionId, payload),
    onSuccess: (data) => {
      if (data.baseline_comparison) {
        queryClient.setQueryData(["baseline-comparison"], data.baseline_comparison);
      }
    },
  });
}

export function usePlanDecisionMutation(disruptionId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, payload }: { planId: string; payload: PlanDecisionRequest }) =>
      submitPlanDecision(planId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      if (disruptionId) {
        void queryClient.invalidateQueries({ queryKey: blastRadiusQueryKey(disruptionId) });
      }
    },
  });
}

export function useExecutePlanMutation(disruptionId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, payload }: { planId: string; payload: PlanExecuteRequest }) =>
      executePlan(planId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      if (disruptionId) {
        void queryClient.invalidateQueries({ queryKey: blastRadiusQueryKey(disruptionId) });
      }
    },
  });
}

export function useVerifyPlanMutation(disruptionId: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ planId, payload }: { planId: string; payload: PlanVerifyRequest }) =>
      verifyPlan(planId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      if (disruptionId) {
        void queryClient.invalidateQueries({ queryKey: blastRadiusQueryKey(disruptionId) });
      }
    },
  });
}

export async function createCustomerDrafts(planId: string): Promise<CustomerDraftsResponse> {
  const { data } = await apiClient.post<CustomerDraftsResponse>(
    `/plans/${encodeURIComponent(planId)}/customer-drafts`,
  );
  return data;
}

export function useCreateCustomerDraftsMutation() {
  return useMutation({
    mutationFn: (planId: string) => createCustomerDrafts(planId),
  });
}
