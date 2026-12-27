import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export const extraFieldTypes = {
  text: "Text",
  number: "Number",
  date: "Date",
  dropdown: "Dropdown",
  checkbox: "Checkbox",
} as const;

export type ExtraFieldType = keyof typeof extraFieldTypes;
export type ExtraFieldValue = string | number | boolean | null;

export interface ExtraFieldInput {
  label: string;
  field_type: ExtraFieldType;
  help_text: string;
  required: boolean;
  sort_order: number;
  active: boolean;
  options: string[];
}

export interface ExtraFieldDefinition extends ExtraFieldInput {
  id: string;
}

export interface ExtraFieldSnapshot {
  id: string;
  label: string;
  field_type: ExtraFieldType;
  value: ExtraFieldValue;
}

export const extraFieldsQueryKey = ["quote-extra-fields"];
const path = "/api/quote-extra-fields";

export const listExtraFields = (signal: AbortSignal) =>
  quoteSettingsJson<ExtraFieldDefinition[]>(path, { signal });
export const listActiveExtraFields = (signal: AbortSignal) =>
  quoteSettingsJson<ExtraFieldDefinition[]>(path + "/options", { signal });
export const saveExtraField = (values: ExtraFieldInput, id?: string) =>
  quoteSettingsJson<ExtraFieldDefinition>(
    id ? `${path}/${id}` : path,
    quoteSettingsBody(id ? "PUT" : "POST", values),
  );
