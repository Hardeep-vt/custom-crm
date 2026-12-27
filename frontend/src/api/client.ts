export interface HealthResponse {
  status: string;
}

export interface LoginResponse {
  access_token: string;
  token_type: "bearer";
}

const configuredApiUrl = (import.meta.env.VITE_API_URL || "http://127.0.0.1:8000").replace(/\/+$/, "");
// Use Vite's same-origin proxy during local development to avoid browser CORS/network failures.
export const API_BASE_URL = import.meta.env.DEV ? "" : configuredApiUrl;
const TOKEN_KEY = "custom-crm-access-token";
export const UNAUTHORIZED_EVENT = "custom-crm:unauthorized";

export function getAccessToken(): string | null {
  return window.sessionStorage.getItem(TOKEN_KEY);
}

export function saveAccessToken(token: string): void {
  window.sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearAccessToken(): void {
  window.sessionStorage.removeItem(TOKEN_KEY);
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");

  const token = getAccessToken();
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers });
  if (response.status === 401 && path !== "/api/auth/login") {
    window.dispatchEvent(new Event(UNAUTHORIZED_EVENT));
  }
  return response;
}

export async function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  const response = await apiFetch("/api/health", { signal });

  if (!response.ok) {
    throw new Error(`Health check failed with HTTP ${response.status}`);
  }

  return (await response.json()) as HealthResponse;
}
