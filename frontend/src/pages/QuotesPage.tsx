import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, FileText, Package, Plus, Search, Settings } from "lucide-react";
import { Link, useSearchParams } from "react-router";

import { listQuotes, quoteListKey, quoteStatuses, type QuoteStatus } from "../api/quoteTemplates";

const PAGE_SIZE = 25;
const MAX_PAGE = Math.floor(2_147_483_647 / PAGE_SIZE) + 1;
const panel = "rounded-2xl border border-slate-200/80 bg-white";
const input =
  "h-10 w-full rounded-xl border border-slate-200 bg-white text-sm text-slate-700 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10";
const pageButton =
  "inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 disabled:cursor-not-allowed disabled:opacity-40";
const statusStyle: Record<QuoteStatus, string> = {
  draft: "bg-slate-100 text-slate-700",
  issued: "bg-sky-50 text-sky-800",
  sent: "bg-amber-50 text-amber-900",
  responded: "bg-emerald-50 text-emerald-800",
};

export function QuotesPage() {
  const [params, setParams] = useSearchParams();
  const search = (params.get("q") ?? "").slice(0, 200);
  const statusParam = params.get("status") ?? "";
  const status = Object.hasOwn(quoteStatuses, statusParam) ? (statusParam as QuoteStatus) : "";
  const requestedPage = Number(params.get("page"));
  const page =
    Number.isInteger(requestedPage) && requestedPage > 0 && requestedPage <= MAX_PAGE
      ? requestedPage
      : 1;
  const filters = {
    q: search.trim(),
    status,
    offset: (page - 1) * PAGE_SIZE,
    limit: PAGE_SIZE,
  } as const;
  const quotes = useQuery({
    queryKey: [...quoteListKey, filters],
    queryFn: ({ signal }) => listQuotes(filters, signal),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });

  function updateFilters(key: "q" | "status", value: string) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    next.delete("page");
    setParams(next, { replace: true });
  }

  function goToPage(nextPage: number) {
    const next = new URLSearchParams(params);
    if (nextPage > 1) next.set("page", String(nextPage));
    else next.delete("page");
    setParams(next);
  }

  const hasFilters = Boolean(filters.q || status);

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
          Quotes
        </h1>
        <div className="flex flex-wrap gap-2">
          <Link
            to="/quotes/catalogue"
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Package size={16} aria-hidden="true" /> Catalogue
          </Link>
          <Link
            to="/quotes/settings"
            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Settings size={16} aria-hidden="true" /> Settings
          </Link>
          <Link
            to="/quotes/new"
            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e]"
          >
            <Plus size={16} aria-hidden="true" /> Create quote
          </Link>
        </div>
      </header>

      <div className={panel + " grid gap-3 p-4 sm:grid-cols-[minmax(0,22rem)_12rem]"}>
        <label className="relative block">
          <span className="sr-only">Search quotes</span>
          <Search
            size={16}
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400"
          />
          <input
            type="search"
            value={search}
            maxLength={200}
            onChange={(event) => updateFilters("q", event.target.value)}
            placeholder="Search by quote number, title, or company"
            className={input + " pr-3 pl-9"}
          />
        </label>
        <label>
          <span className="sr-only">Quote status</span>
          <select
            className={input + " px-3"}
            value={status}
            onChange={(event) => updateFilters("status", event.target.value)}
          >
            <option value="">All statuses</option>
            {Object.entries(quoteStatuses).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>

      <section className={panel + " overflow-hidden"} aria-label="Quotation records">
        {quotes.isPending ? (
          <p role="status" className="p-10 text-center text-sm text-slate-500">
            Loading quotes…
          </p>
        ) : quotes.isError ? (
          <div className="p-10 text-center text-sm">
            <p role="alert" className="text-rose-700">
              {quotes.error.message}
            </p>
            <button
              type="button"
              className="mt-3 font-semibold text-emerald-800 hover:underline"
              onClick={() => void quotes.refetch()}
            >
              Try again
            </button>
          </div>
        ) : quotes.data.items.length ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[810px] text-left text-sm">
                <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <tr>
                    <th scope="col" className="px-5 py-3">
                      Quote
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Company
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Owner
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Quote date
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Expiry date
                    </th>
                    <th scope="col" className="px-5 py-3 text-right">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {quotes.data.items.map((quote) => (
                    <tr key={quote.id} className="text-slate-600 hover:bg-emerald-50/30">
                      <th scope="row" className="px-5 py-3.5 text-left font-normal">
                        <Link
                          to={`/quotes/drafts/${quote.id}`}
                          className="wrap-break-word font-semibold text-emerald-900 hover:underline"
                        >
                          {quote.title}
                        </Link>
                        {quote.number && (
                          <p className="mt-0.5 text-xs text-slate-500">{quote.number}</p>
                        )}
                      </th>
                      <td className="px-4 py-3.5">{quote.company_name}</td>
                      <td className="px-4 py-3.5">{quote.owner_name}</td>
                      <td className="px-4 py-3.5">
                        <span
                          className={`inline-block rounded-full px-2.5 py-1 text-xs font-medium whitespace-nowrap ${statusStyle[quote.status]}`}
                        >
                          {quoteStatuses[quote.status]}
                        </span>
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">{quote.quote_date}</td>
                      <td className="px-4 py-3.5 whitespace-nowrap">{quote.expiry_date}</td>
                      <td className="px-5 py-3.5 text-right font-medium whitespace-nowrap tabular-nums text-slate-800">
                        {quote.currency} {quote.total}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
              <p role="status" className="text-xs text-slate-500">
                {quotes.data.offset + 1}–{quotes.data.offset + quotes.data.items.length} of{" "}
                {quotes.data.total} {quotes.data.total === 1 ? "quote" : "quotes"}
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={pageButton}
                  disabled={page === 1}
                  onClick={() => goToPage(page - 1)}
                >
                  <ChevronLeft size={14} aria-hidden="true" /> Previous
                </button>
                <button
                  type="button"
                  className={pageButton}
                  disabled={quotes.data.offset + quotes.data.limit >= quotes.data.total}
                  onClick={() => goToPage(page + 1)}
                >
                  Next <ChevronRight size={14} aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex min-h-56 flex-col items-center justify-center gap-2 px-6 py-10 text-center">
            <span className="rounded-xl bg-emerald-50 p-2.5 text-emerald-700">
              <FileText size={20} aria-hidden="true" />
            </span>
            <h2 className="text-sm font-semibold text-slate-800">
              {page > 1
                ? "No quotes on this page"
                : hasFilters
                  ? "No matching quotes"
                  : "No quotes yet"}
            </h2>
            {page > 1 ? (
              <button
                type="button"
                className="text-sm font-semibold text-emerald-800 hover:underline"
                onClick={() => goToPage(1)}
              >
                Back to first page
              </button>
            ) : hasFilters ? (
              <button
                type="button"
                className="text-sm font-semibold text-emerald-800 hover:underline"
                onClick={() => setParams({}, { replace: true })}
              >
                Clear filters
              </button>
            ) : (
              <Link
                to="/quotes/new"
                className="text-sm font-semibold text-emerald-800 hover:underline"
              >
                Create your first quote
              </Link>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
