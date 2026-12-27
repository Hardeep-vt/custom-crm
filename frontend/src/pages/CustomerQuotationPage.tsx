import { useMutation } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { useEffect, useState } from "react";
import { useLocation } from "react-router";

import {
  downloadCustomerQuote,
  recordCustomerDecision,
  submitCustomerComment,
  viewCustomerQuote,
  type CustomerQuote,
  type PortalDecision,
} from "../api/quotePortal";
import { downloadFile } from "../utils/downloadFile";

const panel = "space-y-3 rounded-2xl border border-slate-200 bg-white p-5 sm:p-6";
const button =
  "inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const unavailable = "This quotation link is unavailable.";

export function CustomerQuotationPage() {
  const token = useLocation().hash.slice(1);
  return (
    <main className="min-h-screen bg-[#f5f7f6] px-4 py-8 text-slate-800 sm:py-12">
      <meta name="robots" content="noindex, nofollow" />
      <meta name="referrer" content="no-referrer" />
      <div className="mx-auto max-w-3xl space-y-4">
        {/^[A-Za-z0-9_-]{43}$/.test(token) ? (
          <CustomerQuotation key={token} token={token} />
        ) : (
          <p className={panel} role="alert">
            {unavailable}
          </p>
        )}
      </div>
    </main>
  );
}

function CustomerQuotation({ token }: { token: string }) {
  const [quote, setQuote] = useState<CustomerQuote | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void viewCustomerQuote(token, controller.signal).then(setQuote, (failure: unknown) => {
      if (!controller.signal.aborted) {
        setError(failure instanceof Error ? failure.message : unavailable);
      }
    });
    return () => controller.abort();
  }, [token]);
  if (error)
    return (
      <p className={panel} role="alert">
        {error}
      </p>
    );
  if (!quote)
    return (
      <p className={panel} role="status">
        Loading quotation…
      </p>
    );
  return <QuotationContent token={token} quote={quote} />;
}

function QuotationContent({ token, quote }: { token: string; quote: CustomerQuote }) {
  const [comment, setComment] = useState("");
  const pdf = useMutation({
    mutationFn: () => downloadCustomerQuote(token),
    onSuccess: (blob) => downloadFile(blob, "quotation.pdf"),
  });
  const decision = useMutation({
    mutationFn: (selection: PortalDecision) => recordCustomerDecision(token, selection),
  });
  const sendComment = useMutation({
    mutationFn: () => submitCustomerComment(token, comment.trim()),
    onSuccess: () => setComment(""),
  });
  const response = decision.data?.decision ?? quote.decision;

  return (
    <>
      <header className={panel + " space-y-4"}>
        <p className="text-sm font-semibold text-emerald-800">Quotation {quote.number}</p>
        <h1 className="wrap-break-word text-3xl font-semibold tracking-tight text-[#14211f]">
          {quote.title}
        </h1>
        <dl className="grid gap-3 text-sm sm:grid-cols-3">
          {[
            ["Prepared for", quote.customer_name],
            ["Quote date", quote.quote_date],
            ["Valid through", quote.expiry_date],
          ].map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-slate-600">{label}</dt>
              <dd className="wrap-break-word font-medium">{value}</dd>
            </div>
          ))}
        </dl>
        <button
          type="button"
          className={button}
          disabled={pdf.isPending}
          onClick={() => pdf.mutate()}
        >
          <Download size={16} aria-hidden="true" />
          {pdf.isPending ? "Preparing PDF…" : "Download quotation PDF"}
        </button>
        {pdf.error && (
          <p role="alert" className="text-sm text-rose-700">
            {pdf.error.message}
          </p>
        )}
      </header>
      {quote.pricing && <QuotationPricing pricing={quote.pricing} />}
      {quote.terms.length > 0 && (
        <section className={panel}>
          <h2 className="text-lg font-semibold">Terms and conditions</h2>
          {quote.terms.map((term, index) => (
            <div key={index}>
              <h3 className="wrap-break-word text-sm font-semibold">{term.title}</h3>
              <p className="wrap-break-word whitespace-pre-wrap text-sm text-slate-700">
                {term.content}
              </p>
            </div>
          ))}
        </section>
      )}
      {quote.notes.length > 0 && (
        <section className={panel}>
          <h2 className="text-lg font-semibold">Notes</h2>
          {quote.notes.map((note, index) => (
            <div key={index}>
              <h3 className="wrap-break-word text-sm font-semibold">{note.title}</h3>
              <p className="wrap-break-word whitespace-pre-wrap text-sm text-slate-700">
                {note.content}
              </p>
            </div>
          ))}
        </section>
      )}
      <section className={panel}>
        <h2 className="text-lg font-semibold">Your response</h2>
        {response ? (
          <p role="status" className="text-sm font-medium text-emerald-800">
            This quotation has been {response}.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {(["accepted", "rejected"] as const).map((selection) => {
              const verb = selection === "accepted" ? "Accept" : "Reject";
              return (
                <button
                  key={selection}
                  type="button"
                  className={selection === "accepted" ? primary : button}
                  disabled={decision.isPending}
                  onClick={() => {
                    if (window.confirm(`${verb} quotation ${quote.number}?`))
                      decision.mutate(selection);
                  }}
                >
                  {verb} quotation
                </button>
              );
            })}
          </div>
        )}
        {decision.error && (
          <p role="alert" className="text-sm text-rose-700">
            {decision.error.message}
          </p>
        )}
        <form
          className="space-y-2 border-t border-slate-100 pt-3"
          onSubmit={(event) => {
            event.preventDefault();
            if (comment.trim() && !sendComment.isPending) sendComment.mutate();
          }}
        >
          <label className="block space-y-1 text-sm font-medium">
            <span>Comment</span>
            <textarea
              className="block w-full rounded-xl border border-slate-200 px-3 py-2 focus-visible:outline-emerald-700"
              rows={3}
              required
              maxLength={2000}
              value={comment}
              disabled={sendComment.isPending}
              onChange={(event) => {
                setComment(event.target.value);
                sendComment.reset();
              }}
            />
          </label>
          <button className={button} disabled={!comment.trim() || sendComment.isPending}>
            {sendComment.isPending ? "Sending…" : "Send comment"}
          </button>
          {sendComment.isSuccess && (
            <p role="status" className="text-sm text-emerald-800">
              Comment sent.
            </p>
          )}
          {sendComment.error && (
            <p role="alert" className="text-sm text-rose-700">
              {sendComment.error.message}
            </p>
          )}
        </form>
      </section>
    </>
  );
}

function QuotationPricing({ pricing }: { pricing: NonNullable<CustomerQuote["pricing"]> }) {
  const formatter = new Intl.NumberFormat(undefined, {
    style: "currency",
    currency: pricing.currency,
  });
  const money = (value: string) => formatter.format(Number(value));
  const totals = [
    ["Subtotal", pricing.subtotal],
    ...pricing.charges.map((charge) => [charge.name, charge.amount]),
    [`Tax (${pricing.tax_rate}%)`, pricing.tax_amount],
    ["Total", pricing.total],
  ];
  return (
    <section className={panel}>
      <h2 className="text-lg font-semibold">Pricing</h2>
      {pricing.line_items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-slate-200">
                <th scope="col" className="py-2">
                  Item
                </th>
                <th scope="col" className="px-2 py-2 text-right">
                  Qty
                </th>
                <th scope="col" className="px-2 py-2 text-right">
                  Unit price
                </th>
                <th scope="col" className="py-2 text-right">
                  Amount
                </th>
              </tr>
            </thead>
            <tbody>
              {pricing.line_items.map((item, index) => (
                <tr key={index} className="border-b border-slate-100">
                  <th scope="row" className="py-2 pr-2 font-medium">
                    {item.description}
                  </th>
                  <td className="px-2 py-2 text-right">{item.quantity}</td>
                  <td className="px-2 py-2 text-right">{money(item.unit_price)}</td>
                  <td className="py-2 text-right">{money(item.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <dl className="ml-auto max-w-xs space-y-2 text-sm">
        {totals.map(([label, amount], index) => (
          <div
            key={index}
            className={`flex justify-between gap-3 ${index === totals.length - 1 ? "border-t border-slate-200 pt-2 font-semibold" : ""}`}
          >
            <dt className="wrap-break-word">{label}</dt>
            <dd className="shrink-0 tabular-nums">{money(amount)}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
