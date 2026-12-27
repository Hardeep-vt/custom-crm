import { apiFetch } from "./client";

export interface CompanyOwner {
  id: string;
  name: string;
  email: string;
}

export interface Company {
  id: string;
  name: string;
  owner_id: string;
  owner: CompanyOwner;
  industry: string | null;
  city: string | null;
  employee_count: number | null;
  annual_revenue: number | string | null;
  timezone: string | null;
  website: string | null;
  linkedin_url: string | null;
  expected_team_size: number | null;
  customer_since: string | null;
  created_at: string;
  updated_at: string;
}

export interface CompanyDraft {
  name: string;
  owner_id?: string;
  industry: string | null;
  city: string | null;
  employee_count: number | null;
  annual_revenue: number | null;
  timezone: string | null;
  website: string | null;
  linkedin_url: string | null;
  expected_team_size: number | null;
  customer_since: string | null;
}

export interface CompanyPage {
  items: Company[];
  total: number;
  offset: number;
  limit: number;
}

export interface CompanyNote {
  id: string;
  company_id: string;
  author_id: string;
  author: { id: string; name: string };
  body: string;
  created_at: string;
  updated_at: string;
}

export interface CustomerFeedback {
  id: string;
  company_id: string;
  contact_id: string | null;
  contact: { id: string; first_name: string; last_name: string } | null;
  rating: number | null;
  text: string;
  source: string;
  received_at: string;
  logged_by: string;
  logger: { id: string; name: string };
  created_at: string;
}

export interface CustomerFeedbackDraft {
  contact_id: string | null;
  rating: number | null;
  text: string;
  source: string;
  received_at: string | null;
}

export interface CompanyFilters {
  q?: string;
  owner_id?: string;
  industry?: string;
  city?: string;
  offset?: number;
  limit?: number;
}

async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      | { detail?: string | Array<{ msg?: string }> }
      | null;
    const detail = body?.detail;
    const message = Array.isArray(detail)
      ? detail.map((item) => item.msg).filter(Boolean).join(". ")
      : detail;
    throw new Error(message || `${fallback} (HTTP ${response.status})`);
  }
  return (await response.json()) as T;
}

function jsonRequest(method: string, value?: unknown): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    ...(value === undefined ? {} : { body: JSON.stringify(value) }),
  };
}

export async function fetchCompanies(
  filters: CompanyFilters,
  signal?: AbortSignal,
): Promise<CompanyPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  const suffix = params.size ? `?${params.toString()}` : "";
  return readResponse(
    await apiFetch(`/api/companies${suffix}`, { signal }),
    "Could not load companies",
  );
}

export async function fetchCompany(companyId: string): Promise<Company> {
  return readResponse(await apiFetch(`/api/companies/${companyId}`), "Could not load company");
}

export async function saveCompany(
  draft: CompanyDraft,
  companyId?: string,
): Promise<Company> {
  const path = companyId ? `/api/companies/${companyId}` : "/api/companies";
  return readResponse(
    await apiFetch(path, jsonRequest(companyId ? "PATCH" : "POST", draft)),
    companyId ? "Could not update company" : "Could not create company",
  );
}

export async function archiveCompany(companyId: string): Promise<void> {
  const response = await apiFetch(`/api/companies/${companyId}`, { method: "DELETE" });
  if (!response.ok) {
    await readResponse(response, "Could not archive company");
  }
}

export async function fetchCompanyNotes(companyId: string): Promise<CompanyNote[]> {
  return readResponse(
    await apiFetch(`/api/companies/${companyId}/notes`),
    "Could not load company context",
  );
}

export async function createCompanyNote(companyId: string, body: string): Promise<CompanyNote> {
  return readResponse(
    await apiFetch(
      `/api/companies/${companyId}/notes`,
      jsonRequest("POST", { body }),
    ),
    "Could not save context note",
  );
}

export async function updateCompanyNote(
  companyId: string,
  noteId: string,
  body: string,
): Promise<CompanyNote> {
  return readResponse(
    await apiFetch(
      `/api/companies/${companyId}/notes/${noteId}`,
      jsonRequest("PATCH", { body }),
    ),
    "Could not update context note",
  );
}

export async function deleteCompanyNote(companyId: string, noteId: string): Promise<void> {
  const response = await apiFetch(`/api/companies/${companyId}/notes/${noteId}`, {
    method: "DELETE",
  });
  if (!response.ok) {
    await readResponse(response, "Could not delete context note");
  }
}

export async function fetchCustomerFeedback(companyId: string): Promise<CustomerFeedback[]> {
  return readResponse(
    await apiFetch(`/api/companies/${companyId}/feedback`),
    "Could not load customer feedback",
  );
}

export async function createCustomerFeedback(
  companyId: string,
  draft: CustomerFeedbackDraft,
): Promise<CustomerFeedback> {
  return readResponse(
    await apiFetch(`/api/companies/${companyId}/feedback`, jsonRequest("POST", draft)),
    "Could not save customer feedback",
  );
}
