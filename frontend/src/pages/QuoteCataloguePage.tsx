import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Search } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import {
  catalogueKinds,
  catalogueQueryKey,
  listCatalogue,
  saveCatalogueItem,
  setCatalogueItemActive,
  type CatalogueItem,
  type CatalogueItemInput,
  type CatalogueKind,
} from "../api/quoteCatalogue";
import { useAuth } from "../auth/AuthProvider";

const pageSize = 25;
const panel = "rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5";
const field =
  "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10";
const button =
  "inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const emptyItem: CatalogueItemInput = {
  name: "",
  kind: "product",
  sku: null,
  description: "",
  unit: "",
  currency: "USD",
  unit_price: "",
};

export function QuoteCataloguePage() {
  const { user } = useAuth();
  const canManage = user?.role === "lead";
  const queryClient = useQueryClient();
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<CatalogueKind | "">("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<CatalogueItem | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const filters = {
    q: search.trim(),
    kind: kind || undefined,
    active: canManage && status ? status === "active" : undefined,
    offset: page * pageSize,
    limit: pageSize,
  };
  const catalogue = useQuery({
    queryKey: [...catalogueQueryKey, filters],
    queryFn: ({ signal }) => listCatalogue(filters, signal),
  });
  const toggle = useMutation({
    mutationFn: (item: CatalogueItem) => setCatalogueItemActive(item.id, !item.active),
    onSuccess: async (item) => {
      setNotice(item.active ? "Item activated." : "Item deactivated.");
      await queryClient.invalidateQueries({ queryKey: catalogueQueryKey });
    },
  });
  const total = catalogue.data?.total ?? 0;

  function edit(item: CatalogueItem | "new") {
    setNotice("");
    toggle.reset();
    setEditing(item);
  }

  return (
    <div className="space-y-5">
      <Link
        to="/quotes"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
      </Link>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
          Product and service catalogue
        </h1>
        {canManage && (
          <button
            type="button"
            className={primary}
            disabled={Boolean(editing) || toggle.isPending}
            onClick={() => edit("new")}
          >
            <Plus size={16} aria-hidden="true" /> Add item
          </button>
        )}
      </header>

      {canManage && editing && (
        <CatalogueEditor
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            setNotice("Catalogue item saved.");
            await queryClient.invalidateQueries({ queryKey: catalogueQueryKey });
          }}
        />
      )}

      <div className={panel + " flex flex-wrap items-end gap-3"}>
        <label className="min-w-48 flex-1 space-y-1 sm:max-w-sm">
          <span className="block text-sm font-medium">Search catalogue</span>
          <div className="relative">
            <Search
              size={16}
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-slate-400"
            />
            <input
              type="search"
              maxLength={200}
              className={field + " pl-9"}
              placeholder="Name, SKU, or description"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(0);
              }}
            />
          </div>
        </label>
        <label className="w-40 space-y-1">
          <span className="block text-sm font-medium">Type</span>
          <select
            className={field}
            value={kind}
            onChange={(event) => {
              setKind(event.target.value as CatalogueKind | "");
              setPage(0);
            }}
          >
            <option value="">All types</option>
            {Object.entries(catalogueKinds).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {canManage && (
          <label className="w-40 space-y-1">
            <span className="block text-sm font-medium">Status</span>
            <select
              className={field}
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(0);
              }}
            >
              <option value="">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </label>
        )}
      </div>

      {notice && (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {toggle.error && (
        <p role="alert" className="text-sm text-rose-700">
          {toggle.error.message}
        </p>
      )}
      <section
        aria-label="Catalogue items"
        className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white"
      >
        {catalogue.isPending ? (
          <p role="status" className="p-8 text-center text-sm text-slate-500">
            Loading catalogue…
          </p>
        ) : catalogue.isError ? (
          <div className="space-y-2 p-8 text-center text-sm">
            <p role="alert" className="text-rose-700">
              {catalogue.error.message}
            </p>
            <button type="button" className={button} onClick={() => void catalogue.refetch()}>
              Try again
            </button>
          </div>
        ) : catalogue.data.items.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            {search.trim() || kind || status ? "No matching items." : "No catalogue items yet."}
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[650px] text-left text-sm">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-xs font-semibold text-slate-600">
                <tr>
                  <th scope="col" className="px-5 py-3">
                    Item
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Type
                  </th>
                  <th scope="col" className="px-4 py-3">
                    SKU
                  </th>
                  <th scope="col" className="px-4 py-3">
                    Unit
                  </th>
                  <th scope="col" className="px-4 py-3 text-right">
                    Unit price
                  </th>
                  {canManage && (
                    <th scope="col" className="px-4 py-3">
                      Status
                    </th>
                  )}
                  {canManage && (
                    <th scope="col" className="px-5 py-3 text-right">
                      Actions
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {catalogue.data.items.map((item) => (
                  <tr key={item.id} className="text-slate-600 hover:bg-emerald-50/30">
                    <th scope="row" className="max-w-80 px-5 py-3.5 text-left font-normal">
                      <span className="wrap-break-word font-semibold text-slate-900">
                        {item.name}
                      </span>
                      {item.description && (
                        <p className="mt-1 wrap-break-word whitespace-pre-wrap text-xs text-slate-600">
                          {item.description}
                        </p>
                      )}
                    </th>
                    <td className="px-4 py-3.5">{catalogueKinds[item.kind]}</td>
                    <td className="px-4 py-3.5">{item.sku ?? "—"}</td>
                    <td className="px-4 py-3.5">{item.unit || "—"}</td>
                    <td className="px-4 py-3.5 text-right whitespace-nowrap tabular-nums">
                      {item.currency} {item.unit_price}
                    </td>
                    {canManage && (
                      <td className="px-4 py-3.5">
                        <span
                          className={`rounded-full px-2 py-1 text-xs font-medium ${item.active ? "bg-emerald-50 text-emerald-800" : "bg-slate-100 text-slate-700"}`}
                        >
                          {item.active ? "Active" : "Inactive"}
                        </span>
                      </td>
                    )}
                    {canManage && (
                      <td className="px-5 py-3.5">
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            className={button}
                            aria-label={`Edit ${item.name}`}
                            disabled={Boolean(editing) || toggle.isPending}
                            onClick={() => edit(item)}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            className={button}
                            aria-label={`${item.active ? "Deactivate" : "Activate"} ${item.name}`}
                            disabled={Boolean(editing) || toggle.isPending}
                            onClick={() => {
                              setNotice("");
                              toggle.mutate(item);
                            }}
                          >
                            {item.active ? "Deactivate" : "Activate"}
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {catalogue.data && (catalogue.data.items.length > 0 || page > 0) && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3">
            <p role="status" className="text-xs text-slate-500">
              {catalogue.data.items.length
                ? `${filters.offset + 1}–${filters.offset + catalogue.data.items.length} of ${total}`
                : `Page ${page + 1}`}
            </p>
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
                disabled={filters.offset + pageSize >= total}
                onClick={() => setPage(page + 1)}
              >
                Next
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function CatalogueEditor({
  initial,
  onClose,
  onSaved,
}: {
  initial?: CatalogueItem;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<CatalogueItemInput>(() =>
    initial
      ? {
          name: initial.name,
          kind: initial.kind,
          sku: initial.sku,
          description: initial.description,
          unit: initial.unit,
          currency: initial.currency,
          unit_price: initial.unit_price,
        }
      : emptyItem,
  );
  const save = useMutation({
    mutationFn: () => saveCatalogueItem(values, initial?.id),
    onSuccess: onSaved,
  });
  function change(patch: Partial<CatalogueItemInput>) {
    setValues((current) => ({ ...current, ...patch }));
    save.reset();
  }

  return (
    <form
      className={panel + " space-y-3"}
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <h2 className="text-base font-semibold">
        {initial ? "Edit catalogue item" : "Add catalogue item"}
      </h2>
      <fieldset
        disabled={save.isPending}
        className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3"
      >
        <label className="space-y-1">
          <span>Name</span>
          <input
            className={field}
            required
            maxLength={200}
            value={values.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
        <label className="space-y-1">
          <span>Type</span>
          <select
            className={field}
            value={values.kind}
            onChange={(event) => change({ kind: event.target.value as CatalogueKind })}
          >
            {Object.entries(catalogueKinds).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1">
          <span>SKU (optional)</span>
          <input
            className={field}
            maxLength={32}
            value={values.sku ?? ""}
            onChange={(event) => change({ sku: event.target.value || null })}
          />
        </label>
        <label className="space-y-1">
          <span>Unit (optional)</span>
          <input
            className={field}
            maxLength={40}
            placeholder="e.g. hour or each"
            value={values.unit}
            onChange={(event) => change({ unit: event.target.value })}
          />
        </label>
        <label className="space-y-1">
          <span>Currency code</span>
          <input
            className={field}
            required
            pattern="[A-Z]{3}"
            maxLength={3}
            value={values.currency}
            onChange={(event) => change({ currency: event.target.value.toUpperCase() })}
          />
        </label>
        <label className="space-y-1">
          <span>Unit price</span>
          <input
            className={field}
            required
            type="number"
            min="0"
            max="999999999"
            step="0.01"
            value={values.unit_price}
            onChange={(event) => change({ unit_price: event.target.value })}
          />
        </label>
        <label className="space-y-1 sm:col-span-2 lg:col-span-3">
          <span>Description (optional)</span>
          <textarea
            className={field + " h-auto py-2"}
            rows={3}
            maxLength={1000}
            value={values.description}
            onChange={(event) => change({ description: event.target.value })}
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
          {save.isPending ? "Saving…" : "Save item"}
        </button>
        <button type="button" className={button} disabled={save.isPending} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
