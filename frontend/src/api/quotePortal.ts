import { API_BASE_URL } from "./client";
import type { QuotePricing } from "./quoteCharges";
import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export type PortalDecision = "accepted" | "rejected";
export type PortalEventKind = PortalDecision | "viewed" | "downloaded" | "commented";

export interface PortalLink {
  id: string;
  expires_on: string;
  created_at: string;
  revoked: boolean;
  viewed: boolean;
}

export interface PortalManagement {
  decision: PortalDecision | null;
  links: PortalLink[];
  events: {
    id: string;
    portal_link_id: string;
    kind: PortalEventKind;
    detail: string;
    created_at: string;
  }[];
}

interface PortalQuoteIndex {
  quotes: { id: string; number: string; title: string; expiry_date: string }[];
  has_more: boolean;
}

interface PublicQuoteText {
  title: string;
  content: string;
}

export interface CustomerQuote {
  number: string;
  title: string;
  customer_name: string;
  quote_date: string;
  expiry_date: string;
  pricing: {
    currency: string;
    line_items: QuotePricing["line_items"];
    charges: { name: string; amount: string }[];
    subtotal: string;
    tax_rate: string;
    tax_amount: string;
    total: string;
  } | null;
  terms: PublicQuoteText[];
  notes: PublicQuoteText[];
  decision: PortalDecision | null;
}

const staffPath = "/api/quote-portal/quotes";
const linkPath = (quoteId: string) => `${staffPath}/${quoteId}/links`;

export const listPortalQuotes = (offset: number, signal: AbortSignal) =>
  quoteSettingsJson<PortalQuoteIndex>(`${staffPath}?offset=${offset}`, { signal });
export const managePortalLinks = (quoteId: string, signal: AbortSignal) =>
  quoteSettingsJson<PortalManagement>(linkPath(quoteId), { signal });
export const createPortalLink = (quoteId: string, expiresOn: string) =>
  quoteSettingsJson<PortalLink & { token: string }>(
    linkPath(quoteId),
    quoteSettingsBody("POST", { expires_on: expiresOn }),
  );
export const revokePortalLink = (quoteId: string, linkId: string) =>
  quoteSettingsJson<PortalLink>(`${linkPath(quoteId)}/${linkId}/revoke`, { method: "POST" });

async function portalFetch(path: string, token: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(`${API_BASE_URL}/api/customer-quotation${path}`, {
    ...init,
    headers,
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (response.ok) return response;
  const body = (await response.json().catch(() => null)) as { detail?: unknown } | null;
  throw new Error(
    typeof body?.detail === "string" ? body.detail : "The request could not be completed.",
  );
}

export const viewCustomerQuote = async (
  token: string,
  signal: AbortSignal,
): Promise<CustomerQuote> => (await portalFetch("/view", token, { method: "POST", signal })).json();
export const downloadCustomerQuote = async (token: string) =>
  (await portalFetch("/quotation.pdf", token)).blob();
export const recordCustomerDecision = async (
  token: string,
  decision: PortalDecision,
): Promise<{ decision: PortalDecision }> =>
  (await portalFetch("/decision", token, quoteSettingsBody("POST", { decision }))).json();
export const submitCustomerComment = async (token: string, comment: string) => {
  await portalFetch("/comments", token, quoteSettingsBody("POST", { comment }));
};
