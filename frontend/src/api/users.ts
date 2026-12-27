import { apiFetch } from "./client";

export interface WorkspaceUser {
  id: string;
  name: string;
  email: string;
  role: "rep" | "lead";
  team: "sales" | "presentation";
  is_active: boolean;
}

export interface UserDraft {
  name: string;
  email: string;
  password: string;
  role: "rep" | "lead";
  team: "sales" | "presentation";
}

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: string } | null;
    throw new Error(body?.detail || `Request failed (HTTP ${response.status})`);
  }
  return (await response.json()) as T;
}

export async function fetchUsers(signal?: AbortSignal): Promise<WorkspaceUser[]> {
  return readResponse(await apiFetch("/api/users", { signal }));
}

export async function createUser(draft: UserDraft): Promise<WorkspaceUser> {
  return readResponse(
    await apiFetch("/api/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    }),
  );
}
