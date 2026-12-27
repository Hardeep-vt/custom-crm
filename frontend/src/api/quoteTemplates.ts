import { apiFetch } from "./client";
import type { ApprovalStatus } from "./quoteApprovals";
import type { BankAccountOption } from "./quoteBankAccounts";
import type { QuotePricing, QuotePricingInput } from "./quoteCharges";
import type { ExtraFieldSnapshot, ExtraFieldValue } from "./quoteExtraFields";
import type { NoteSnapshot } from "./quoteNotes";
import type { AgreementOption, TermsSnapshot } from "./quoteTerms";

export const quoteKinds = {
  product: "Products",
  service: "Services",
  mixed: "Products and services",
} as const;

export type QuoteKind = keyof typeof quoteKinds;

export const quoteStatuses = {
  draft: "Draft",
  issued: "Issued",
  sent: "Sent to customer",
  responded: "Response received",
} as const;

export type QuoteStatus = keyof typeof quoteStatuses;

export interface QuoteTemplateInput {
  name: string;
  description: string;
  kind: QuoteKind;
  header: string;
  footer: string;
  logo: string | null;
  item_layout: "detailed" | "simple";
  show_terms: boolean;
  terms: string;
}

export interface QuoteTemplateOption {
  id: string;
  name: string;
  is_default: boolean;
}

export interface QuoteTemplateSummary extends QuoteTemplateOption {
  kind: QuoteKind;
  active: boolean;
  description: string;
}

export type QuoteTemplate = QuoteTemplateInput & QuoteTemplateSummary;

export interface QuoteDraftInput extends QuotePricingInput {
  title: string;
  company_id: string;
  contact_id: string | null;
  kind: QuoteKind;
  template_id: string | null;
  deal_id: string | null;
  term_ids: string[] | null;
  note_ids: string[] | null;
  agreement_version_id: string | null;
  bank_account_id: string | null;
  extra_field_values: Record<string, ExtraFieldValue>;
  pricing_revision?: string;
  quote_date: string;
  expiry_date: string;
}

export interface QuoteDraft {
  id: string;
  title: string;
  company_id: string;
  company_name: string;
  owner_name: string;
  kind: QuoteKind;
  quote_date: string;
  expiry_date: string;
  created_at: string;
  issued_at: string | null;
  sent_at: string | null;
  responded_at: string | null;
  is_expired: boolean;
  can_issue: boolean;
  approval_required: boolean;
  approval_status: ApprovalStatus | null;
  can_mark_sent: boolean;
  template_name: string | null;
  status: QuoteStatus;
  number: string | null;
  deal_id: string | null;
  deal_name: string | null;
  contact_id: string | null;
  contact_name: string | null;
  currency: string;
  total: string;
  terms: TermsSnapshot[];
  notes: NoteSnapshot[];
  agreement: AgreementOption | null;
  pricing: QuotePricing | null;
  bank_account: BankAccountOption | null;
  extra_fields: ExtraFieldSnapshot[];
  source_number: string | null;
  imported_terms: string;
}

const templatePath = "/api/quote-templates";
const draftPath = "/api/quote-drafts";
export const quoteListKey = ["quotes"];

interface QuoteListItem {
  id: string;
  title: string;
  number: string | null;
  company_name: string;
  owner_name: string;
  status: QuoteStatus;
  quote_date: string;
  expiry_date: string;
  total: string;
  currency: string;
}

interface QuoteListResponse {
  items: QuoteListItem[];
  total: number;
  offset: number;
  limit: number;
}

interface QuoteListFilters {
  q: string;
  status: QuoteStatus | "";
  offset: number;
  limit: number;
}

export class QuoteRequestError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function request(path: string, init?: RequestInit) {
  const response = await apiFetch(path, init);
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as {
    detail?: string | { msg: string }[];
  } | null;
  const detail = body?.detail;
  const message =
    typeof detail === "string"
      ? detail
      : Array.isArray(detail)
        ? detail.map(({ msg }) => msg).join(". ")
        : "";
  throw new QuoteRequestError(
    message || `Quote request failed (HTTP ${response.status}).`,
    response.status,
  );
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  return (await request(path, init)).json();
}

function body(method: "POST" | "PUT", payload: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) };
}

export const listQuoteTemplates = (signal: AbortSignal) =>
  json<QuoteTemplateSummary[]>(templatePath, { signal });
export const fetchQuoteTemplate = (id: string, signal: AbortSignal) =>
  json<QuoteTemplate>(`${templatePath}/${id}`, { signal });
export const saveQuoteTemplate = (values: QuoteTemplateInput, id?: string) =>
  json<QuoteTemplate>(
    id ? `${templatePath}/${id}` : templatePath,
    body(id ? "PUT" : "POST", values),
  );
export const duplicateQuoteTemplate = (id: string) =>
  json<QuoteTemplate>(`${templatePath}/${id}/duplicate`, { method: "POST" });
export const setQuoteTemplateDefault = (id: string) =>
  json<QuoteTemplate>(`${templatePath}/${id}/default`, { method: "PUT" });
export const setQuoteTemplateActive = (id: string, active: boolean) =>
  json<QuoteTemplate>(`${templatePath}/${id}/active`, body("PUT", { active }));
export const previewQuoteTemplate = async (values: QuoteTemplateInput) =>
  (await request(`${templatePath}/preview`, body("POST", values))).blob();
export const listQuoteTemplateOptions = (kind: QuoteKind, signal: AbortSignal) =>
  json<QuoteTemplateOption[]>(`${templatePath}/options?kind=${kind}`, { signal });
export function listQuotes({ q, status, offset, limit }: QuoteListFilters, signal: AbortSignal) {
  const params = new URLSearchParams({ offset: String(offset), limit: String(limit) });
  if (q) params.set("q", q);
  if (status) params.set("status", status);
  return json<QuoteListResponse>(`${draftPath}?${params}`, { signal });
}

export const createQuoteDraft = (values: QuoteDraftInput) =>
  json<QuoteDraft>(draftPath, body("POST", values));
export const fetchQuoteDraft = (id: string, signal: AbortSignal) =>
  json<QuoteDraft>(`${draftPath}/${id}`, { signal });
export const fetchQuoteVersion = (id: string, revision: string, signal: AbortSignal) =>
  json<QuoteDraft>(`${draftPath}/${id}/versions/${encodeURIComponent(revision)}`, { signal });
export const issueQuoteDraft = (id: string) =>
  json<QuoteDraft>(`${draftPath}/${id}/issue`, { method: "POST" });
export const markQuoteSent = (id: string) =>
  json<QuoteDraft>(`${draftPath}/${id}/mark-sent`, { method: "POST" });
export const markQuoteResponded = (id: string) =>
  json<QuoteDraft>(`${draftPath}/${id}/mark-responded`, { method: "POST" });
export const fetchCustomerNotesPdf = async (id: string) =>
  (await request(`${draftPath}/${id}/customer-notes.pdf`)).blob();
export const fetchQuotationPdf = async (id: string) =>
  (await request(`${draftPath}/${id}/quotation.pdf`)).blob();

export { body as quoteSettingsBody, json as quoteSettingsJson, request as quoteSettingsRequest };
