import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export const catalogueKinds = { product: "Product", service: "Service" } as const;
export type CatalogueKind = keyof typeof catalogueKinds;

export interface CatalogueItemInput {
  name: string;
  kind: CatalogueKind;
  sku: string | null;
  description: string;
  unit: string;
  currency: string;
  unit_price: string;
}

export interface CatalogueItem extends CatalogueItemInput {
  id: string;
  active: boolean;
}

interface CatalogueFilters {
  q?: string;
  kind?: CatalogueKind;
  currency?: string;
  active?: boolean;
  offset: number;
  limit: number;
}

const path = "/api/quote-catalogue";
export const catalogueQueryKey = ["quote-catalogue"];

export function listCatalogue(filters: CatalogueFilters, signal: AbortSignal) {
  const params = new URLSearchParams({
    offset: String(filters.offset),
    limit: String(filters.limit),
  });
  if (filters.q) params.set("q", filters.q);
  if (filters.kind) params.set("kind", filters.kind);
  if (filters.currency) params.set("currency", filters.currency);
  if (filters.active !== undefined) params.set("active", String(filters.active));
  return quoteSettingsJson<{ items: CatalogueItem[]; total: number }>(`${path}?${params}`, {
    signal,
  });
}

export function saveCatalogueItem(values: CatalogueItemInput, id?: string) {
  return quoteSettingsJson<CatalogueItem>(
    id ? `${path}/${id}` : path,
    quoteSettingsBody(id ? "PUT" : "POST", values),
  );
}

export function setCatalogueItemActive(id: string, active: boolean) {
  return quoteSettingsJson<CatalogueItem>(
    `${path}/${id}/active`,
    quoteSettingsBody("PUT", { active }),
  );
}
