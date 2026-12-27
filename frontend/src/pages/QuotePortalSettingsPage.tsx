import { useQuery } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { listPortalQuotes } from "../api/quotePortal";

const pageSize = 30;
const button =
  "min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 disabled:opacity-50";

export function QuotePortalSettingsPage() {
  const [offset, setOffset] = useState(0);
  const quotes = useQuery({
    queryKey: ["quote-portal-eligible-quotes", offset],
    queryFn: ({ signal }) => listPortalQuotes(offset, signal),
  });
  return (
    <div className="max-w-3xl space-y-4">
      <Link
        to="/quotes"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
      </Link>
      <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
        Customer quotation portal
      </h1>
      {quotes.isPending && <p role="status">Loading issued quotes…</p>}
      {quotes.error && (
        <p role="alert" className="text-sm text-rose-700">
          {quotes.error.message}
        </p>
      )}
      {quotes.data && (
        <section className="space-y-3 rounded-2xl border border-slate-200/90 bg-white p-5 text-sm">
          <p className="text-slate-600">
            Open an issued quote to create or revoke links and review customer activity.
          </p>
          {quotes.data.quotes.length === 0 ? (
            <p>No issued quotes to share yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {quotes.data.quotes.map((quote) => (
                <li
                  key={quote.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-3"
                >
                  <Link
                    className="font-semibold text-emerald-800 hover:underline"
                    to={`/quotes/drafts/${quote.id}`}
                  >
                    {quote.number} · {quote.title}
                  </Link>
                  <span className="text-slate-600">Valid through {quote.expiry_date}</span>
                </li>
              ))}
            </ul>
          )}
          {(offset > 0 || quotes.data.has_more) && (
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
                disabled={!quotes.data.has_more}
                onClick={() => setOffset(offset + pageSize)}
              >
                Next
              </button>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
