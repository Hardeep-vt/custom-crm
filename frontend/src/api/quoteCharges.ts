import { quoteSettingsBody, quoteSettingsJson, quoteSettingsRequest } from "./quoteTemplates";
import type { QuoteKind } from "./quoteTemplates";

export const chargeKinds = {
  shipping: "Shipping fee",
  handling: "Handling fee",
  service: "Service fee",
  discount: "Discount",
} as const;
export type ChargeKind = keyof typeof chargeKinds;
export type ChargeMethod = "fixed" | "percentage";

export interface ChargeInput {
  name: string;
  kind: ChargeKind;
  method: ChargeMethod;
  value: string;
  currency: string;
  mandatory: boolean;
}

export type Charge = ChargeInput & { id: string; active: boolean };
export type QuotePriceItem = { description: string; quantity: string; unit_price: string };

export interface QuotePricingInput {
  currency: string;
  line_items: (QuotePriceItem & { catalogue_item_id?: string })[];
  charge_ids: string[];
  tax_rate: string;
}

export interface QuotePricing {
  currency: string;
  line_items: (QuotePriceItem & { amount: string })[];
  charges: (Charge & { base: string | null; amount: string })[];
  subtotal: string;
  discount_total: string;
  discounted_subtotal: string;
  fee_total: string;
  taxable_amount: string;
  tax_rate: string;
  tax_amount: string;
  total: string;
}

export const pricingRules =
  "Percentage discounts use the original subtotal. Percentage fees use the subtotal after discounts. Tax applies last to the discounted subtotal plus fees. Line amounts, each charge, and tax are rounded to two decimal places.";

export interface QuotePricingPreview {
  pricing: QuotePricing;
  revision: string;
}

const path = "/api/quote-charges";
export const listCharges = (signal: AbortSignal) => quoteSettingsJson<Charge[]>(path, { signal });
export const fetchChargeOptions = (currency: string, signal: AbortSignal) =>
  quoteSettingsJson<Charge[]>(`${path}/options?${new URLSearchParams({ currency })}`, { signal });
export const saveCharge = (payload: ChargeInput, id?: string) =>
  quoteSettingsJson<Charge>(
    id ? `${path}/${id}` : path,
    quoteSettingsBody(id ? "PUT" : "POST", payload),
  );
export const setChargeActive = (id: string, active: boolean) =>
  quoteSettingsJson<Charge>(`${path}/${id}/active`, quoteSettingsBody("PUT", { active }));
export async function previewPricing(
  payload: QuotePricingInput,
  kind: QuoteKind,
  signal?: AbortSignal,
): Promise<QuotePricingPreview> {
  const response = await quoteSettingsRequest(`/api/quote-drafts/pricing-preview?kind=${kind}`, {
    ...quoteSettingsBody("POST", payload),
    signal,
  });
  const revision = response.headers.get("X-Quote-Pricing-Revision");
  if (!revision) throw new Error("The pricing preview could not be verified. Try again.");
  return { pricing: await response.json(), revision };
}
