import { apiFetch } from "./client";
import type { Company } from "./companies";
import type { Deal } from "./deals";

export interface LeadStageSummary {
  stage_name: string;
  is_won: boolean;
  is_lost: boolean;
  deals_count: number;
  total_amount: string | number;
}

export interface LeadRepSummary {
  user_id: string;
  name: string;
  email: string;
  role: string;
  team: string;
  companies_count: number;
  open_deals_count: number;
  open_pipeline_amount: string | number;
  won_deals_count: number;
  won_amount: string | number;
  open_tasks_count: number;
  overdue_tasks_count: number;
  activities_last_7d: number;
}

export interface LeadAttentionDeal {
  id: string;
  name: string;
  company_id: string;
  company_name: string;
  owner_name: string;
  stage_name: string;
  amount: string | number | null;
  expected_close_date: string | null;
}

export interface LeadAttentionTask {
  id: string;
  title: string;
  assignee_name: string;
  due_at: string;
  company_id: string | null;
  deal_id: string | null;
}

export interface LeadOverview {
  total_companies: number;
  total_contacts: number;
  open_deals_count: number;
  open_pipeline_amount: string | number;
  won_deals_count: number;
  won_amount: string | number;
  lost_deals_count: number;
  open_tasks_count: number;
  overdue_tasks_count: number;
  activities_last_7d: number;
  stages: LeadStageSummary[];
  reps: LeadRepSummary[];
  overdue_tasks: LeadAttentionTask[];
  recent_open_deals: LeadAttentionDeal[];
}

export interface CompanyReassignPayload {
  new_owner_id: string;
  move_open_deals: boolean;
  move_contacts: boolean;
  move_open_tasks: boolean;
}

export interface CompanyReassignResult {
  company: Company;
  moved_deals_count: number;
  moved_contacts_count: number;
  moved_tasks_count: number;
}

export interface DealReassignPayload {
  new_owner_id: string;
  move_open_tasks: boolean;
}

export interface DealReassignResult {
  deal: Deal;
  moved_tasks_count: number;
}

export interface DealComment {
  id: string;
  deal_id: string;
  author_id: string;
  author: { id: string; name: string; role: string };
  body: string;
  created_at: string;
  updated_at: string;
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

export async function fetchLeadOverview(signal?: AbortSignal): Promise<LeadOverview> {
  return readResponse(
    await apiFetch("/api/lead/overview", { signal }),
    "Could not load sales lead overview",
  );
}

export async function reassignCompany(
  companyId: string,
  payload: CompanyReassignPayload,
): Promise<CompanyReassignResult> {
  return readResponse(
    await apiFetch(`/api/companies/${companyId}/reassign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
    "Could not reassign company",
  );
}

export async function reassignDeal(
  dealId: string,
  payload: DealReassignPayload,
): Promise<DealReassignResult> {
  return readResponse(
    await apiFetch(`/api/deals/${dealId}/reassign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
    "Could not reassign deal",
  );
}

export async function fetchDealComments(
  dealId: string,
  signal?: AbortSignal,
): Promise<DealComment[]> {
  return readResponse(
    await apiFetch(`/api/deals/${dealId}/comments`, { signal }),
    "Could not load deal comments",
  );
}

export async function createDealComment(dealId: string, body: string): Promise<DealComment> {
  return readResponse(
    await apiFetch(`/api/deals/${dealId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    }),
    "Could not post deal comment",
  );
}

export async function updateDealComment(
  dealId: string,
  commentId: string,
  body: string,
): Promise<DealComment> {
  return readResponse(
    await apiFetch(`/api/deals/${dealId}/comments/${commentId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body }),
    }),
    "Could not update deal comment",
  );
}

export async function deleteDealComment(dealId: string, commentId: string): Promise<void> {
  const response = await apiFetch(`/api/deals/${dealId}/comments/${commentId}`, {
    method: "DELETE",
  });
  if (!response.ok) await readResponse(response, "Could not delete deal comment");
}
