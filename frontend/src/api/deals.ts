import { apiFetch } from "./client";

export interface PipelineStage {
  id: string;
  name: string;
  sort_order: number;
  is_won: boolean;
  is_lost: boolean;
}

export interface Pipeline {
  id: string;
  name: string;
  stages: PipelineStage[];
}

export interface Deal {
  id: string;
  name: string;
  pipeline_id: string;
  pipeline: { id: string; name: string };
  stage_id: string;
  stage: PipelineStage;
  company_id: string;
  company: { id: string; name: string };
  owner_id: string;
  owner: { id: string; name: string };
  primary_contact_id: string | null;
  primary_contact: { id: string; first_name: string; last_name: string } | null;
  expected_close_date: string | null;
  priority: "low" | "medium" | "high";
  amount: number | string | null;
  created_at: string;
  updated_at: string;
}

export interface DealQuote {
  id: string;
  revision: number | null;
  number: string | null;
  title: string;
  status:
    | "draft"
    | "awaiting_approval"
    | "approval_rejected"
    | "issued"
    | "sent"
    | "responded"
    | "accepted"
    | "rejected"
    | "revoked";
  total: string;
  currency: string;
  created_at: string;
}

export interface DealDetail extends Deal {
  quotes: DealQuote[];
}

export interface DealDraft {
  name: string;
  pipeline_id: string;
  stage_id: string;
  company_id: string;
  owner_id?: string;
  primary_contact_id: string | null;
  expected_close_date: string | null;
  priority: Deal["priority"];
  amount: number | null;
}

export interface DealFilters {
  q?: string;
  pipeline_id?: string;
  stage_id?: string;
  owner_id?: string;
  company_id?: string;
  contact_id?: string;
  offset?: number;
  limit?: number;
}

export interface DealPage {
  items: Deal[];
  total: number;
  offset: number;
  limit: number;
}

export interface DealStageHistory {
  id: string;
  deal_id: string;
  previous_stage_id: string;
  previous_stage: PipelineStage;
  new_stage_id: string;
  new_stage: PipelineStage;
  changed_by_id: string;
  changed_by: { id: string; name: string };
  changed_at: string;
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

export async function fetchPipelines(signal?: AbortSignal): Promise<Pipeline[]> {
  return readResponse(await apiFetch("/api/pipelines", { signal }), "Could not load pipelines");
}

export async function fetchDeals(
  filters: DealFilters,
  signal?: AbortSignal,
): Promise<DealPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return readResponse(
    await apiFetch(`/api/deals?${params}`, { signal }),
    "Could not load deals",
  );
}

export const dealDetailKey = (dealId: string) => ["deal", dealId] as const;

export async function fetchDeal(dealId: string, signal?: AbortSignal): Promise<DealDetail> {
  return readResponse(
    await apiFetch(`/api/deals/${dealId}`, { signal }),
    "Could not load deal",
  );
}

export async function fetchDealStageHistory(
  dealId: string,
  signal?: AbortSignal,
): Promise<DealStageHistory[]> {
  return readResponse(
    await apiFetch(`/api/deals/${dealId}/stage-history`, { signal }),
    "Could not load deal stage history",
  );
}

export async function saveDeal(draft: DealDraft, dealId?: string): Promise<Deal> {
  return readResponse(
    await apiFetch(dealId ? `/api/deals/${dealId}` : "/api/deals", {
      method: dealId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    }),
    dealId ? "Could not update deal" : "Could not create deal",
  );
}

export async function moveDeal(dealId: string, stageId: string): Promise<Deal> {
  return readResponse(
    await apiFetch(`/api/deals/${dealId}/stage`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stage_id: stageId }),
    }),
    "Could not move deal",
  );
}

export async function archiveDeal(dealId: string): Promise<void> {
  const response = await apiFetch(`/api/deals/${dealId}`, { method: "DELETE" });
  if (!response.ok) await readResponse(response, "Could not archive deal");
}
