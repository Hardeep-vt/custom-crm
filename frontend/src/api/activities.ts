import { apiFetch } from "./client";

export type ActivityKind = "meeting" | "call" | "email" | "note";
export type ActivityDirection = "outbound" | "inbound";

export type TimelineKind =
  | ActivityKind
  | "deal_created"
  | "deal_stage"
  | "task"
  | "contact_move"
  | "company_note"
  | "contact_note"
  | "feedback";

export interface Activity {
  id: string;
  activity_type: ActivityKind;
  title: string;
  details: string | null;
  outcome: string | null;
  next_steps: string | null;
  direction: ActivityDirection | null;
  duration_minutes: number | null;
  occurred_at: string;
  company_id: string | null;
  company: { id: string; name: string } | null;
  contact_id: string | null;
  contact: { id: string; first_name: string; last_name: string } | null;
  deal_id: string | null;
  deal: { id: string; name: string } | null;
  created_by_id: string;
  created_by: { id: string; name: string };
  created_at: string;
  updated_at: string;
}

export interface ActivityDraft {
  activity_type: ActivityKind;
  title: string;
  details: string | null;
  outcome: string | null;
  next_steps: string | null;
  direction: ActivityDirection | null;
  duration_minutes: number | null;
  occurred_at: string;
  company_id?: string | null;
  contact_id?: string | null;
  deal_id?: string | null;
}

export interface TimelineEvent {
  id: string;
  source_id: string;
  kind: TimelineKind;
  title: string;
  summary: string | null;
  details: string | null;
  outcome: string | null;
  next_steps: string | null;
  direction: string | null;
  duration_minutes: number | null;
  occurred_at: string;
  actor_id: string | null;
  actor_name: string | null;
  company_id: string | null;
  company_name: string | null;
  contact_id: string | null;
  contact_name: string | null;
  deal_id: string | null;
  deal_name: string | null;
  can_edit: boolean;
  is_sample?: boolean;
}

export interface TimelineSummary {
  total_events: number;
  meetings_count: number;
  calls_count: number;
  emails_count: number;
  deals_count: number;
  tasks_count: number;
  notes_count: number;
  last_interaction_at: string | null;
  last_interaction_title: string | null;
  last_interaction_kind: string | null;
  next_upcoming_at: string | null;
  next_upcoming_title: string | null;
  next_upcoming_kind: string | null;
}

export interface TimelineResponse {
  summary: TimelineSummary;
  events: TimelineEvent[];
}

export interface CustomerFeedback {
  id: string;
  company_id: string;
  author_id: string;
  author: { id: string; name: string };
  sentiment: "positive" | "neutral" | "negative";
  rating: number | null;
  summary: string;
  recorded_at: string;
  created_at: string;
  updated_at: string;
}

export interface CustomerFeedbackDraft {
  sentiment: "positive" | "neutral" | "negative";
  rating: number | null;
  summary: string;
  recorded_at: string;
}

export interface ResponsePattern {
  contact_id: string;
  total_interactions: number;
  emails_sent: number;
  emails_received: number;
  calls_count: number;
  meetings_count: number;
  last_interaction_at: string | null;
  last_email_at: string | null;
  days_since_last_email: number | null;
  avg_response_hours: number | null;
  preferred_channel: string | null;
  status_label: string;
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

export async function fetchCompanyTimeline(
  companyId: string,
  signal?: AbortSignal,
): Promise<TimelineResponse> {
  return readResponse(
    await apiFetch(`/api/companies/${companyId}/timeline`, { signal }),
    "Could not load company timeline",
  );
}

export async function fetchContactTimeline(
  contactId: string,
  signal?: AbortSignal,
): Promise<TimelineResponse> {
  return readResponse(
    await apiFetch(`/api/contacts/${contactId}/timeline`, { signal }),
    "Could not load contact timeline",
  );
}

export async function fetchDealTimeline(
  dealId: string,
  signal?: AbortSignal,
): Promise<TimelineResponse> {
  return readResponse(
    await apiFetch(`/api/deals/${dealId}/timeline`, { signal }),
    "Could not load deal timeline",
  );
}

export async function createActivity(draft: ActivityDraft): Promise<Activity> {
  return readResponse(
    await apiFetch("/api/activities", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    }),
    "Could not log activity",
  );
}

export async function updateActivity(
  activityId: string,
  draft: Partial<ActivityDraft>,
): Promise<Activity> {
  return readResponse(
    await apiFetch(`/api/activities/${activityId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    }),
    "Could not update activity",
  );
}

export async function deleteActivity(activityId: string): Promise<void> {
  const response = await apiFetch(`/api/activities/${activityId}`, { method: "DELETE" });
  if (!response.ok) await readResponse(response, "Could not delete activity");
}

export async function fetchCompanyFeedback(
  companyId: string,
  signal?: AbortSignal,
): Promise<CustomerFeedback[]> {
  return readResponse(
    await apiFetch(`/api/companies/${companyId}/feedback`, { signal }),
    "Could not load customer feedback",
  );
}

export async function createCompanyFeedback(
  companyId: string,
  draft: CustomerFeedbackDraft,
): Promise<CustomerFeedback> {
  return readResponse(
    await apiFetch(`/api/companies/${companyId}/feedback`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    }),
    "Could not save customer feedback",
  );
}

export async function deleteCompanyFeedback(
  companyId: string,
  feedbackId: string,
): Promise<void> {
  const response = await apiFetch(`/api/companies/${companyId}/feedback/${feedbackId}`, {
    method: "DELETE",
  });
  if (!response.ok) await readResponse(response, "Could not delete feedback");
}

export async function fetchContactResponsePatterns(
  contactId: string,
  signal?: AbortSignal,
): Promise<ResponsePattern> {
  return readResponse(
    await apiFetch(`/api/contacts/${contactId}/response-patterns`, { signal }),
    "Could not load response patterns",
  );
}
