import { quoteSettingsBody, quoteSettingsJson, quoteSettingsRequest } from "./quoteTemplates";

export interface QuoteRecipient {
  id: string;
  name: string;
  email: string;
  contact_id: string | null;
}

export type QuoteRecipientInput = { contact_id: string } | { name: string; email: string };

interface QuoteActivityItem {
  id: string;
  kind: string;
  occurred_at: string;
  actor_name: string | null;
  detail: string | null;
}

interface QuoteActivityPage {
  items: QuoteActivityItem[];
  has_more: boolean;
}

const path = (id: string) => `/api/quote-drafts/${id}`;
export const quoteActivityKey = (id: string) => ["quote-activity", id] as const;
export const quoteRecipientsKey = (id: string) => ["quote-recipients", id] as const;
export const quoteActivityPageSize = 25;

export const fetchQuoteActivity = (id: string, offset: number, signal: AbortSignal) =>
  quoteSettingsJson<QuoteActivityPage>(`${path(id)}/activity?offset=${offset}`, { signal });
export const addQuoteActivityNote = (id: string, note: string) =>
  quoteSettingsJson<QuoteActivityItem>(
    `${path(id)}/activity/notes`,
    quoteSettingsBody("POST", { note }),
  );
export const fetchQuoteRecipients = (id: string, signal: AbortSignal) =>
  quoteSettingsJson<QuoteRecipient[]>(`${path(id)}/recipients`, { signal });
export const addQuoteRecipient = (id: string, input: QuoteRecipientInput) =>
  quoteSettingsJson<QuoteRecipient>(`${path(id)}/recipients`, quoteSettingsBody("POST", input));
export async function removeQuoteRecipient(id: string, recipientId: string) {
  await quoteSettingsRequest(`${path(id)}/recipients/${recipientId}`, { method: "DELETE" });
}
