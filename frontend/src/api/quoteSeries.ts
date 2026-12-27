import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export interface QuoteSeriesSettings {
  prefix: string;
  year_based: boolean;
  starting_number: number;
  increment: number;
  padding: number;
  number_format: string;
}

export interface QuoteSeriesConfiguration {
  settings: QuoteSeriesSettings;
  next_quote_number: string | null;
}

const path = "/api/quote-settings/document-series";

export const fetchQuoteSeries = (signal: AbortSignal) =>
  quoteSettingsJson<QuoteSeriesConfiguration>(path, { signal });
export const previewQuoteSeries = (settings: QuoteSeriesSettings) =>
  quoteSettingsJson<QuoteSeriesConfiguration>(
    path + "/preview",
    quoteSettingsBody("POST", settings),
  );
export const saveQuoteSeries = (settings: QuoteSeriesSettings) =>
  quoteSettingsJson<QuoteSeriesConfiguration>(path, quoteSettingsBody("PUT", settings));
