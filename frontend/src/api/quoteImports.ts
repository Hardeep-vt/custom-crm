import { apiFetch } from "./client";
import type { ExtraFieldValue } from "./quoteExtraFields";
import { quoteSettingsBody } from "./quoteTemplates";

export const quoteImportLimit = 5 * 1024 * 1024;

export interface ImportItem {
  description: string;
  quantity: string;
  unit_price: string;
}

export interface ImportRow {
  row: number;
  source_number: string;
  company_name: string;
  company_id: string | null;
  title: string;
  kind: string;
  quote_date: string;
  expiry_date: string;
  currency: string;
  subtotal: string;
  discount: string;
  fees: string;
  tax: string;
  total: string;
  terms: string;
  items: ImportItem[];
  extra_field_values: Record<string, ExtraFieldValue>;
}

export interface ImportIssue {
  row: number;
  message: string;
  duplicate: boolean;
}

export interface ImportSummary {
  id: string;
  filename: string;
  status: "review" | "failed" | "imported";
  created_at: string;
  updated_at: string;
  row_count: number;
  imported_count: number;
  error: string | null;
}

export interface ImportBatch extends ImportSummary {
  rows: ImportRow[];
  warnings: string[];
  issues: ImportIssue[];
  quotes: { id: string; title: string; number: string; source_number: string }[];
  text_excerpt: string | null;
}

interface ImportHistory {
  batches: ImportSummary[];
  has_more: boolean;
}

export class QuoteImportError extends Error {
  readonly issues: ImportIssue[];

  constructor(message: string, issues: ImportIssue[]) {
    super(message);
    this.issues = issues;
  }
}

const path = "/api/quote-imports";

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await apiFetch(url, init);
  if (response.ok) return response.json();
  const body = (await response.json().catch(() => null)) as {
    detail?: string | (ImportIssue | { msg: string })[];
  } | null;
  const detail = body?.detail;
  const issues = Array.isArray(detail) ? detail.filter((entry) => "row" in entry) : [];
  const message =
    typeof detail === "string"
      ? detail
      : Array.isArray(detail)
        ? detail.flatMap((entry) => ("msg" in entry ? [entry.msg] : [])).join(". ")
        : "";
  throw new QuoteImportError(
    message ||
      (issues.length ? "Correct or deselect the rows with errors." : "The import request failed."),
    issues,
  );
}

export const fetchImportHistory = (offset: number, signal: AbortSignal) =>
  request<ImportHistory>(`${path}?offset=${offset}`, { signal });
export const fetchQuoteImport = (id: string) => request<ImportBatch>(`${path}/${id}`);
export const uploadQuoteFile = (file: File) =>
  request<ImportBatch>(path, {
    method: "POST",
    headers: {
      "X-Filename": encodeURIComponent(file.name),
      "Content-Type": "application/octet-stream",
    },
    body: file,
  });
export const reviewQuoteImport = (id: string, rows: ImportRow[]) =>
  request<ImportIssue[]>(`${path}/${id}/review`, quoteSettingsBody("POST", { rows }));
export const confirmQuoteImport = (id: string, rows: ImportRow[], confirmed: boolean) =>
  request<ImportBatch>(`${path}/${id}/confirm`, quoteSettingsBody("POST", { rows, confirmed }));
