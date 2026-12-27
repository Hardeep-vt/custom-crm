import type { QuoteRecipient } from "./quoteActivity";
import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export interface QuoteEmailReceipt {
  request_id: string;
  recipient: string;
  status: "sending" | "sent" | "failed" | "uncertain";
  attempted_at: string;
}

export interface QuoteEmailOptions {
  configured: boolean;
  can_send: boolean;
  recipient: string;
  subject: string;
  message: string;
  latest: QuoteEmailReceipt | null;
  recipients: QuoteRecipient[];
}

export interface QuoteEmailInput {
  request_id: string;
  recipient: string;
  subject: string;
  message: string;
}

const path = (quoteId: string) => `/api/quote-drafts/${quoteId}/email`;

export const fetchQuoteEmailOptions = (quoteId: string, signal: AbortSignal) =>
  quoteSettingsJson<QuoteEmailOptions>(path(quoteId), { signal });
export const sendQuoteEmail = (quoteId: string, input: QuoteEmailInput) =>
  quoteSettingsJson<QuoteEmailReceipt>(path(quoteId), quoteSettingsBody("POST", input));
