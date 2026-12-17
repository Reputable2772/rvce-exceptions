import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "./client";
import type { MqttEventsResponse, MqttSimulateRequest, MqttSimulateResponse } from "./types";

export const MQTT_EVENTS_QUERY_KEY = ["mqtt", "events"] as const;

export async function fetchMqttEvents(): Promise<MqttEventsResponse> {
  const { data } = await apiClient.get<MqttEventsResponse>("/mqtt/events");
  return data;
}

export async function simulateMqttEvent(
  payload: MqttSimulateRequest,
): Promise<MqttSimulateResponse> {
  const { data } = await apiClient.post<MqttSimulateResponse>("/mqtt/simulate", payload);
  return data;
}

export function useMqttEventsQuery() {
  return useQuery({
    queryKey: MQTT_EVENTS_QUERY_KEY,
    queryFn: fetchMqttEvents,
    refetchInterval: 5000,
    retry: false,
  });
}

export function useSimulateMqttMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: simulateMqttEvent,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: MQTT_EVENTS_QUERY_KEY });
      void queryClient.invalidateQueries({ queryKey: ["overview"] });
    },
  });
}
