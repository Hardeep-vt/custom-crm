import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Download } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";

import { dealDetailKey } from "../api/deals";
import { quoteActivityKey } from "../api/quoteActivity";
import { approvalQueryKey } from "../api/quoteApprovals";
import type { QuotePricing } from "../api/quoteCharges";
import type { ExtraFieldValue } from "../api/quoteExtraFields";
import { noteAudiences } from "../api/quoteNotes";
import {
  fetchCustomerNotesPdf,
  fetchQuoteDraft,
  fetchQuoteVersion,
  fetchQuotationPdf,
  issueQuoteDraft,
  markQuoteResponded,
  markQuoteSent,
  quoteKinds,
  quoteListKey,
  quoteStatuses,
  type QuoteDraft,
  type QuoteStatus,
} from "../api/quoteTemplates";
import { termFields, type TermField } from "../api/quoteTerms";
import { QuoteActivityPanel } from "../components/QuoteActivityPanel";
import { QuoteApprovalPanel } from "../components/QuoteApprovalPanel";
import { QuoteEmailPanel } from "../components/QuoteEmailPanel";
import { formatQuoteMoney, QuotePricingBreakdown } from "../components/QuotePricing";
import { QuotePortalLinks } from "../components/QuotePortalLinks";
import { QuoteRecipientsPanel } from "../components/QuoteRecipientsPanel";
import { downloadFile } from "../utils/downloadFile";

const heading = "text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]";
const panel = "min-w-0 rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const button =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center justify-center rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const statusStyle: Record<QuoteStatus, string> = {
  draft: "bg-slate-100 text-slate-700",
  issued: "bg-sky-50 text-sky-800",
  sent: "bg-amber-50 text-amber-900",
  responded: "bg-emerald-50 text-emerald-800",
};
const workflow = {
  issue: issueQuoteDraft,
  sent: markQuoteSent,
  responded: markQuoteResponded,
};

export function QuoteDraftPage() {
  const { draftId = "" } = useParams();
  const [params] = useSearchParams();
  const revision = params.get("revision");
  return (
    <QuoteDetailsPage key={`${draftId}:${revision ?? ""}`} quoteId={draftId} revision={revision} />
  );
}

function QuoteDetailsPage({ quoteId, revision }: { quoteId: string; revision: string | null }) {
  const [showEmail, setShowEmail] = useState(false);
  const queryClient = useQueryClient();
  const queryKey = ["quote-draft", quoteId];
  const readOnly = revision !== null;
  const quote = useQuery({
    queryKey: readOnly ? [...queryKey, "version", revision] : queryKey,
    queryFn: ({ signal }) =>
      readOnly ? fetchQuoteVersion(quoteId, revision, signal) : fetchQuoteDraft(quoteId, signal),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const statusAction = useMutation({
    mutationFn: (action: keyof typeof workflow) => workflow[action](quoteId),
    onSuccess: (result, action) => {
      queryClient.setQueryData(queryKey, result);
      void queryClient.invalidateQueries({ queryKey: quoteListKey });
      void queryClient.invalidateQueries({ queryKey: quoteActivityKey(quoteId) });
      if (result.deal_id)
        void queryClient.invalidateQueries({ queryKey: dealDetailKey(result.deal_id) });
      if (action === "issue") void queryClient.invalidateQueries({ queryKey: approvalQueryKey });
    },
  });
  const pdf = useMutation({
    mutationFn: (kind: "quotation" | "notes") =>
      kind === "quotation" ? fetchQuotationPdf(quoteId) : fetchCustomerNotesPdf(quoteId),
    onSuccess: (blob, kind) =>
      downloadFile(blob, kind === "quotation" ? "quotation.pdf" : "quote-notes.pdf"),
  });
  const record = quote.data;

  return (
    <div className="space-y-5">
      <Link
        to={record?.deal_id ? `/deals/${record.deal_id}#quotes` : "/quotes"}
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 hover:underline"
      >
        <ArrowLeft size={16} aria-hidden="true" />{" "}
        {record?.deal_id ? "Back to deal" : "Back to Quotes"}
      </Link>
      {quote.isPending ? (
        <p role="status" className={panel + " text-sm text-slate-600"}>
          Loading quote details…
        </p>
      ) : quote.isError || !record ? (
        <div className={panel + " space-y-3 text-sm"}>
          <p role="alert" className="text-rose-700">
            {quote.error?.message ?? "Quote details are unavailable."}
          </p>
          <button type="button" className={button} onClick={() => void quote.refetch()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          <header className={panel + " flex flex-wrap items-start justify-between gap-4"}>
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                {record.number && (
                  <span className="font-semibold text-emerald-800">{record.number}</span>
                )}
                <span
                  className={`rounded-full px-2.5 py-1 text-xs font-medium ${statusStyle[record.status]}`}
                >
                  {readOnly ? `Version ${revision}` : quoteStatuses[record.status]}
                </span>
                {record.is_expired && record.status !== "responded" && (
                  <span className="rounded-full bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-800">
                    Expired
                  </span>
                )}
              </div>
              <h1 className={heading + " wrap-break-word"}>{record.title}</h1>
            </div>
            {readOnly ? (
              <Link to={`/quotes/drafts/${quoteId}`} className={button}>
                Open quote
              </Link>
            ) : (
              <div className="flex flex-wrap gap-2">
                {record.status !== "draft" && (
                  <button
                    type="button"
                    className={button}
                    aria-expanded={showEmail}
                    onClick={() => setShowEmail((open) => !open)}
                  >
                    {showEmail ? "Close email form" : "Email quotation"}
                  </button>
                )}
                {record.status !== "draft" && (
                  <button
                    type="button"
                    className={button}
                    disabled={pdf.isPending}
                    onClick={() => pdf.mutate("quotation")}
                  >
                    <Download size={16} aria-hidden="true" />
                    {pdf.isPending && pdf.variables === "quotation"
                      ? "Preparing PDF…"
                      : "Download quotation PDF"}
                  </button>
                )}
                {record.status === "draft" && (
                  <button
                    type="button"
                    className={primary}
                    disabled={statusAction.isPending || !record.can_issue}
                    onClick={() => {
                      if (
                        window.confirm(
                          "Issue this quote and freeze its selected terms, agreement, and notes?",
                        )
                      ) {
                        statusAction.mutate("issue");
                      }
                    }}
                  >
                    {statusAction.isPending ? "Issuing…" : "Issue quote"}
                  </button>
                )}
                {record.status === "issued" && (
                  <button
                    type="button"
                    className={primary}
                    disabled={statusAction.isPending || !record.can_mark_sent}
                    onClick={() => statusAction.mutate("sent")}
                  >
                    {statusAction.isPending ? "Recording…" : "Mark as sent to customer"}
                  </button>
                )}
                {record.status === "sent" && (
                  <button
                    type="button"
                    className={primary}
                    disabled={statusAction.isPending}
                    onClick={() => statusAction.mutate("responded")}
                  >
                    {statusAction.isPending ? "Recording…" : "Mark response received"}
                  </button>
                )}
              </div>
            )}
            {record.status === "draft" && !record.can_issue && (
              <p className="basis-full text-sm text-slate-600">
                {record.approval_required && record.approval_status !== "approved"
                  ? "Internal approval is required before this quote can be issued."
                  : "A draft can be issued between its quote date and expiry date."}
              </p>
            )}
            {record.status === "issued" && !record.can_mark_sent && (
              <p className="basis-full text-sm text-slate-600">
                Only unexpired quotes can be marked as sent.
              </p>
            )}
            {statusAction.error && (
              <p role="alert" className="basis-full text-sm text-rose-700">
                {statusAction.error.message}
              </p>
            )}
            {pdf.error && pdf.variables === "quotation" && (
              <p role="alert" className="basis-full text-sm text-rose-700">
                {pdf.error.message}
              </p>
            )}
          </header>
          {showEmail && record.status !== "draft" && <QuoteEmailPanel quoteId={record.id} />}

          <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(19rem,23rem)]">
            <div className="min-w-0 space-y-4">
              <QuoteOverview quote={record} />
              <QuoteLineItems pricing={record.pricing} />
            </div>
            <aside className="min-w-0 space-y-4 xl:col-start-2 xl:row-span-2 xl:row-start-1">
              {record.pricing ? (
                <QuotePricingBreakdown pricing={record.pricing} showLineItems={false} />
              ) : (
                <QuoteSection title="Quote total">
                  <p className="text-xl font-semibold tabular-nums">
                    {formatQuoteMoney(record.currency, record.total)}
                  </p>
                </QuoteSection>
              )}
              {!readOnly && <QuoteActivityPanel key={record.id} quoteId={record.id} />}
              {!readOnly && (record.status === "draft" || record.approval_status) && (
                <QuoteApprovalPanel quote={record} />
              )}
            </aside>
            <div className="min-w-0 space-y-4 xl:col-start-1">
              <QuoteTerms quote={record} />
              <QuoteSection title="Saved notes">
                {record.notes.length === 0 && (
                  <p className="text-slate-600">No saved notes selected.</p>
                )}
                {record.notes.map((note) => (
                  <details key={note.id}>
                    <summary className="cursor-pointer font-medium text-emerald-800">
                      {note.title} · {noteAudiences[note.visibility]}
                    </summary>
                    <p className="mt-2 wrap-break-word whitespace-pre-wrap text-slate-600">
                      {note.content}
                    </p>
                  </details>
                ))}
                {!readOnly &&
                  record.status !== "draft" &&
                  record.notes.some((note) => note.visibility === "customer") && (
                    <button
                      type="button"
                      className={button}
                      disabled={pdf.isPending}
                      onClick={() => pdf.mutate("notes")}
                    >
                      <Download size={16} aria-hidden="true" />
                      {pdf.isPending && pdf.variables === "notes"
                        ? "Preparing PDF…"
                        : "Download customer notes PDF"}
                    </button>
                  )}
                {pdf.error && pdf.variables === "notes" && (
                  <p role="alert" className="text-rose-700">
                    {pdf.error.message}
                  </p>
                )}
              </QuoteSection>
              {record.extra_fields.length > 0 && (
                <QuoteSection title="Extra fields">
                  <dl className="grid gap-4 sm:grid-cols-2">
                    {record.extra_fields.map(({ id, label, value }) => (
                      <QuoteFact key={id} label={label}>
                        {displayExtraField(value)}
                      </QuoteFact>
                    ))}
                  </dl>
                </QuoteSection>
              )}
              {!readOnly && (
                <QuoteRecipientsPanel
                  key={record.id}
                  quoteId={record.id}
                  companyId={record.company_id}
                />
              )}
              {!readOnly && record.status !== "draft" && (
                <QuotePortalLinks quoteId={record.id} quoteExpiry={record.expiry_date} />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function QuoteSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={panel + " space-y-3 text-sm"}>
      <h2 className="text-base font-semibold text-slate-900">{title}</h2>
      {children}
    </section>
  );
}

function QuoteFact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-slate-600">{label}</dt>
      <dd className="mt-1 wrap-break-word whitespace-pre-wrap font-medium text-slate-800">
        {children}
      </dd>
    </div>
  );
}

function recordLink(path: string, name: string) {
  return (
    <Link className="font-semibold text-emerald-800 hover:underline" to={path}>
      {name}
    </Link>
  );
}

function QuoteOverview({ quote }: { quote: QuoteDraft }) {
  return (
    <QuoteSection title="Quote overview">
      <dl className="grid gap-4 sm:grid-cols-2">
        <QuoteFact label="Company">
          {recordLink(`/companies/${quote.company_id}`, quote.company_name)}
        </QuoteFact>
        <QuoteFact label="Owner">{quote.owner_name}</QuoteFact>
        <QuoteFact label="Primary contact">
          {quote.contact_id && quote.contact_name
            ? recordLink(`/contacts/${quote.contact_id}`, quote.contact_name)
            : "None"}
        </QuoteFact>
        <QuoteFact label="Deal">
          {quote.deal_id && quote.deal_name
            ? recordLink(`/deals/${quote.deal_id}`, quote.deal_name)
            : "None"}
        </QuoteFact>
        <QuoteFact label="Quote date">
          <time dateTime={quote.quote_date}>{quote.quote_date}</time>
        </QuoteFact>
        <QuoteFact label="Expiry date">
          <time dateTime={quote.expiry_date}>{quote.expiry_date}</time>
        </QuoteFact>
        <QuoteFact label="Quotation type">{quoteKinds[quote.kind]}</QuoteFact>
        <QuoteFact label="Template">{quote.template_name ?? "None"}</QuoteFact>
        {!quote.number && <QuoteFact label="Quote number">Assigned on issue</QuoteFact>}
        {quote.source_number && (
          <QuoteFact label="Source quote number">{quote.source_number}</QuoteFact>
        )}
        <QuoteFact label="Bank account">
          {quote.bank_account
            ? `${quote.bank_account.bank} · •••• ${quote.bank_account.account_last_four}`
            : "None selected"}
        </QuoteFact>
        <QuoteFact label="Company MSA">
          {quote.agreement
            ? `${quote.agreement.name} · Version ${quote.agreement.version}`
            : "None"}
        </QuoteFact>
      </dl>
    </QuoteSection>
  );
}

function QuoteLineItems({ pricing }: { pricing: QuotePricing | null }) {
  return (
    <QuoteSection title="Line items">
      {!pricing?.line_items.length ? (
        <p className="text-slate-600">No line items recorded.</p>
      ) : (
        <div className="overflow-x-auto">
          <table aria-label="Quote line items" className="w-full min-w-[410px] text-left text-sm">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600">
              <tr>
                <th scope="col" className="px-3 py-2">
                  Product or service
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Quantity
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Unit price
                </th>
                <th scope="col" className="px-3 py-2 text-right">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {pricing.line_items.map((item, index) => (
                <tr key={index}>
                  <th
                    scope="row"
                    className="wrap-break-word px-3 py-3 text-left font-medium text-slate-800"
                  >
                    {item.description}
                  </th>
                  <td className="px-3 py-3 text-right tabular-nums">{item.quantity}</td>
                  <td className="px-3 py-3 text-right whitespace-nowrap tabular-nums">
                    {formatQuoteMoney(pricing.currency, item.unit_price)}
                  </td>
                  <td className="px-3 py-3 text-right font-medium whitespace-nowrap tabular-nums">
                    {formatQuoteMoney(pricing.currency, item.amount)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </QuoteSection>
  );
}

function QuoteTerms({ quote }: { quote: QuoteDraft }) {
  return (
    <QuoteSection title="Terms & conditions">
      {quote.terms.length === 0 && !quote.imported_terms && (
        <p className="text-slate-600">No reusable terms selected.</p>
      )}
      {quote.imported_terms && (
        <p className="wrap-break-word whitespace-pre-wrap text-slate-700">{quote.imported_terms}</p>
      )}
      {quote.terms.map((term) => (
        <details key={term.id}>
          <summary className="cursor-pointer font-medium text-emerald-800">{term.name}</summary>
          <dl className="mt-2 space-y-2">
            {(Object.keys(termFields) as TermField[])
              .filter((key) => term[key])
              .map((key) => (
                <QuoteFact key={key} label={termFields[key]}>
                  {term[key]}
                </QuoteFact>
              ))}
          </dl>
        </details>
      ))}
    </QuoteSection>
  );
}

function displayExtraField(value: ExtraFieldValue) {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return value ?? "—";
}
