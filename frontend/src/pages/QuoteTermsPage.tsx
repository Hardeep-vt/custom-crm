import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router";

import { fetchCompanies } from "../api/companies";
import {
  listAgreements,
  listTerms,
  saveAgreement,
  saveTerms,
  setAgreementActive,
  setDefaultTerms,
  setTermsActive,
  termFields,
  type AgreementInput,
  type AgreementRecord,
  type TermField,
  type TermsInput,
  type TermsRecord,
} from "../api/quoteTerms";
import { useAuth } from "../auth/AuthProvider";

const panel = "rounded-2xl border border-slate-200 bg-white p-4 sm:p-5";
const field =
  "block w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus-visible:outline-emerald-700";
const button =
  "inline-flex min-h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-9 items-center rounded-xl bg-[#18342d] px-3 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const termKeys = Object.keys(termFields) as TermField[];
const emptyTerms: TermsInput = {
  name: "",
  payment: "",
  delivery: "",
  cancellation: "",
  warranty: "",
  validity: "",
};

export function QuoteTermsPage() {
  const { user } = useAuth();
  return (
    <div className="space-y-5">
      <Link to="/quotes" className="text-sm font-semibold text-emerald-800">
        ← Back to Quotes
      </Link>
      <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
        Terms &amp; conditions
      </h1>
      {user?.role === "lead" ? (
        <>
          <ReusableTerms />
          <CompanyAgreements />
        </>
      ) : (
        <p className={panel + " text-sm text-slate-600"}>
          Only team leads can manage terms and agreements. You can select active terms and
          applicable agreements when creating a quote.
        </p>
      )}
    </div>
  );
}

function ReusableTerms() {
  const [editor, setEditor] = useState<TermsRecord | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["quote-terms", "sets"],
    queryFn: ({ signal }) => listTerms(signal),
  });
  async function refresh() {
    await queryClient.invalidateQueries({ queryKey: ["quote-terms"] });
  }
  const action = useMutation({
    mutationFn: ({ entry, makeDefault }: { entry: TermsRecord; makeDefault?: boolean }) =>
      makeDefault ? setDefaultTerms(entry.id) : setTermsActive(entry.id, !entry.active),
    onSuccess: async (entry, variables) => {
      setNotice(
        variables.makeDefault
          ? "Default terms updated."
          : entry.active
            ? "Terms activated."
            : "Terms deactivated.",
      );
      await refresh();
    },
  });
  return (
    <section className={panel + " space-y-3"}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-800">Reusable terms</h2>
        <button type="button" className={primary} onClick={() => setEditor("new")}>
          New terms
        </button>
      </header>
      {editor && (
        <TermsEditor
          key={editor === "new" ? "new" : editor.id}
          initial={editor === "new" ? undefined : editor}
          onClose={() => setEditor(null)}
          onSaved={async () => {
            setEditor(null);
            setNotice("Terms saved.");
            await refresh();
          }}
        />
      )}
      {notice && (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {(query.error || action.error) && (
        <p role="alert" className="text-sm text-rose-700">
          {(query.error ?? action.error)?.message}
        </p>
      )}
      {query.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading terms…
        </p>
      )}
      {query.data?.length === 0 && <p className="text-sm text-slate-600">No reusable terms yet.</p>}
      <ul className="divide-y divide-slate-100">
        {query.data?.map((entry) => (
          <li key={entry.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <h3 className="wrap-break-word font-medium text-slate-800">{entry.name}</h3>
              <p className="text-xs text-slate-600">
                {entry.active ? "Active" : "Inactive"}
                {entry.is_default ? " · Default" : ""}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className={button}
                onClick={() => setEditor(entry)}
                aria-label={`Edit ${entry.name}`}
              >
                Edit
              </button>
              {entry.active && !entry.is_default && (
                <button
                  type="button"
                  className={button}
                  disabled={action.isPending}
                  onClick={() => {
                    setNotice("");
                    action.mutate({ entry, makeDefault: true });
                  }}
                  aria-label={`Set ${entry.name} as default`}
                >
                  Set default
                </button>
              )}
              <button
                type="button"
                className={button}
                disabled={action.isPending}
                onClick={() => {
                  setNotice("");
                  action.mutate({ entry });
                }}
                aria-label={`${entry.active ? "Deactivate" : "Activate"} ${entry.name}`}
              >
                {entry.active ? "Deactivate" : "Activate"}
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function TermsEditor({
  initial,
  onClose,
  onSaved,
}: {
  initial?: TermsRecord;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<TermsInput>(() =>
    initial
      ? {
          name: initial.name,
          payment: initial.payment,
          delivery: initial.delivery,
          cancellation: initial.cancellation,
          warranty: initial.warranty,
          validity: initial.validity,
        }
      : emptyTerms,
  );
  const save = useMutation({
    mutationFn: () => saveTerms(values, initial?.id),
    onSuccess: onSaved,
  });
  return (
    <form
      className="space-y-3 rounded-xl border border-slate-200 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <fieldset className="space-y-3" disabled={save.isPending}>
        <label className="block space-y-1 text-sm font-medium">
          Terms name
          <input
            className={field}
            required
            maxLength={120}
            value={values.name}
            onChange={(event) => setValues({ ...values, name: event.target.value })}
          />
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          {termKeys.map((key) => (
            <label key={key} className="block space-y-1 text-sm font-medium">
              {termFields[key]}
              <textarea
                className={field}
                maxLength={3000}
                rows={3}
                value={values[key]}
                onChange={(event) => setValues({ ...values, [key]: event.target.value })}
              />
            </label>
          ))}
        </div>
      </fieldset>
      {save.error && (
        <p role="alert" className="text-sm text-rose-700">
          {save.error.message}
        </p>
      )}
      <div className="flex gap-2">
        <button
          className={primary}
          disabled={save.isPending || !termKeys.some((key) => values[key].trim())}
        >
          Save terms
        </button>
        <button type="button" className={button} disabled={save.isPending} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function CompanyAgreements() {
  const [search, setSearch] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [editor, setEditor] = useState<AgreementRecord | "new" | null>(null);
  const queryClient = useQueryClient();
  const companies = useQuery({
    queryKey: ["agreements-companies", search],
    queryFn: ({ signal }) => fetchCompanies({ q: search.trim(), limit: 50 }, signal),
  });
  const query = useQuery({
    queryKey: ["quote-terms", "agreements", companyId],
    enabled: Boolean(companyId),
    queryFn: ({ signal }) => listAgreements(companyId, signal),
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["quote-terms"] });
  const activation = useMutation({
    mutationFn: (agreement: AgreementRecord) => setAgreementActive(agreement.id, !agreement.active),
    onSuccess: refresh,
  });
  return (
    <section className={panel + " space-y-4"}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-semibold text-slate-800">Company MSA agreements</h2>
          <p className="mt-1 text-sm text-slate-600">
            Add a new version when an agreement changes. Earlier versions stay with the quotes that
            used them.
          </p>
        </div>
        <button
          type="button"
          className={primary}
          disabled={!companyId}
          onClick={() => setEditor("new")}
        >
          New agreement
        </button>
      </header>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm font-medium">
          Find company
          <input
            type="search"
            className={field}
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setCompanyId("");
              setEditor(null);
            }}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          Company
          <select
            className={field}
            value={companyId}
            onChange={(event) => {
              setCompanyId(event.target.value);
              setEditor(null);
            }}
          >
            <option value="">Choose a company</option>
            {companies.data?.items.map((company) => (
              <option key={company.id} value={company.id}>
                {company.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {(companies.error || query.error || activation.error) && (
        <p role="alert" className="text-sm text-rose-700">
          {(companies.error ?? query.error ?? activation.error)?.message}
        </p>
      )}
      {editor && companyId && (
        <AgreementEditor
          key={editor === "new" ? companyId : editor.id}
          companyId={companyId}
          initial={editor === "new" ? undefined : editor}
          onClose={() => setEditor(null)}
          onSaved={async () => {
            setEditor(null);
            await refresh();
          }}
        />
      )}
      {companyId && query.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading agreements…
        </p>
      )}
      {query.data?.length === 0 && (
        <p className="text-sm text-slate-600">This company has no MSA agreements yet.</p>
      )}
      <ul className="divide-y divide-slate-100">
        {query.data?.map((agreement) => (
          <li key={agreement.id} className="space-y-2 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-medium text-slate-800">
                  {agreement.name} · Version {agreement.version}
                </h3>
                <p className="text-xs text-slate-600">
                  {agreement.active ? "Active" : "Inactive"} · Effective {agreement.effective_date}
                  {agreement.expiry_date ? ` through ${agreement.expiry_date}` : ""}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button type="button" className={button} onClick={() => setEditor(agreement)}>
                  New version
                </button>
                <button
                  type="button"
                  className={button}
                  disabled={activation.isPending}
                  onClick={() => activation.mutate(agreement)}
                >
                  {agreement.active ? "Deactivate version" : "Activate version"}
                </button>
              </div>
            </div>
            <details className="text-sm text-slate-600">
              <summary className="cursor-pointer text-emerald-800">View agreement text</summary>
              <p className="mt-2 wrap-break-word whitespace-pre-wrap">{agreement.text}</p>
            </details>
          </li>
        ))}
      </ul>
    </section>
  );
}

function AgreementEditor({
  companyId,
  initial,
  onClose,
  onSaved,
}: {
  companyId: string;
  initial?: AgreementRecord;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<AgreementInput>(() =>
    initial
      ? {
          name: initial.name,
          effective_date: initial.effective_date,
          expiry_date: initial.expiry_date,
          text: initial.text,
        }
      : { name: "", effective_date: "", expiry_date: null, text: "" },
  );
  const save = useMutation({
    mutationFn: () => saveAgreement(values, companyId, initial?.agreement_id),
    onSuccess: onSaved,
  });
  return (
    <form
      className="space-y-3 rounded-xl border border-slate-200 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <h3 className="font-medium">{initial ? "New agreement version" : "New company agreement"}</h3>
      <fieldset disabled={save.isPending} className="space-y-3">
        <label className="block space-y-1 text-sm font-medium">
          Agreement name
          <input
            className={field}
            required
            maxLength={160}
            value={values.name}
            onChange={(event) => setValues({ ...values, name: event.target.value })}
          />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block space-y-1 text-sm font-medium">
            Effective date
            <input
              className={field}
              type="date"
              required
              value={values.effective_date}
              onChange={(event) => setValues({ ...values, effective_date: event.target.value })}
            />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            Expiry date (optional)
            <input
              className={field}
              type="date"
              min={values.effective_date}
              value={values.expiry_date ?? ""}
              onChange={(event) =>
                setValues({ ...values, expiry_date: event.target.value || null })
              }
            />
          </label>
        </div>
        <label className="block space-y-1 text-sm font-medium">
          Agreement text
          <textarea
            className={field}
            required
            rows={6}
            maxLength={30000}
            value={values.text}
            onChange={(event) => setValues({ ...values, text: event.target.value })}
          />
        </label>
      </fieldset>
      {save.error && (
        <p role="alert" className="text-sm text-rose-700">
          {save.error.message}
        </p>
      )}
      <div className="flex gap-2">
        <button className={primary} disabled={save.isPending}>
          Save agreement
        </button>
        <button type="button" className={button} disabled={save.isPending} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
