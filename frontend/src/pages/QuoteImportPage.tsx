import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Upload } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { fetchCompanies } from "../api/companies";
import {
  extraFieldsQueryKey,
  listActiveExtraFields,
  type ExtraFieldDefinition,
} from "../api/quoteExtraFields";
import {
  confirmQuoteImport,
  fetchImportHistory,
  fetchQuoteImport,
  quoteImportLimit,
  QuoteImportError,
  reviewQuoteImport,
  uploadQuoteFile,
  type ImportBatch,
  type ImportIssue,
  type ImportItem,
  type ImportRow,
} from "../api/quoteImports";
import { quoteKinds, quoteListKey } from "../api/quoteTemplates";
import { useAuth } from "../auth/AuthProvider";
import { QuoteExtraField } from "../components/QuoteExtraField";

const panel = "rounded-2xl border border-slate-200 bg-white p-4 sm:p-5";
const field =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-emerald-700";
const button =
  "inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const historyKey = ["quote-import-history"];
const pageSize = 20;
const textFields = [
  ["title", "Quote title", 200],
  ["source_number", "Source quote number", 120],
  ["quote_date", "Quote date (YYYY-MM-DD)", 10],
  ["expiry_date", "Expiry date (YYYY-MM-DD)", 10],
  ["currency", "Currency code", 3],
  ["total", "Total", 30],
  ["subtotal", "Subtotal", 30],
  ["discount", "Discount", 30],
  ["fees", "Fees", 30],
  ["tax", "Tax amount", 30],
] as const;
const itemFields = [
  ["description", "Description"],
  ["quantity", "Quantity"],
  ["unit_price", "Unit price"],
] as const;

export function QuoteImportPage() {
  const { user } = useAuth();
  return (
    <div className="max-w-4xl space-y-4">
      <Link
        to="/quotes"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
      </Link>
      <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
        Import Documents
      </h1>
      {user?.role === "lead" ? (
        <ImportWorkspace />
      ) : (
        <p className={panel + " text-sm text-slate-600"}>Only team leads can import quotations.</p>
      )}
    </div>
  );
}

function ImportWorkspace() {
  const [file, setFile] = useState<File | null>(null);
  const [batch, setBatch] = useState<ImportBatch | null>(null);
  const [offset, setOffset] = useState(0);
  const queryClient = useQueryClient();
  const history = useQuery({
    queryKey: [...historyKey, offset],
    queryFn: ({ signal }) => fetchImportHistory(offset, signal),
  });
  const upload = useMutation({
    mutationFn: uploadQuoteFile,
    onSuccess: setBatch,
    onSettled: async () => {
      setOffset(0);
      await queryClient.invalidateQueries({ queryKey: historyKey });
    },
  });
  const reopen = useMutation({ mutationFn: fetchQuoteImport, onSuccess: setBatch });
  const busy = upload.isPending || reopen.isPending;
  const oversized = file !== null && file.size > quoteImportLimit;

  return (
    <div className="space-y-4">
      <form
        className={panel + " space-y-3 text-sm"}
        onSubmit={(event) => {
          event.preventDefault();
          if (file && !oversized && !busy) upload.mutate(file);
        }}
      >
        <div className="flex flex-wrap items-end gap-2">
          <label className="space-y-1">
            <span className="block font-semibold">Quotation file</span>
            <input
              className={field}
              type="file"
              accept=".pdf,.xlsx,.xls,.csv"
              required
              disabled={busy}
              onChange={(event) => {
                setFile(event.target.files?.[0] ?? null);
                upload.reset();
                reopen.reset();
              }}
            />
          </label>
          <button className={primary} disabled={!file || oversized || busy}>
            <Upload size={16} aria-hidden="true" />
            {upload.isPending ? "Extracting…" : "Upload and preview"}
          </button>
        </div>
        <p className="text-slate-600">
          PDF, Excel (.xlsx or .xls), or UTF-8 CSV. Each file can be up to 5 MiB.
        </p>
        <details className="text-slate-700">
          <summary className="cursor-pointer font-medium">File format guidance</summary>
          <p className="mt-2">
            Use one text-based quotation per PDF. For Excel or CSV, use one quotation per row and up
            to 100 rows. Excel reads the first visible worksheet. Dates work best as YYYY-MM-DD.
          </p>
          <p className="mt-2">
            Use column headers such as Quote Number, Company, Title, Quote Type, Quote Date, Expiry
            Date, Currency, Subtotal, Discount, Fees, Tax, Total, and Terms. Description, Quantity,
            and Unit Price can supply a line item. Additional items can be entered during review.
          </p>
        </details>
        {oversized && (
          <p role="alert" className="text-rose-700">
            The file exceeds the 5 MiB upload limit.
          </p>
        )}
        {(upload.error || reopen.error) && (
          <p role="alert" className="text-rose-700">
            {(upload.error ?? reopen.error)?.message}
          </p>
        )}
      </form>
      {batch?.status === "review" && (
        <ImportReview
          key={batch.id}
          batch={batch}
          busy={busy}
          onImported={async (result) => {
            setBatch((current) => (current?.id === result.id ? result : current));
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: historyKey }),
              queryClient.invalidateQueries({ queryKey: quoteListKey }),
            ]);
          }}
        />
      )}
      {batch?.status === "imported" && (
        <section className={panel + " space-y-2 text-sm"}>
          <p role="status" className="font-semibold text-emerald-800">
            {batch.imported_count}{" "}
            {batch.imported_count === 1 ? "quotation imported" : "quotations imported"} as drafts
          </p>
          <ul className="space-y-1">
            {batch.quotes.map((quote) => (
              <li key={quote.id} className="wrap-break-word">
                <Link
                  className="font-medium text-emerald-800 hover:underline"
                  to={`/quotes/drafts/${quote.id}`}
                >
                  {quote.number} · {quote.title}
                </Link>
                {quote.source_number && (
                  <span className="text-slate-600"> · Source {quote.source_number}</span>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      {batch?.status === "failed" && (
        <p className={panel + " text-sm text-rose-700"} role="alert">
          {batch.error}
        </p>
      )}
      <section className={panel + " space-y-3 text-sm"}>
        <h2 className="text-base font-semibold">Import history</h2>
        {history.isPending && <p role="status">Loading import history…</p>}
        {history.error && (
          <p role="alert" className="text-rose-700">
            {history.error.message}
          </p>
        )}
        {history.data?.batches.length === 0 && <p className="text-slate-600">No uploads yet.</p>}
        <ul className="divide-y divide-slate-100">
          {history.data?.batches.map((entry) => (
            <li className="flex flex-wrap items-center justify-between gap-2 py-2" key={entry.id}>
              <div className="min-w-0">
                <p className="wrap-break-word font-semibold">{entry.filename}</p>
                <p className="text-slate-600">
                  {new Date(entry.created_at).toLocaleString()} ·{" "}
                  {entry.status === "failed"
                    ? "Failed"
                    : entry.status === "imported"
                      ? `${entry.imported_count} imported`
                      : `${entry.row_count} awaiting review`}
                </p>
                {entry.error && <p className="text-rose-700">{entry.error}</p>}
              </div>
              {entry.status !== "failed" && (
                <button
                  type="button"
                  className={button}
                  disabled={busy || batch?.id === entry.id}
                  onClick={() => reopen.mutate(entry.id)}
                >
                  {entry.status === "review" ? "Review" : "View results"}
                </button>
              )}
            </li>
          ))}
        </ul>
        {(offset > 0 || history.data?.has_more) && (
          <div className="flex gap-2">
            <button
              type="button"
              className={button}
              disabled={offset === 0}
              onClick={() => setOffset(offset - pageSize)}
            >
              Previous
            </button>
            <button
              type="button"
              className={button}
              disabled={!history.data?.has_more}
              onClick={() => setOffset(offset + pageSize)}
            >
              Next
            </button>
          </div>
        )}
      </section>
    </div>
  );
}

function ImportReview({
  batch,
  busy,
  onImported,
}: {
  batch: ImportBatch;
  busy: boolean;
  onImported: (result: ImportBatch) => Promise<void>;
}) {
  const [rows, setRows] = useState(batch.rows);
  const [selected, setSelected] = useState(
    () =>
      new Set(
        batch.rows
          .filter((row) => !batch.issues.some((issue) => issue.row === row.row && issue.duplicate))
          .map((row) => row.row),
      ),
  );
  const [issues, setIssues] = useState(batch.issues);
  const [confirmed, setConfirmed] = useState(false);
  const extraFields = useQuery({
    queryKey: [...extraFieldsQueryKey, "options"],
    queryFn: ({ signal }) => listActiveExtraFields(signal),
  });
  const review = useMutation({
    mutationFn: () =>
      reviewQuoteImport(
        batch.id,
        rows.filter((row) => selected.has(row.row)),
      ),
    onSuccess: setIssues,
  });
  const save = useMutation({
    mutationFn: () =>
      confirmQuoteImport(
        batch.id,
        rows.filter((row) => selected.has(row.row)),
        confirmed,
      ),
    onSuccess: onImported,
    onError: (error) => {
      if (error instanceof QuoteImportError && error.issues.length) setIssues(error.issues);
      setConfirmed(false);
    },
  });
  const pending = busy || review.isPending || save.isPending;
  const ready = review.isSuccess && issues.length === 0 && selected.size > 0;

  function resetReview() {
    setConfirmed(false);
    review.reset();
    save.reset();
  }

  return (
    <section className={panel + " space-y-4 text-sm"}>
      <h2 className="wrap-break-word text-base font-semibold">Review {batch.filename}</h2>
      <p className="text-slate-600">
        Check the extracted values against the source. Blank discounts, fees and tax count as zero.
        When subtotal and line items are blank, the subtotal is calculated from the reviewed totals.
      </p>
      {batch.warnings.length > 0 && (
        <ul className="space-y-1 rounded-xl bg-amber-50 p-3 text-amber-950">
          {batch.warnings.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      {batch.text_excerpt && (
        <details>
          <summary className="cursor-pointer font-medium">Extracted PDF text</summary>
          <pre className="mt-2 max-h-64 overflow-auto rounded-xl bg-slate-50 p-3 wrap-break-word whitespace-pre-wrap">
            {batch.text_excerpt}
          </pre>
        </details>
      )}
      {extraFields.error && (
        <p role="alert" className="text-rose-700">
          {extraFields.error.message}
        </p>
      )}
      <fieldset disabled={pending} className="space-y-3">
        {rows.map((row) => (
          <ImportRecord
            key={row.row}
            row={row}
            included={selected.has(row.row)}
            issues={issues.filter((issue) => issue.row === row.row)}
            extraFields={extraFields.data ?? []}
            toggle={(include) => {
              setSelected((current) => {
                const next = new Set(current);
                if (include) next.add(row.row);
                else next.delete(row.row);
                return next;
              });
              resetReview();
            }}
            onChange={(updated) => {
              setRows((current) =>
                current.map((entry) => (entry.row === row.row ? updated : entry)),
              );
              setIssues((current) => current.filter((issue) => issue.row !== row.row));
              resetReview();
            }}
          />
        ))}
      </fieldset>
      <p className="text-slate-600">
        {selected.size} of {rows.length} records selected
      </p>
      <button
        type="button"
        className={button}
        disabled={pending || !extraFields.isSuccess || selected.size === 0}
        onClick={() => {
          setConfirmed(false);
          save.reset();
          review.mutate();
        }}
      >
        {review.isPending ? "Checking…" : "Check selected records"}
      </button>
      {review.isSuccess && issues.length > 0 && (
        <p role="alert" className="text-rose-700">
          Correct or deselect the records with errors.
        </p>
      )}
      {(review.error || save.error) && (
        <p role="alert" className="text-rose-700">
          {(review.error ?? save.error)?.message}
        </p>
      )}
      {ready && (
        <form
          className="space-y-2 border-t border-slate-100 pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (!pending && confirmed) save.mutate();
          }}
        >
          <label className="flex items-start gap-2">
            <input
              className="mt-0.5"
              type="checkbox"
              required
              checked={confirmed}
              disabled={pending}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            I reviewed the selected quotations and want to save them as CRM drafts.
          </label>
          <button className={primary} disabled={pending || !confirmed}>
            {save.isPending
              ? "Importing…"
              : `Confirm import of ${selected.size} ${selected.size === 1 ? "quote" : "quotes"}`}
          </button>
        </form>
      )}
    </section>
  );
}

function ImportRecord({
  row,
  included,
  issues,
  extraFields,
  toggle,
  onChange,
}: {
  row: ImportRow;
  included: boolean;
  issues: ImportIssue[];
  extraFields: ExtraFieldDefinition[];
  toggle: (include: boolean) => void;
  onChange: (value: ImportRow) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const kind = row.kind.toLowerCase();
  const selectedKind =
    kind === "products"
      ? "product"
      : kind === "services"
        ? "service"
        : kind === "products and services" || kind === "product and service"
          ? "mixed"
          : kind;
  function updateItem(index: number, patch: Partial<ImportItem>) {
    onChange({
      ...row,
      items: row.items.map((item, position) => (position === index ? { ...item, ...patch } : item)),
    });
  }
  return (
    <article className="space-y-2 rounded-xl border border-slate-200 p-3">
      <label className="flex min-w-0 items-center gap-2 font-medium">
        <input
          type="checkbox"
          checked={included}
          onChange={(event) => toggle(event.target.checked)}
        />
        <span className="wrap-break-word">
          Record {row.row}
          {row.title && ` · ${row.title}`}
        </span>
      </label>
      <p className="wrap-break-word text-slate-600">
        {[
          row.company_name,
          row.quote_date,
          [row.currency, row.total].filter(Boolean).join(" "),
          row.source_number,
        ]
          .filter(Boolean)
          .join(" · ") || "No quotation details detected."}
      </p>
      {issues.map((issue) => (
        <p key={issue.message} className="text-rose-700">
          {issue.duplicate ? "Duplicate. " : ""}
          {issue.message}
        </p>
      ))}
      <details onToggle={(event) => setExpanded(event.currentTarget.open)}>
        <summary className="cursor-pointer font-medium text-emerald-800">
          View or correct record {row.row}
        </summary>
        {expanded && (
          <div className="mt-3 space-y-3">
            <ImportCompany row={row} onChange={onChange} />
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span>Quotation type</span>
                <select
                  className={field}
                  value={selectedKind}
                  onChange={(event) => onChange({ ...row, kind: event.target.value })}
                >
                  <option value="">Select a type</option>
                  {selectedKind && !(selectedKind in quoteKinds) && (
                    <option value={selectedKind}>{row.kind} (unrecognized)</option>
                  )}
                  {Object.entries(quoteKinds).map(([key, value]) => (
                    <option key={key} value={key}>
                      {value}
                    </option>
                  ))}
                </select>
              </label>
              {textFields.map(([key, label, limit]) => (
                <label key={key} className="space-y-1">
                  <span>{label}</span>
                  <input
                    className={field}
                    value={row[key]}
                    maxLength={limit}
                    onChange={(event) => onChange({ ...row, [key]: event.target.value })}
                  />
                </label>
              ))}
            </div>
            <label className="block space-y-1">
              <span>Terms</span>
              <textarea
                className={field}
                rows={3}
                maxLength={3000}
                value={row.terms}
                onChange={(event) => onChange({ ...row, terms: event.target.value })}
              />
            </label>
            {extraFields.map((definition) => (
              <QuoteExtraField
                key={definition.id}
                field={definition}
                value={row.extra_field_values[definition.id] ?? null}
                onChange={(value) =>
                  onChange({
                    ...row,
                    extra_field_values: { ...row.extra_field_values, [definition.id]: value },
                  })
                }
              />
            ))}
            <div className="space-y-2">
              {row.items.map((item, index) => (
                <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3" key={index}>
                  <legend className="px-1 font-medium">Line item {index + 1}</legend>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {itemFields.map(([key, label]) => (
                      <label key={key} className="space-y-1">
                        <span>{label}</span>
                        <input
                          className={field}
                          value={item[key]}
                          maxLength={key === "description" ? 200 : 30}
                          onChange={(event) => updateItem(index, { [key]: event.target.value })}
                        />
                      </label>
                    ))}
                  </div>
                  <button
                    type="button"
                    className={button}
                    onClick={() =>
                      onChange({
                        ...row,
                        items: row.items.filter((_, position) => position !== index),
                      })
                    }
                  >
                    Remove item
                  </button>
                </fieldset>
              ))}
              {row.items.length < 100 && (
                <button
                  type="button"
                  className={button}
                  onClick={() =>
                    onChange({
                      ...row,
                      items: [...row.items, { description: "", quantity: "", unit_price: "" }],
                    })
                  }
                >
                  Add line item
                </button>
              )}
            </div>
          </div>
        )}
      </details>
    </article>
  );
}

function ImportCompany({ row, onChange }: { row: ImportRow; onChange: (row: ImportRow) => void }) {
  const [search, setSearch] = useState(row.company_name);
  const companies = useQuery({
    queryKey: ["quote-import-companies", search.trim()],
    queryFn: ({ signal }) => fetchCompanies({ q: search.trim(), limit: 20 }, signal),
  });
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      <label className="space-y-1">
        <span>Search CRM companies</span>
        <input
          className={field}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
      </label>
      <label className="space-y-1">
        <span>CRM company</span>
        <select
          className={field}
          value={row.company_id ?? ""}
          onChange={(event) => {
            const company = companies.data?.items.find((entry) => entry.id === event.target.value);
            onChange({
              ...row,
              company_id: company?.id ?? null,
              company_name: company?.name ?? "",
            });
          }}
        >
          <option value="">Select a company</option>
          {row.company_id &&
            !companies.data?.items.some((company) => company.id === row.company_id) && (
              <option value={row.company_id}>{row.company_name}</option>
            )}
          {companies.data?.items.map((company) => (
            <option key={company.id} value={company.id}>
              {company.name}
            </option>
          ))}
        </select>
      </label>
      {companies.error && (
        <p role="alert" className="text-rose-700">
          {companies.error.message}
        </p>
      )}
    </div>
  );
}
