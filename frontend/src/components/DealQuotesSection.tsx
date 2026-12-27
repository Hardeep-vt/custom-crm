import { Plus } from "lucide-react";
import { Link } from "react-router";

import type { DealDetail, DealQuote } from "../api/deals";
import { formatQuoteMoney } from "./QuotePricing";

const statusLabels: Record<DealQuote["status"], string> = {
  draft: "Draft",
  awaiting_approval: "Awaiting approval",
  approval_rejected: "Approval declined",
  issued: "Issued",
  sent: "Sent",
  responded: "Responded",
  accepted: "Accepted",
  rejected: "Rejected",
  revoked: "Portal access revoked",
};

const statusStyles: Record<DealQuote["status"], string> = {
  draft: "bg-slate-100 text-slate-700",
  awaiting_approval: "bg-amber-50 text-amber-900",
  approval_rejected: "bg-rose-50 text-rose-800",
  issued: "bg-sky-50 text-sky-800",
  sent: "bg-sky-50 text-sky-800",
  responded: "bg-emerald-50 text-emerald-800",
  accepted: "bg-emerald-50 text-emerald-800",
  rejected: "bg-rose-50 text-rose-800",
  revoked: "bg-slate-100 text-slate-700",
};

export function DealQuotesSection({ deal }: { deal: DealDetail }) {
  return (
    <section
      id="quotes"
      aria-labelledby="deal-quotes"
      className="scroll-mt-24 rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="deal-quotes" className="text-base font-semibold text-slate-800">
          Quotes
        </h2>
        <Link
          to={`/quotes/new?deal=${deal.id}`}
          className="inline-flex min-h-9 items-center gap-2 rounded-xl bg-[#18342d] px-3 text-sm font-semibold text-white hover:bg-[#24483e]"
        >
          <Plus size={16} aria-hidden="true" /> New quote
        </Link>
      </div>
      {deal.quotes.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 text-xs font-semibold text-slate-600">
              <tr>
                <th scope="col" className="px-2 py-2">
                  Quote
                </th>
                <th scope="col" className="px-2 py-2">
                  Version
                </th>
                <th scope="col" className="px-2 py-2">
                  Status
                </th>
                <th scope="col" className="px-2 py-2">
                  Created
                </th>
                <th scope="col" className="px-2 py-2 text-right">
                  Total
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {deal.quotes.map((quote) => {
                const path = `/quotes/drafts/${quote.id}`;
                const link = quote.revision === null ? path : `${path}?revision=${quote.revision}`;
                return (
                  <tr key={`${quote.id}-${quote.revision ?? "draft"}`}>
                    <th scope="row" className="min-w-44 px-2 py-3">
                      <Link to={link} className="font-semibold text-emerald-800 hover:underline">
                        {quote.title}
                        <span className="sr-only">
                          {quote.revision === null ? ", draft" : `, version ${quote.revision}`}
                        </span>
                      </Link>
                      {quote.number && (
                        <span className="mt-0.5 block text-xs font-normal text-slate-500">
                          {quote.number}
                        </span>
                      )}
                    </th>
                    <td className="px-2 py-3 whitespace-nowrap text-slate-600">
                      {quote.revision === null ? "—" : `Version ${quote.revision}`}
                    </td>
                    <td className="px-2 py-3">
                      <span
                        className={`inline-block rounded-full px-2 py-1 text-xs font-medium whitespace-nowrap ${statusStyles[quote.status]}`}
                      >
                        {statusLabels[quote.status]}
                      </span>
                    </td>
                    <td className="px-2 py-3 whitespace-nowrap text-slate-600">
                      <time dateTime={quote.created_at}>
                        {new Date(quote.created_at).toLocaleDateString()}
                      </time>
                    </td>
                    <td className="px-2 py-3 text-right font-medium whitespace-nowrap text-slate-800 tabular-nums">
                      {formatQuoteMoney(quote.currency, quote.total)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="mt-4 rounded-xl bg-slate-50 px-4 py-5 text-sm text-slate-600">
          No quotes to display for this deal.
        </p>
      )}
    </section>
  );
}
