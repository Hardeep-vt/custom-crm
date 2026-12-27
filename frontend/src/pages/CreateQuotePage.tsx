import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { fetchCompanies } from "../api/companies";
import { fetchContacts } from "../api/contacts";
import { dealDetailKey, fetchDeal, fetchDeals, type Deal } from "../api/deals";
import { listBankOptions } from "../api/quoteBankAccounts";
import { fetchChargeOptions } from "../api/quoteCharges";
import { extraFieldsQueryKey, listActiveExtraFields } from "../api/quoteExtraFields";
import { listQuoteNoteOptions, noteAudiences } from "../api/quoteNotes";
import {
  createQuoteDraft,
  listQuoteTemplateOptions,
  quoteKinds,
  quoteListKey,
  QuoteRequestError,
  type QuoteDraftInput,
  type QuoteKind,
} from "../api/quoteTemplates";
import { fetchQuoteTermsOptions } from "../api/quoteTerms";
import { QuoteExtraField } from "../components/QuoteExtraField";
import { QuotePricingEditor, QuotePricingSummary } from "../components/QuotePricing";
import { useQuotePricingPreview } from "../hooks/useQuotePricingPreview";

const field =
  "block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15";
const panel = "min-w-0 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const label = "block min-w-0 space-y-1 text-sm font-medium text-slate-800";
const primary =
  "inline-flex min-h-10 items-center justify-center rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";

function initialValues(deal?: Deal): QuoteDraftInput {
  const today = new Date();
  const expiry = new Date(today);
  expiry.setDate(expiry.getDate() + 30);
  const localDate = (date: Date) =>
    new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return {
    title: "",
    company_id: deal?.company_id ?? "",
    contact_id: deal?.primary_contact_id ?? null,
    deal_id: deal?.id ?? null,
    kind: "mixed",
    template_id: null,
    term_ids: null,
    note_ids: null,
    currency: "USD",
    tax_rate: "0",
    line_items: [],
    charge_ids: [],
    agreement_version_id: null,
    bank_account_id: null,
    extra_field_values: {},
    quote_date: localDate(today),
    expiry_date: localDate(expiry),
  };
}

function toggleId(ids: string[], id: string, selected: boolean) {
  return selected ? [...ids, id] : ids.filter((value) => value !== id);
}

function QuoteOptionsError({ error, retry }: { error: Error | null; retry: () => void }) {
  if (!error) return null;
  return (
    <div className="space-y-1 text-sm">
      <p role="alert" className="text-rose-700">
        {error.message}
      </p>
      <button
        type="button"
        className="font-semibold text-emerald-800 hover:underline"
        onClick={retry}
      >
        Try again
      </button>
    </div>
  );
}

function QuoteSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={panel + " space-y-4"}>
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

export function CreateQuotePage() {
  const [params] = useSearchParams();
  const dealId = params.get("deal") ?? "";
  const deal = useQuery({
    queryKey: dealDetailKey(dealId),
    queryFn: ({ signal }) => fetchDeal(dealId, signal),
    enabled: Boolean(dealId),
  });
  if (!dealId) return <CreateQuoteForm />;
  if (deal.isPending)
    return (
      <p role="status" className={panel}>
        Loading deal…
      </p>
    );
  if (deal.isError || !deal.data) {
    return (
      <div className={panel + " space-y-2 text-sm"}>
        <p role="alert" className="text-rose-700">
          {deal.error?.message ?? "Deal is unavailable."}
        </p>
        <Link to="/quotes/new" className="font-semibold text-emerald-800 hover:underline">
          Create a quote without a deal
        </Link>
      </div>
    );
  }
  return <CreateQuoteForm key={deal.data.id} deal={deal.data} />;
}

function CreateQuoteForm({ deal }: { deal?: Deal }) {
  const [values, setValues] = useState(() => initialValues(deal));
  const [companySearch, setCompanySearch] = useState("");
  const [selectedCompanyName, setSelectedCompanyName] = useState(deal?.company.name ?? "");
  const [contactSearch, setContactSearch] = useState("");
  const [selectedContactName, setSelectedContactName] = useState(
    deal?.primary_contact
      ? `${deal.primary_contact.first_name} ${deal.primary_contact.last_name}`
      : "",
  );
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const companyId = values.company_id;
  const validCurrency = /^[A-Z]{3}$/.test(values.currency);

  const companies = useQuery({
    queryKey: ["quote-draft-companies", companySearch.trim()],
    queryFn: ({ signal }) => fetchCompanies({ q: companySearch.trim(), limit: 50 }, signal),
  });
  const contacts = useQuery({
    queryKey: ["quote-draft-contacts", companyId, contactSearch.trim()],
    enabled: Boolean(companyId),
    queryFn: ({ signal }) =>
      fetchContacts({ company_id: companyId, q: contactSearch.trim(), limit: 100 }, signal),
  });
  const deals = useQuery({
    queryKey: ["quote-draft-deals", companyId],
    enabled: Boolean(companyId),
    queryFn: ({ signal }) => fetchDeals({ company_id: companyId, limit: 100 }, signal),
  });
  const templates = useQuery({
    queryKey: ["quote-templates", "options", values.kind],
    queryFn: ({ signal }) => listQuoteTemplateOptions(values.kind, signal),
  });
  const terms = useQuery({
    queryKey: ["quote-terms", "options", companyId, values.quote_date],
    enabled: Boolean(companyId && values.quote_date),
    queryFn: ({ signal }) => fetchQuoteTermsOptions(companyId, values.quote_date, signal),
  });
  const notes = useQuery({
    queryKey: ["quote-notes", "options"],
    queryFn: ({ signal }) => listQuoteNoteOptions(signal),
  });
  const charges = useQuery({
    queryKey: ["quote-charges", "options", values.currency],
    enabled: validCurrency,
    queryFn: ({ signal }) => fetchChargeOptions(values.currency, signal),
  });
  const bankAccounts = useQuery({
    queryKey: ["quote-bank-accounts", "options", values.currency],
    enabled: validCurrency,
    queryFn: ({ signal }) => listBankOptions(values.currency, signal),
  });
  const extraFields = useQuery({
    queryKey: [...extraFieldsQueryKey, "options"],
    queryFn: ({ signal }) => listActiveExtraFields(signal),
  });
  const selectedTerms =
    values.term_ids ??
    terms.data?.terms.filter((term) => term.is_default).map((term) => term.id) ??
    [];
  const selectedNotes =
    values.note_ids ?? notes.data?.filter((note) => note.is_default).map((note) => note.id) ?? [];
  const defaultTemplate = templates.data?.find((template) => template.is_default);
  const pricingPreview = useQuotePricingPreview(values, values.kind, charges.isSuccess);
  const ready =
    Boolean(companyId) &&
    Boolean(pricingPreview.data) &&
    templates.isSuccess &&
    terms.isSuccess &&
    notes.isSuccess &&
    charges.isSuccess &&
    extraFields.isSuccess;
  const create = useMutation({
    mutationFn: createQuoteDraft,
    onError: (error) => {
      if (error instanceof QuoteRequestError && error.status === 412) {
        void pricingPreview.refresh();
        void queryClient.invalidateQueries({
          queryKey: ["quote-charges", "options", values.currency],
        });
      }
    },
    onSuccess: (draft) => {
      queryClient.setQueryData(["quote-draft", draft.id], draft);
      void queryClient.invalidateQueries({ queryKey: quoteListKey });
      if (draft.deal_id)
        void queryClient.invalidateQueries({ queryKey: dealDetailKey(draft.deal_id) });
      navigate(`/quotes/drafts/${draft.id}`, { replace: true });
    },
  });

  function change(patch: Partial<QuoteDraftInput>) {
    setValues((current) => ({
      ...current,
      ...patch,
      bank_account_id:
        patch.currency !== undefined && patch.currency !== current.currency
          ? null
          : patch.bank_account_id === undefined
            ? current.bank_account_id
            : patch.bank_account_id,
    }));
  }

  const companiesInSearch = companies.data?.items ?? [];
  const showSelectedCompany =
    companyId && !companiesInSearch.some((company) => company.id === companyId);
  const contactsInSearch = contacts.data?.items ?? [];
  const showSelectedContact =
    values.contact_id && !contactsInSearch.some((contact) => contact.id === values.contact_id);
  const showPrefilledDeal =
    deal && values.deal_id === deal.id && !deals.data?.items.some((item) => item.id === deal.id);

  return (
    <div className="space-y-5">
      <header className="space-y-2">
        <Link
          to={deal ? `/deals/${deal.id}#quotes` : "/quotes"}
          className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 hover:underline"
        >
          <ArrowLeft size={16} aria-hidden="true" /> {deal ? "Back to deal" : "Back to Quotes"}
        </Link>
        <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
          Create quote
        </h1>
      </header>

      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!ready || !pricingPreview.data || create.isPending) return;
          create.mutate({
            ...values,
            pricing_revision: pricingPreview.data.revision,
            title: values.title.trim(),
            term_ids: selectedTerms,
            note_ids: selectedNotes,
            extra_field_values: Object.fromEntries(
              (extraFields.data ?? []).map((item) => [
                item.id,
                values.extra_field_values[item.id] ??
                  (item.field_type === "checkbox" ? false : null),
              ]),
            ),
          });
        }}
      >
        <fieldset
          disabled={create.isPending}
          className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,23rem)]"
        >
          <div className="min-w-0 space-y-4">
            <QuoteSection title="Quote details">
              <label className={label}>
                Quote title
                <input
                  className={field}
                  required
                  maxLength={200}
                  value={values.title}
                  onChange={(event) => change({ title: event.target.value })}
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={label}>
                  Find company
                  <input
                    className={field}
                    type="search"
                    maxLength={200}
                    value={companySearch}
                    onChange={(event) => setCompanySearch(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") event.preventDefault();
                    }}
                  />
                </label>
                <label className={label}>
                  Company
                  <select
                    className={field}
                    required
                    value={companyId}
                    disabled={companies.isPending && !companyId}
                    onChange={(event) => {
                      const selected = companiesInSearch.find(
                        (company) => company.id === event.target.value,
                      );
                      setSelectedCompanyName(selected?.name ?? "");
                      setContactSearch("");
                      setSelectedContactName("");
                      change({
                        company_id: event.target.value,
                        contact_id: null,
                        deal_id: null,
                        agreement_version_id: null,
                      });
                    }}
                  >
                    <option value="">
                      {companies.isPending
                        ? "Loading companies…"
                        : companiesInSearch.length
                          ? "Select a company"
                          : "No matching companies"}
                    </option>
                    {showSelectedCompany && (
                      <option value={companyId}>{selectedCompanyName}</option>
                    )}
                    {companiesInSearch.map((company) => (
                      <option key={company.id} value={company.id}>
                        {company.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <QuoteOptionsError error={companies.error} retry={() => void companies.refetch()} />
              {companyId && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    {(contactSearch || (contacts.data?.total ?? 0) > 100) && (
                      <label className={label}>
                        Find contact
                        <input
                          className={field}
                          type="search"
                          maxLength={200}
                          value={contactSearch}
                          onChange={(event) => setContactSearch(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter") event.preventDefault();
                          }}
                        />
                      </label>
                    )}
                    <label className={label}>
                      Primary contact (optional)
                      <select
                        className={field}
                        value={values.contact_id ?? ""}
                        disabled={!contacts.data && !values.contact_id}
                        onChange={(event) => {
                          const selected = contactsInSearch.find(
                            (contact) => contact.id === event.target.value,
                          );
                          setSelectedContactName(
                            selected ? `${selected.first_name} ${selected.last_name}` : "",
                          );
                          change({ contact_id: event.target.value || null });
                        }}
                      >
                        <option value="">
                          {contacts.isPending ? "Loading contacts…" : "No contact"}
                        </option>
                        {showSelectedContact && (
                          <option value={values.contact_id ?? ""}>{selectedContactName}</option>
                        )}
                        {contactsInSearch.map((contact) => (
                          <option key={contact.id} value={contact.id}>
                            {contact.first_name} {contact.last_name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <QuoteOptionsError
                      error={contacts.error}
                      retry={() => void contacts.refetch()}
                    />
                  </div>
                  <div className="space-y-2">
                    <label className={label}>
                      Deal (optional)
                      <select
                        className={field}
                        value={values.deal_id ?? ""}
                        disabled={!deals.data}
                        onChange={(event) => change({ deal_id: event.target.value || null })}
                      >
                        <option value="">{deals.isPending ? "Loading deals…" : "No deal"}</option>
                        {showPrefilledDeal && <option value={deal.id}>{deal.name}</option>}
                        {deals.data?.items.map((deal) => (
                          <option key={deal.id} value={deal.id}>
                            {deal.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <QuoteOptionsError error={deals.error} retry={() => void deals.refetch()} />
                  </div>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <label className={label}>
                  Quote date
                  <input
                    className={field}
                    type="date"
                    required
                    value={values.quote_date}
                    onChange={(event) =>
                      change({ quote_date: event.target.value, agreement_version_id: null })
                    }
                  />
                </label>
                <label className={label}>
                  Expiry date
                  <input
                    className={field}
                    type="date"
                    required
                    min={values.quote_date}
                    value={values.expiry_date}
                    onChange={(event) => change({ expiry_date: event.target.value })}
                  />
                </label>
                <label className={label}>
                  Quotation type
                  <select
                    className={field}
                    value={values.kind}
                    disabled={values.line_items.some((item) => Boolean(item.catalogue_item_id))}
                    onChange={(event) =>
                      change({ kind: event.target.value as QuoteKind, template_id: null })
                    }
                  >
                    {Object.entries(quoteKinds).map(([kind, name]) => (
                      <option key={kind} value={kind}>
                        {name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className={label}>
                  Template
                  <select
                    className={field}
                    value={values.template_id ?? ""}
                    disabled={!templates.data}
                    onChange={(event) => change({ template_id: event.target.value || null })}
                  >
                    <option value="">
                      {templates.isPending
                        ? "Loading templates…"
                        : defaultTemplate
                          ? `Use default: ${defaultTemplate.name}`
                          : "No default template"}
                    </option>
                    {templates.data?.map((template) => (
                      <option key={template.id} value={template.id}>
                        {template.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <QuoteOptionsError error={templates.error} retry={() => void templates.refetch()} />
            </QuoteSection>

            <div className={panel + " space-y-3"}>
              <QuotePricingEditor
                values={values}
                kind={values.kind}
                charges={charges.data}
                onChange={change}
              />
              <QuoteOptionsError error={charges.error} retry={() => void charges.refetch()} />
            </div>

            <QuoteSection title="Terms and notes">
              {companyId && values.quote_date && (
                <>
                  <fieldset className="space-y-2">
                    <legend className="text-sm font-medium">Reusable terms</legend>
                    {terms.isPending && (
                      <p role="status" className="text-sm text-slate-600">
                        Loading applicable terms…
                      </p>
                    )}
                    {terms.data?.terms.length === 0 && (
                      <p className="text-sm text-slate-600">No active reusable terms.</p>
                    )}
                    {terms.data?.terms.map((term) => (
                      <label key={term.id} className="flex items-start gap-2 text-sm">
                        <input
                          type="checkbox"
                          className="mt-0.5 size-4 accent-emerald-700"
                          checked={selectedTerms.includes(term.id)}
                          onChange={(event) =>
                            change({
                              term_ids: toggleId(selectedTerms, term.id, event.target.checked),
                            })
                          }
                        />
                        <span>
                          {term.name}
                          {term.is_default && " · Default"}
                        </span>
                      </label>
                    ))}
                  </fieldset>
                  <label className={label}>
                    Company MSA (optional)
                    <select
                      className={field}
                      value={values.agreement_version_id ?? ""}
                      disabled={!terms.data}
                      onChange={(event) =>
                        change({ agreement_version_id: event.target.value || null })
                      }
                    >
                      <option value="">No agreement</option>
                      {terms.data?.agreements.map((agreement) => (
                        <option value={agreement.id} key={agreement.id}>
                          {agreement.name} · Version {agreement.version}
                        </option>
                      ))}
                    </select>
                  </label>
                  <QuoteOptionsError error={terms.error} retry={() => void terms.refetch()} />
                </>
              )}
              <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Saved notes</legend>
                {notes.isPending && (
                  <p role="status" className="text-sm text-slate-600">
                    Loading notes…
                  </p>
                )}
                {notes.data?.length === 0 && (
                  <p className="text-sm text-slate-600">No active saved notes.</p>
                )}
                {notes.data?.map((note) => (
                  <label key={note.id} className="flex items-start gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 accent-emerald-700"
                      checked={selectedNotes.includes(note.id)}
                      onChange={(event) =>
                        change({ note_ids: toggleId(selectedNotes, note.id, event.target.checked) })
                      }
                    />
                    <span>
                      {note.title} · {noteAudiences[note.visibility]}
                      {note.is_default && " · Default"}
                    </span>
                  </label>
                ))}
              </fieldset>
              <QuoteOptionsError error={notes.error} retry={() => void notes.refetch()} />
            </QuoteSection>

            <QuoteSection title="Additional details">
              <label className={label}>
                Bank account for quotation PDF (optional)
                <select
                  className={field}
                  value={values.bank_account_id ?? ""}
                  disabled={!bankAccounts.data}
                  onChange={(event) => change({ bank_account_id: event.target.value || null })}
                >
                  <option value="">
                    {validCurrency && bankAccounts.isPending
                      ? "Loading bank accounts…"
                      : "Do not include bank details"}
                  </option>
                  {bankAccounts.data?.map((account) => (
                    <option key={account.id} value={account.id}>
                      {account.bank} · •••• {account.account_last_four}
                      {account.is_default && " · Default"}
                    </option>
                  ))}
                </select>
              </label>
              {values.bank_account_id && (
                <p className="text-sm text-slate-600">
                  The selected details print when Bank details is enabled in Print Settings.
                </p>
              )}
              <QuoteOptionsError
                error={bankAccounts.error}
                retry={() => void bankAccounts.refetch()}
              />
              {extraFields.isPending && (
                <p role="status" className="text-sm text-slate-600">
                  Loading extra fields…
                </p>
              )}
              <QuoteOptionsError
                error={extraFields.error}
                retry={() => void extraFields.refetch()}
              />
              {extraFields.data && extraFields.data.length > 0 && (
                <fieldset className="grid gap-3 sm:grid-cols-2">
                  <legend className="mb-2 text-sm font-medium">Extra fields</legend>
                  {extraFields.data.map((item) => (
                    <QuoteExtraField
                      key={item.id}
                      field={item}
                      value={values.extra_field_values[item.id] ?? null}
                      onChange={(value) =>
                        setValues((current) => ({
                          ...current,
                          extra_field_values: { ...current.extra_field_values, [item.id]: value },
                        }))
                      }
                    />
                  ))}
                </fieldset>
              )}
            </QuoteSection>
          </div>

          <aside className={panel + " space-y-4 self-start xl:sticky xl:top-24"}>
            <QuotePricingSummary preview={pricingPreview} />
            <div className="space-y-2 border-t border-slate-100 pt-3">
              {create.error && (
                <p role="alert" className="text-sm text-rose-700">
                  {create.error.message}
                </p>
              )}
              <button
                type="submit"
                className={primary + " w-full"}
                disabled={!ready || create.isPending}
              >
                {create.isPending ? "Saving draft…" : "Save draft"}
              </button>
              <p className="text-xs text-slate-600">
                A quote number is assigned when you save the draft.
              </p>
            </div>
          </aside>
        </fieldset>
      </form>
    </div>
  );
}
