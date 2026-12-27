import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import {
  fetchQuoteSeries,
  previewQuoteSeries,
  saveQuoteSeries,
  type QuoteSeriesConfiguration,
  type QuoteSeriesSettings,
} from "../api/quoteSeries";
import { useAuth } from "../auth/AuthProvider";

const settingsKey = ["quote-document-series"];
const panel = "rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const field =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-emerald-700";
const numericFields = [
  ["starting_number", "Starting number", 999_999_999],
  ["increment", "Sequence increment", 1_000_000],
  ["padding", "Minimum sequence digits", 12],
] as const;

export function QuoteDocumentSeriesPage() {
  const { user } = useAuth();
  return (
    <div className="max-w-2xl space-y-4">
      <Link
        to="/quotes"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
      </Link>
      <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
        Document series
      </h1>
      {user?.role === "lead" ? (
        <DocumentSeriesSettings />
      ) : (
        <p className={panel + " text-sm text-slate-600"}>
          Only team leads can manage quotation numbering.
        </p>
      )}
    </div>
  );
}

function DocumentSeriesSettings() {
  const config = useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => fetchQuoteSeries(signal),
  });
  if (config.isPending) return <p role="status">Loading document series…</p>;
  if (config.isError)
    return (
      <p role="alert" className="text-sm text-rose-700">
        {config.error.message}
      </p>
    );
  return <DocumentSeriesForm configuration={config.data} />;
}

function DocumentSeriesForm({ configuration }: { configuration: QuoteSeriesConfiguration }) {
  const [edits, setEdits] = useState<QuoteSeriesSettings | null>(null);
  const values = edits ?? configuration.settings;
  const queryClient = useQueryClient();
  const preview = useMutation({ mutationFn: previewQuoteSeries });
  const save = useMutation({
    mutationFn: saveQuoteSeries,
    onSuccess: (result) => {
      preview.reset();
      queryClient.setQueryData(settingsKey, result);
      setEdits(null);
    },
  });
  const pending = preview.isPending || save.isPending;
  const result = preview.data ?? (!edits ? configuration : null);

  function change(patch: Partial<QuoteSeriesSettings>) {
    setEdits({ ...values, ...patch });
    preview.reset();
    save.reset();
  }

  function setYearBased(enabled: boolean) {
    const pattern = values.number_format;
    const numberFormat = enabled
      ? pattern.includes("{year}")
        ? pattern
        : pattern.replace("{number}", "{year}-{number}")
      : pattern.replace(/[._/-]\{year\}|\{year\}[._/-]?/, "");
    change({ year_based: enabled, number_format: numberFormat });
  }

  return (
    <form
      className={panel + " space-y-4"}
      onSubmit={(event) => {
        event.preventDefault();
        if (pending) return;
        if ((event.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "preview") {
          preview.mutate(values);
        } else {
          save.mutate(values);
        }
      }}
    >
      <fieldset disabled={pending} className="space-y-4 text-sm">
        <label className="block space-y-1">
          <span>Quote number prefix</span>
          <input
            className={field + " block max-w-48"}
            required
            maxLength={20}
            pattern="[A-Za-z0-9]+"
            value={values.prefix}
            onChange={(event) => change({ prefix: event.target.value })}
          />
        </label>
        <div className="space-y-1">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className="size-4 accent-emerald-700"
              checked={values.year_based}
              onChange={(event) => setYearBased(event.target.checked)}
              aria-describedby="series-year-help"
            />
            Restart numbering each year
          </label>
          <p id="series-year-help" className="text-slate-600">
            Uses the UTC year when a quote is created. Turning this off uses one continuous sequence
            for the prefix.
          </p>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          {numericFields.map(([key, label, max]) => (
            <label key={key} className="block space-y-1">
              <span>{label}</span>
              <input
                className={field}
                type="number"
                required
                min={1}
                max={max}
                value={Number.isNaN(values[key]) ? "" : values[key]}
                onChange={(event) => change({ [key]: event.target.valueAsNumber })}
              />
            </label>
          ))}
        </div>
        <p className="text-slate-600">
          Each prefix and period keeps its place in the sequence. Set the starting number above the
          current position to skip ahead.
        </p>
        <label className="block space-y-1">
          <span>Number format</span>
          <input
            className={field + " font-mono"}
            required
            maxLength={80}
            aria-describedby="series-format-help"
            value={values.number_format}
            onChange={(event) => change({ number_format: event.target.value })}
          />
        </label>
        <p id="series-format-help" className="text-slate-600">
          Use <code>{"{prefix}"}</code> and <code>{"{number}"}</code> once each. Include{" "}
          <code>{"{year}"}</code> when yearly numbering is on.
        </p>
      </fieldset>
      <div aria-live="polite" className="space-y-1 rounded-xl bg-slate-50 p-3 text-sm">
        <p className="font-semibold text-slate-800">Next available number</p>
        {result?.next_quote_number ? (
          <p className="wrap-break-word font-mono text-emerald-900">{result.next_quote_number}</p>
        ) : (
          <p className="text-slate-600">
            {result ? "The sequence is exhausted." : "Preview the number for these settings."}
          </p>
        )}
        {result?.next_quote_number && (
          <p className="text-slate-600">Creating a quote reserves its number.</p>
        )}
      </div>
      {(save.error || preview.error) && (
        <p role="alert" className="text-sm text-rose-700">
          {(save.error ?? preview.error)?.message}
        </p>
      )}
      {save.isSuccess && (
        <p role="status" className="text-sm text-emerald-800">
          Document series saved.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={pending}
          className="min-h-10 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50"
        >
          {save.isPending ? "Saving…" : "Save settings"}
        </button>
        <button
          type="submit"
          value="preview"
          disabled={pending}
          className="min-h-10 rounded-xl border border-slate-200 bg-white px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
        >
          {preview.isPending ? "Previewing…" : "Preview number"}
        </button>
      </div>
    </form>
  );
}
