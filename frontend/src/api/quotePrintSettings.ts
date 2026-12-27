import { apiFetch } from "./client";

export interface QuotePrintSettings {
  logo: string | null;
  page_size: "A4" | "Letter";
  orientation: "Portrait" | "Landscape";
  company_name: string;
  company_address: string;
  header: string;
  footer: string;
  bank_details: string;
  terms: string;
  show_company: boolean;
  show_quote_number: boolean;
  show_quote_date: boolean;
  show_customer: boolean;
  show_items: boolean;
  show_subtotal: boolean;
  show_discounts: boolean;
  show_taxes: boolean;
  show_grand_total: boolean;
  show_bank_details: boolean;
  show_terms: boolean;
}

const path = "/api/quote-settings/print";

function settingsBody(method: "PUT" | "POST", settings: QuotePrintSettings): RequestInit {
  return {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(settings),
  };
}

async function checkResponse(response: Response): Promise<Response> {
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as {
    detail?: string | { msg?: string }[];
  } | null;
  const detail = body?.detail;
  const message =
    typeof detail === "string"
      ? detail
      : Array.isArray(detail)
        ? detail
            .map(({ msg }) => msg)
            .filter(Boolean)
            .join(". ")
        : "";
  throw new Error(message || `Print settings request failed (HTTP ${response.status}).`);
}

export async function fetchQuotePrintSettings(signal: AbortSignal): Promise<QuotePrintSettings> {
  return (await checkResponse(await apiFetch(path, { signal }))).json();
}

export async function saveQuotePrintSettings(
  settings: QuotePrintSettings,
): Promise<QuotePrintSettings> {
  return (await checkResponse(await apiFetch(path, settingsBody("PUT", settings)))).json();
}

export async function fetchQuotePrintPreview(settings?: QuotePrintSettings): Promise<Blob> {
  return (
    await checkResponse(
      await apiFetch(path + "/preview", settings ? settingsBody("POST", settings) : undefined),
    )
  ).blob();
}
