import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export const termFields = {
  payment: "Payment terms",
  delivery: "Delivery conditions",
  cancellation: "Cancellation policies",
  warranty: "Warranty conditions",
  validity: "Validity conditions",
} as const;

export type TermField = keyof typeof termFields;
export type TermsInput = Record<TermField, string> & { name: string };
export type TermsSnapshot = TermsInput & { id: string };
export type TermsRecord = TermsSnapshot & { active: boolean; is_default: boolean };
export type TermsOption = { id: string; name: string; is_default: boolean };

export interface AgreementOption {
  id: string;
  name: string;
  version: number;
  effective_date: string;
  expiry_date: string | null;
}

export interface AgreementInput {
  name: string;
  effective_date: string;
  expiry_date: string | null;
  text: string;
}

export type AgreementRecord = AgreementInput &
  AgreementOption & {
    agreement_id: string;
    company_id: string;
    active: boolean;
  };

const path = "/api/quote-terms";
export const listTerms = (signal: AbortSignal) =>
  quoteSettingsJson<TermsRecord[]>(path, { signal });
export const saveTerms = (values: TermsInput, id?: string) =>
  quoteSettingsJson<TermsRecord>(
    id ? `${path}/sets/${id}` : path,
    quoteSettingsBody(id ? "PUT" : "POST", values),
  );
export const setTermsActive = (id: string, active: boolean) =>
  quoteSettingsJson<TermsRecord>(`${path}/sets/${id}/active`, quoteSettingsBody("PUT", { active }));
export const setDefaultTerms = (id: string) =>
  quoteSettingsJson<TermsRecord>(`${path}/sets/${id}/default`, { method: "PUT" });
export const listAgreements = (companyId: string, signal: AbortSignal) =>
  quoteSettingsJson<AgreementRecord[]>(
    `${path}/agreements?${new URLSearchParams({ company_id: companyId })}`,
    { signal },
  );
export const saveAgreement = (values: AgreementInput, companyId: string, rootId?: string) =>
  quoteSettingsJson<AgreementRecord>(
    rootId
      ? `${path}/agreements/${rootId}/versions`
      : `${path}/agreements?${new URLSearchParams({ company_id: companyId })}`,
    quoteSettingsBody("POST", values),
  );
export const setAgreementActive = (id: string, active: boolean) =>
  quoteSettingsJson<AgreementRecord>(
    `${path}/agreements/${id}/active`,
    quoteSettingsBody("PUT", { active }),
  );
export const fetchQuoteTermsOptions = (companyId: string, date: string, signal: AbortSignal) =>
  quoteSettingsJson<{ terms: TermsOption[]; agreements: AgreementOption[] }>(
    `${path}/options?${new URLSearchParams({ company_id: companyId, quote_date: date })}`,
    { signal },
  );
