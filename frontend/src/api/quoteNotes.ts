import { quoteSettingsBody, quoteSettingsJson } from "./quoteTemplates";

export type NoteVisibility = "internal" | "customer";
export type NoteStatus = "active" | "inactive";
export const noteAudiences: Record<NoteVisibility, string> = {
  internal: "Internal",
  customer: "Customer-facing",
};

export interface NoteInput {
  title: string;
  content: string;
  visibility: NoteVisibility;
}
export type NoteSnapshot = NoteInput & { id: string };
export type SavedNote = NoteSnapshot & { active: boolean; is_default: boolean };
export type NoteOption = Omit<NoteSnapshot, "content"> & { is_default: boolean };

const path = "/api/quote-notes";
export const listSavedNotes = (
  search: string,
  visibility: NoteVisibility | "",
  status: NoteStatus | "",
  signal: AbortSignal,
) => {
  const query = new URLSearchParams({ q: search.trim() });
  if (visibility) query.set("visibility", visibility);
  if (status) query.set("status", status);
  return quoteSettingsJson<SavedNote[]>(`${path}?${query}`, { signal });
};
export const saveNote = (values: NoteInput, id?: string) =>
  quoteSettingsJson<SavedNote>(
    id ? `${path}/${id}` : path,
    quoteSettingsBody(id ? "PUT" : "POST", values),
  );
export const setNoteActive = (id: string, active: boolean) =>
  quoteSettingsJson<SavedNote>(`${path}/${id}/active`, quoteSettingsBody("PUT", { active }));
export const setDefaultNote = (id: string) =>
  quoteSettingsJson<SavedNote>(`${path}/${id}/default`, { method: "PUT" });
export const listQuoteNoteOptions = (signal: AbortSignal) =>
  quoteSettingsJson<NoteOption[]>(`${path}/options`, { signal });
