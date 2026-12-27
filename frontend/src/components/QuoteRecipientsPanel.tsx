import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { fetchContacts } from "../api/contacts";
import {
  addQuoteRecipient,
  fetchQuoteRecipients,
  quoteActivityKey,
  quoteRecipientsKey,
  removeQuoteRecipient,
  type QuoteRecipientInput,
} from "../api/quoteActivity";

const button =
  "min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const field =
  "mt-1 block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus-visible:outline-emerald-700";

export function QuoteRecipientsPanel({
  quoteId,
  companyId,
}: {
  quoteId: string;
  companyId: string;
}) {
  const queryClient = useQueryClient();
  const [mode, setMode] = useState<"email" | "contact">("email");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [search, setSearch] = useState("");
  const [contactId, setContactId] = useState("");
  const recipients = useQuery({
    queryKey: quoteRecipientsKey(quoteId),
    queryFn: ({ signal }) => fetchQuoteRecipients(quoteId, signal),
  });
  const contacts = useQuery({
    queryKey: ["quote-recipient-contacts", companyId, search.trim()],
    queryFn: ({ signal }) =>
      fetchContacts({ company_id: companyId, q: search.trim(), limit: 100 }, signal),
    enabled: mode === "contact",
  });
  const options = contacts.data?.items.filter((contact) => contact.email) ?? [];
  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: quoteRecipientsKey(quoteId) }),
      queryClient.invalidateQueries({ queryKey: quoteActivityKey(quoteId) }),
      queryClient.invalidateQueries({ queryKey: ["quote-email", quoteId] }),
    ]);
  }
  const add = useMutation({
    mutationFn: (input: QuoteRecipientInput) => addQuoteRecipient(quoteId, input),
    onSuccess: async () => {
      setName("");
      setEmail("");
      setContactId("");
      await refresh();
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => removeQuoteRecipient(quoteId, id),
    onSuccess: refresh,
  });
  const saving = add.isPending || remove.isPending;
  const canAdd =
    mode === "email" ? Boolean(email.trim()) : options.some(({ id }) => id === contactId);

  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 text-sm sm:p-5">
      <h2 className="text-base font-semibold text-slate-900">Quote recipients</h2>
      {recipients.isPending && (
        <p role="status" className="text-slate-600">
          Loading recipients…
        </p>
      )}
      {recipients.error && (
        <p role="alert" className="text-rose-700">
          {recipients.error.message}
        </p>
      )}
      {recipients.data &&
        (recipients.data.length ? (
          <ul className="divide-y divide-slate-100">
            {recipients.data.map((recipient) => (
              <li key={recipient.id} className="flex items-center justify-between gap-3 py-2">
                <div className="min-w-0 wrap-break-word">
                  {recipient.name && <p className="font-medium text-slate-800">{recipient.name}</p>}
                  <p className="text-slate-700">{recipient.email}</p>
                </div>
                <button
                  type="button"
                  className={button}
                  disabled={saving}
                  aria-label={`Remove ${recipient.email}`}
                  onClick={() => {
                    add.reset();
                    remove.mutate(recipient.id);
                  }}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-slate-600">No saved recipients.</p>
        ))}
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (!canAdd || saving) return;
          remove.reset();
          add.mutate(mode === "contact" ? { contact_id: contactId } : { name, email });
        }}
      >
        <fieldset className="space-y-2" disabled={saving}>
          <label className="block font-medium text-slate-700">
            Recipient source
            <select
              className={field}
              value={mode}
              onChange={(event) => {
                setMode(event.target.value === "contact" ? "contact" : "email");
                add.reset();
              }}
            >
              <option value="email">Email address</option>
              <option value="contact">Company contact</option>
            </select>
          </label>
          {mode === "email" ? (
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="block font-medium text-slate-700">
                Name (optional)
                <input
                  className={field}
                  maxLength={240}
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label className="block font-medium text-slate-700">
                Email address
                <input
                  className={field}
                  type="email"
                  required
                  maxLength={254}
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </label>
            </div>
          ) : (
            <>
              <label className="block font-medium text-slate-700">
                Search company contacts
                <input
                  className={field}
                  type="search"
                  value={search}
                  onChange={(event) => {
                    setSearch(event.target.value);
                    setContactId("");
                  }}
                />
              </label>
              <label className="block font-medium text-slate-700">
                Contact
                <select
                  className={field}
                  required
                  disabled={contacts.isPending}
                  value={contactId}
                  onChange={(event) => setContactId(event.target.value)}
                >
                  <option value="">
                    {contacts.isPending ? "Loading contacts…" : "Choose a contact"}
                  </option>
                  {options.map((contact) => (
                    <option key={contact.id} value={contact.id}>
                      {contact.first_name} {contact.last_name} ({contact.email})
                    </option>
                  ))}
                </select>
              </label>
              {contacts.error && (
                <p role="alert" className="text-rose-700">
                  {contacts.error.message}
                </p>
              )}
              {contacts.data && !options.length && (
                <p className="text-slate-600">No matching contacts with email addresses.</p>
              )}
            </>
          )}
        </fieldset>
        {(add.error || remove.error) && (
          <p role="alert" className="text-rose-700">
            {(add.error ?? remove.error)?.message}
          </p>
        )}
        <button className={button} disabled={!canAdd || saving}>
          {add.isPending ? "Adding recipient…" : "Add recipient"}
        </button>
      </form>
    </section>
  );
}
