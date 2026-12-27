import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import {
  chargeKinds,
  listCharges,
  pricingRules,
  saveCharge,
  setChargeActive,
  type Charge,
  type ChargeInput,
  type ChargeKind,
} from "../api/quoteCharges";
import { useAuth } from "../auth/AuthProvider";

const panel = "rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const field =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus-visible:outline-emerald-700";
const button =
  "inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const queryKey = ["quote-charges"];

export function QuoteDocumentChargesPage() {
  const { user } = useAuth();
  return (
    <div className="space-y-4">
      <Link
        to="/quotes"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
      </Link>
      <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
        Document charges
      </h1>
      {user?.role === "lead" ? (
        <ChargesManager />
      ) : (
        <p className={panel + " text-sm text-slate-600"}>
          Only team leads can manage document charges. Active charges are available when creating a
          quote.
        </p>
      )}
    </div>
  );
}

function ChargesManager() {
  const [editing, setEditing] = useState<Charge | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey, queryFn: ({ signal }) => listCharges(signal) });
  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const toggle = useMutation({
    mutationFn: (charge: Charge) => setChargeActive(charge.id, !charge.active),
    onSuccess: async (charge) => {
      if (editing && editing !== "new" && editing.id === charge.id) setEditing(null);
      setNotice(charge.active ? "Charge activated." : "Charge deactivated.");
      await refresh();
    },
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-xl text-sm text-slate-600">{pricingRules}</p>
        <button type="button" className={primary} onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden="true" /> New charge
        </button>
      </div>
      {editing && (
        <ChargeEditor
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            setNotice("Charge saved.");
            await refresh();
          }}
        />
      )}
      {notice && (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {(query.error || toggle.error) && (
        <p role="alert" className="text-sm text-rose-700">
          {(query.error ?? toggle.error)?.message}
        </p>
      )}
      {query.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading charges…
        </p>
      )}
      {query.data?.length === 0 && (
        <p className={panel + " text-sm text-slate-600"}>No charges yet.</p>
      )}
      {query.data?.map((charge) => (
        <article
          key={charge.id}
          className={panel + " flex flex-wrap items-center justify-between gap-3"}
        >
          <div className="min-w-0">
            <h2 className="wrap-break-word font-semibold">{charge.name}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {chargeKinds[charge.kind]} ·{" "}
              {charge.method === "percentage"
                ? `${charge.value}%`
                : `${charge.currency} ${charge.value}`}{" "}
              · {charge.mandatory ? "Mandatory" : "Optional"} ·{" "}
              {charge.active ? "Active" : "Inactive"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={button}
              aria-label={`Edit ${charge.name}`}
              onClick={() => setEditing(charge)}
            >
              Edit
            </button>
            <button
              type="button"
              className={button}
              disabled={toggle.isPending}
              aria-label={`${charge.active ? "Deactivate" : "Activate"} ${charge.name}`}
              onClick={() => {
                setNotice("");
                toggle.mutate(charge);
              }}
            >
              {charge.active ? "Deactivate" : "Activate"}
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

function ChargeEditor({
  initial,
  onClose,
  onSaved,
}: {
  initial?: Charge;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<ChargeInput>(() =>
    initial
      ? {
          name: initial.name,
          kind: initial.kind,
          method: initial.method,
          value: initial.value,
          currency: initial.currency,
          mandatory: initial.mandatory,
        }
      : {
          name: "",
          kind: "service",
          method: "fixed",
          value: "",
          currency: "USD",
          mandatory: false,
        },
  );
  const save = useMutation({
    mutationFn: () => saveCharge(values, initial?.id),
    onSuccess: onSaved,
  });
  function change(patch: Partial<ChargeInput>) {
    setValues((current) => ({ ...current, ...patch }));
  }
  return (
    <form
      className={panel + " space-y-4"}
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <h2 className="font-semibold">{initial ? "Edit charge" : "New charge"}</h2>
      <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm font-medium">
          Charge name
          <input
            className={field}
            required
            maxLength={160}
            value={values.name}
            onChange={(event) => change({ name: event.target.value })}
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          Type
          <select
            className={field}
            value={values.kind}
            onChange={(event) => change({ kind: event.target.value as ChargeKind })}
          >
            {Object.entries(chargeKinds).map(([kind, title]) => (
              <option key={kind} value={kind}>
                {title}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 text-sm font-medium">
          Calculation
          <select
            className={field}
            value={values.method}
            onChange={(event) =>
              change({ method: event.target.value === "percentage" ? "percentage" : "fixed" })
            }
          >
            <option value="fixed">Fixed amount</option>
            <option value="percentage">Percentage</option>
          </select>
        </label>
        <label className="block space-y-1 text-sm font-medium">
          {values.method === "percentage" ? "Percentage rate" : "Fixed amount"}
          <input
            className={field}
            type="number"
            required
            min="0.01"
            max={values.method === "percentage" ? "100" : "999999999"}
            step="0.01"
            value={values.value}
            onChange={(event) => change({ value: event.target.value })}
          />
        </label>
        {values.method === "fixed" && (
          <label className="block space-y-1 text-sm font-medium">
            Currency code
            <input
              className={field}
              required
              pattern="[A-Z]{3}"
              maxLength={3}
              value={values.currency}
              onChange={(event) => change({ currency: event.target.value.toUpperCase() })}
            />
          </label>
        )}
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="size-4 accent-emerald-700"
            checked={values.mandatory}
            onChange={(event) => change({ mandatory: event.target.checked })}
          />{" "}
          Mandatory on eligible quotes
        </label>
      </fieldset>
      {save.error && (
        <p role="alert" className="text-sm text-rose-700">
          {save.error.message}
        </p>
      )}
      <div className="flex gap-2">
        <button className={primary} disabled={save.isPending}>
          Save charge
        </button>
        <button type="button" className={button} disabled={save.isPending} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
