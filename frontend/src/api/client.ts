import axios, { type AxiosError } from "axios";
import type { ApiErrorEnvelope } from "./types";

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";

export class NormalizedApiError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = "NormalizedApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function isEndpointUnavailableError(error: unknown): boolean {
  if (!(error instanceof NormalizedApiError)) return false;
  return error.status === 404 || error.status === 501 || error.code === "NETWORK_ERROR";
}

export const apiClient = axios.create({
  baseURL: BASE_URL,
  timeout: 15000,
  headers: {
    "Content-Type": "application/json",
  },
});

const DEMO_TOKEN_STORAGE_KEY = "dm_demo_token";

export function getSessionDemoToken(): string {
  if (typeof window !== "undefined") {
    return window.sessionStorage.getItem(DEMO_TOKEN_STORAGE_KEY) ?? "";
  }
  return "";
}

export function setSessionDemoToken(token: string): void {
  if (typeof window === "undefined") return;
  if (token.trim()) {
    window.sessionStorage.setItem(DEMO_TOKEN_STORAGE_KEY, token.trim());
  } else {
    window.sessionStorage.removeItem(DEMO_TOKEN_STORAGE_KEY);
  }
}

apiClient.interceptors.request.use((config) => {
  const demoToken = getSessionDemoToken();
  if (demoToken && config.headers) {
    config.headers["X-Demo-Token"] = demoToken;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError<ApiErrorEnvelope>) => {
    const status = error.response?.status ?? 0;
    const envelope = error.response?.data?.error;

    if (envelope) {
      return Promise.reject(
        new NormalizedApiError(status, envelope.code, envelope.message, envelope.details),
      );
    }

    if (error.code === "ERR_NETWORK" || status === 0) {
      return Promise.reject(
        new NormalizedApiError(
          0,
          "NETWORK_ERROR",
          "Backend API is unreachable. Ensure the Fastify server is running on port 8000.",
        ),
      );
    }

    return Promise.reject(
      new NormalizedApiError(status, "INTERNAL_ERROR", error.message || "Unexpected API error"),
    );
  },
);
