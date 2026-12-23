import { apiFetch } from "./client";

export interface Contact {
  id: string;
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  position: string | null;
  role: "Decision maker" | "Influencer" | "User" | "Other" | null;
  owner_id: string;
  company_id: string | null;
  company: { id: string; name: string } | null;
  followup_snoozed_until?: string | null;
  warnings: string[];
  created_at: string;
  updated_at: string;
}

export interface ContactDraft {
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  position: string | null;
  role: Contact["role"];
  company_id: string | null;
}

export interface ContactPage {
  items: Contact[];
  total: number;
  offset: number;
  limit: number;
}

export interface ContactCompanyHistory {
  id: string;
  contact_id: string;
  company_id: string;
  company: { id: string; name: string };
  started_at: string;
  ended_at: string | null;
}

export interface ContactNote {
  id: string;
  contact_id: string;
  author_id: string;
  author: { id: string; name: string };
  body: string;
  created_at: string;
  updated_at: string;
}

export interface ContactFilters {
  q?: string;
  owner_id?: string;
  company_id?: string;
  offset?: number;
  limit?: number;
}

async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { detail?: string | Array<{ msg?: string }> } | null;
    const detail = body?.detail;
    const message = Array.isArray(detail) ? detail.map((item) => item.msg).filter(Boolean).join(". ") : detail;
    throw new Error(message || `${fallback} (HTTP ${response.status})`);
  }
  return (await response.json()) as T;
}

export async function fetchContacts(filters: ContactFilters, signal?: AbortSignal): Promise<ContactPage> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) {
    if (value !== undefined && value !== "") params.set(key, String(value));
  }
  return readResponse(await apiFetch(`/api/contacts?${params}`, { signal }), "Could not load contacts");
}

export async function fetchContact(contactId: string): Promise<Contact> {
  return readResponse(await apiFetch(`/api/contacts/${contactId}`), "Could not load contact");
}

export async function fetchContactHistory(contactId: string): Promise<ContactCompanyHistory[]> {
  return readResponse(await apiFetch(`/api/contacts/${contactId}/history`), "Could not load employment history");
}

export async function fetchContactNotes(contactId: string): Promise<ContactNote[]> {
  return readResponse(await apiFetch(`/api/contacts/${contactId}/notes`), "Could not load contact notes");
}

export async function createContactNote(contactId: string, body: string): Promise<ContactNote> {
  return readResponse(await apiFetch(`/api/contacts/${contactId}/notes`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  }), "Could not add contact note");
}

export async function updateContactNote(contactId: string, noteId: string, body: string): Promise<ContactNote> {
  return readResponse(await apiFetch(`/api/contacts/${contactId}/notes/${noteId}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ body }),
  }), "Could not update contact note");
}

export async function deleteContactNote(contactId: string, noteId: string): Promise<void> {
  const response = await apiFetch(`/api/contacts/${contactId}/notes/${noteId}`, { method: "DELETE" });
  if (!response.ok) await readResponse(response, "Could not delete contact note");
}

export async function moveContact(contactId: string, newCompanyId: string | null): Promise<Contact> {
  return readResponse(await apiFetch(`/api/contacts/${contactId}/move`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ new_company_id: newCompanyId }),
  }), "Could not move contact");
}

export async function fetchFormerCompanyContacts(companyId: string): Promise<Contact[]> {
  return readResponse(await apiFetch(`/api/companies/${companyId}/former-contacts`), "Could not load former contacts");
}

export async function saveContact(draft: ContactDraft, contactId?: string): Promise<Contact> {
  return readResponse(
    await apiFetch(contactId ? `/api/contacts/${contactId}` : "/api/contacts", {
      method: contactId ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    }),
    contactId ? "Could not update contact" : "Could not create contact",
  );
}
