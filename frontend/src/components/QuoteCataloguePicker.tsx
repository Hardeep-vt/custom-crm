import { useQuery } from "@tanstack/react-query";
import { useState } from "react";

import {
  catalogueKinds,
  catalogueQueryKey,
  listCatalogue,
  type CatalogueItem,
} from "../api/quoteCatalogue";
import type { QuoteKind } from "../api/quoteTemplates";

const pageSize = 10;
const button =
  "min-h-8 rounded-lg border border-slate-200 bg-white px-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50";

export function QuoteCataloguePicker({
  currency,
  kind,
  onSelect,
}: {
  currency: string;
  kind: QuoteKind;
  onSelect: (item: CatalogueItem) => void;
}) {
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const filters = {
    currency,
    kind: kind === "mixed" ? undefined : kind,
    q: search.trim(),
    active: true,
    offset: page * pageSize,
    limit: pageSize,
  };
  const catalogue = useQuery({
    queryKey: [...catalogueQueryKey, filters],
    queryFn: ({ signal }) => listCatalogue(filters, signal),
    staleTime: 0,
  });

  return (
    <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-sm">
      <label className="block space-y-1">
        <span className="font-medium">Search active catalogue items in {currency}</span>
        <input
          type="search"
          maxLength={200}
          placeholder="Name, SKU, or description"
          className="block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 focus-visible:outline-emerald-700"
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            setPage(0);
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
          }}
        />
      </label>
      {catalogue.isPending && (
        <p role="status" className="text-slate-600">
          Loading catalogue…
        </p>
      )}
      {catalogue.error && (
        <p role="alert" className="text-rose-700">
          {catalogue.error.message}
        </p>
      )}
      {catalogue.data?.items.length === 0 && (
        <p className="text-slate-600">No matching catalogue items.</p>
      )}
      {catalogue.data && catalogue.data.items.length > 0 && (
        <ul className="divide-y divide-slate-200">
          {catalogue.data.items.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-2 py-2">
              <div className="min-w-0">
                <p className="wrap-break-word font-medium text-slate-800">{item.name}</p>
                <p className="wrap-break-word text-xs text-slate-600">
                  {catalogueKinds[item.kind]} · {item.sku && `${item.sku} · `}
                  {item.currency} {item.unit_price}
                  {item.unit && ` / ${item.unit}`}
                </p>
              </div>
              <button
                type="button"
                className={button}
                aria-label={`Add ${item.name}`}
                onClick={() => onSelect(item)}
              >
                Add
              </button>
            </li>
          ))}
        </ul>
      )}
      {catalogue.data && (page > 0 || catalogue.data.total > pageSize) && (
        <div className="flex gap-2">
          <button
            type="button"
            className={button}
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            Previous
          </button>
          <button
            type="button"
            className={button}
            disabled={filters.offset + pageSize >= catalogue.data.total}
            onClick={() => setPage(page + 1)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}
