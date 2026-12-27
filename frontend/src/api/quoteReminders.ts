import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export interface ReminderTemplate {
  subject: string;
  body: string;
}

export interface QuoteReminderSettings {
  enabled: boolean;
  expiry_enabled: boolean;
  response_enabled: boolean;
  expiry_days: number[];
  response_days: number[];
  email_enabled: boolean;
  expiry_template: ReminderTemplate;
  response_template: ReminderTemplate;
}

export interface ReminderConfiguration {
  settings: QuoteReminderSettings;
  email_provider_configured: boolean;
}

export interface ReminderHistoryEntry {
  id: string;
  quote_id: string;
  quote_number: string;
  kind: "expiry" | "response";
  scheduled_for: string;
  created_at: string;
  subject: string;
  email_status:
    | "disabled"
    | "not_configured"
    | "queued"
    | "sending"
    | "sent"
    | "failed"
    | "uncertain"
    | "cancelled";
}

const path = "/api/quote-reminders";
export const fetchQuoteReminders = (signal: AbortSignal) =>
  quoteSettingsJson<ReminderConfiguration>(path, { signal });
export const saveQuoteReminders = (settings: QuoteReminderSettings) =>
  quoteSettingsJson<ReminderConfiguration>(path, quoteSettingsBody("PUT", settings));
export const fetchQuoteReminderHistory = (offset: number, limit: number, signal: AbortSignal) =>
  quoteSettingsJson<ReminderHistoryEntry[]>(`${path}/history?offset=${offset}&limit=${limit}`, {
    signal,
  });
export const runQuoteReminders = () =>
  quoteSettingsJson<{ quote_reminder_created: number; quote_reminder_email_sent: number }>(
    `${path}/run`,
    { method: "POST" },
  );
