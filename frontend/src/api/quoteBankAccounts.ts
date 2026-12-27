import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export interface BankAccountInput {
  holder: string;
  bank: string;
  account_number: string | null;
  ifsc: string;
  swift: string;
  branch: string;
  currency: string;
}

export interface BankAccountOption {
  id: string;
  bank: string;
  account_last_four: string;
  currency: string;
  is_default: boolean;
}

export type BankAccount = Omit<BankAccountInput, "account_number"> &
  BankAccountOption & { active: boolean };

const path = "/api/quote-bank-accounts";
export const listBankAccounts = (signal: AbortSignal) =>
  quoteSettingsJson<BankAccount[]>(path, { signal });
export const listBankOptions = (currency: string, signal: AbortSignal) =>
  quoteSettingsJson<BankAccountOption[]>(`${path}/options?${new URLSearchParams({ currency })}`, {
    signal,
  });
export const saveBankAccount = (values: BankAccountInput, id?: string) =>
  quoteSettingsJson<BankAccount>(
    id ? `${path}/${id}` : path,
    quoteSettingsBody(id ? "PUT" : "POST", values),
  );
export const setBankAccountActive = (id: string, active: boolean) =>
  quoteSettingsJson<BankAccount>(`${path}/${id}/active`, quoteSettingsBody("PUT", { active }));
export const setDefaultBankAccount = (id: string) =>
  quoteSettingsJson<BankAccount>(`${path}/${id}/default`, { method: "PUT" });
