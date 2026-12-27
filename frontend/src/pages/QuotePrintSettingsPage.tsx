import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FileText, ImagePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import {
  fetchQuotePrintPreview,
  fetchQuotePrintSettings,
  saveQuotePrintSettings,
  type QuotePrintSettings,
} from "../api/quotePrintSettings";
import { useAuth } from "../auth/AuthProvider";

const queryKey = ["quote-print-settings"];
const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 disabled:bg-slate-50";
const cardClass = "rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const secondaryClass =
  "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primaryClass =
  "inline-flex min-h-10 items-center justify-center rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";

const displayOptions = [
  ["show_company", "Company name and address"],
  ["show_quote_number", "Quote number"],
  ["show_quote_date", "Quote date"],
  ["show_customer", "Customer information"],
  ["show_items", "Product and service table"],
  ["show_subtotal", "Subtotal"],
  ["show_discounts", "Discounts"],
  ["show_taxes", "Taxes"],
  ["show_grand_total", "Grand total"],
  ["show_bank_details", "Bank details"],
  ["show_terms", "Terms and conditions"],
] as const;

const textFields = [
  { key: "company_address", label: "Company address", limit: 500, rows: 2 },
  { key: "header", label: "Header text", limit: 500, rows: 2 },
  { key: "footer", label: "Footer text (up to six lines)", limit: 500, rows: 2 },
  { key: "bank_details", label: "Sample bank instructions (preview only)", limit: 700, rows: 3 },
  { key: "terms", label: "Terms and conditions to print", limit: 1500, rows: 4 },
] as const;

export function QuotePrintSettingsPage() {
  const { user } = useAuth();
  const query = useQuery({
    queryKey,
    queryFn: ({ signal }) => fetchQuotePrintSettings(signal),
  });

  return (
    <div className="space-y-5">
      <header className="space-y-3">
        <Link
          to="/quotes"
          className="inline-flex items-center gap-2 text-sm font-medium text-emerald-800 hover:underline"
        >
          <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
        </Link>
        <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
          Print settings
        </h1>
      </header>
      {query.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading print settings…
        </p>
      )}
      {query.isError && !query.data && (
        <div className={cardClass}>
          <p role="alert" className="mb-3 text-sm text-rose-700">
            {query.error.message}
          </p>
          <button type="button" className={secondaryClass} onClick={() => void query.refetch()}>
            Try again
          </button>
        </div>
      )}
      {query.data && <PrintSettingsForm initial={query.data} canEdit={user?.role === "lead"} />}
    </div>
  );
}

function PrintSettingsForm({
  initial,
  canEdit,
}: {
  initial: QuotePrintSettings;
  canEdit: boolean;
}) {
  const [settings, setSettings] = useState(initial);
  const [readingLogo, setReadingLogo] = useState(false);
  const [logoError, setLogoError] = useState("");
  const [pdfUrl, setPdfUrl] = useState("");
  const [previewSettings, setPreviewSettings] = useState<QuotePrintSettings>();
  const queryClient = useQueryClient();

  const save = useMutation({
    mutationFn: saveQuotePrintSettings,
    onSuccess: (saved) => {
      setSettings(saved);
      queryClient.setQueryData(queryKey, saved);
    },
  });
  const preview = useMutation({ mutationFn: fetchQuotePrintPreview });

  useEffect(() => {
    if (!pdfUrl) return;
    return () => URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  function update<K extends keyof QuotePrintSettings>(field: K, value: QuotePrintSettings[K]) {
    setSettings((current) => ({ ...current, [field]: value }));
    save.reset();
  }

  function readLogo(file?: File) {
    if (!file) return;
    setLogoError("");
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      file.size === 0 ||
      file.size > 2 * 1024 * 1024
    ) {
      setLogoError("Choose a PNG or JPEG logo between 1 byte and 2 MB.");
      return;
    }
    setReadingLogo(true);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") update("logo", reader.result);
      setReadingLogo(false);
    };
    reader.onerror = () => {
      setLogoError("Could not read the selected logo.");
      setReadingLogo(false);
    };
    reader.readAsDataURL(file);
  }

  function generatePreview() {
    const snapshot = settings;
    preview.mutate(canEdit ? snapshot : undefined, {
      onSuccess: (blob) => {
        setPreviewSettings(snapshot);
        setPdfUrl(URL.createObjectURL(blob));
      },
    });
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      <form
        className="min-w-0 space-y-4"
        onSubmit={(event) => {
          event.preventDefault();
          if (canEdit && !save.isPending && !readingLogo) save.mutate(settings);
        }}
      >
        {!canEdit && (
          <p className="text-sm text-slate-600">Only team leads can edit print settings.</p>
        )}
        <fieldset
          disabled={!canEdit || save.isPending || readingLogo}
          className={cardClass + " min-w-0 space-y-4"}
        >
          <h2 className="font-semibold text-slate-800">Branding and page layout</h2>
          <div className="flex flex-wrap items-center gap-3">
            <div className="grid h-[72px] w-32 place-items-center rounded-xl border border-slate-200 bg-slate-50">
              {settings.logo ? (
                <img
                  src={settings.logo}
                  alt="Company logo preview"
                  className="max-h-16 max-w-28 object-contain"
                  onError={() =>
                    setLogoError("This image could not be displayed. Choose a different logo.")
                  }
                />
              ) : (
                <ImagePlus size={20} aria-hidden="true" className="text-slate-400" />
              )}
            </div>
            {canEdit && (
              <div className="min-w-0 flex-1 space-y-1">
                <label className="block space-y-1 text-sm font-medium text-slate-700">
                  <span>Company logo</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    aria-describedby="print-logo-help"
                    className={inputClass + " file:mr-2 file:font-semibold file:text-emerald-800"}
                    onChange={(event) => {
                      const selected = event.target.files?.[0];
                      event.target.value = "";
                      readLogo(selected);
                    }}
                  />
                </label>
                <p id="print-logo-help" className="text-xs text-slate-500">
                  PNG or JPEG, up to 2 MB and 4 megapixels.
                </p>
                {settings.logo && (
                  <button
                    type="button"
                    className="text-xs font-semibold text-emerald-800 hover:underline"
                    onClick={() => {
                      setLogoError("");
                      update("logo", null);
                    }}
                  >
                    Remove logo
                  </button>
                )}
              </div>
            )}
          </div>
          {logoError && (
            <p role="alert" className="text-sm text-rose-700">
              {logoError}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-sm font-medium text-slate-700">
              <span>Page size</span>
              <select
                className={inputClass}
                value={settings.page_size}
                onChange={(event) =>
                  update("page_size", event.target.value === "Letter" ? "Letter" : "A4")
                }
              >
                <option>A4</option>
                <option>Letter</option>
              </select>
            </label>
            <label className="space-y-1 text-sm font-medium text-slate-700">
              <span>Orientation</span>
              <select
                className={inputClass}
                value={settings.orientation}
                onChange={(event) =>
                  update(
                    "orientation",
                    event.target.value === "Landscape" ? "Landscape" : "Portrait",
                  )
                }
              >
                <option>Portrait</option>
                <option>Landscape</option>
              </select>
            </label>
          </div>
        </fieldset>
        <fieldset
          disabled={!canEdit || save.isPending}
          className={cardClass + " min-w-0 space-y-3"}
        >
          <h2 className="font-semibold text-slate-800">Document content</h2>
          <label className="block space-y-1 text-sm font-medium text-slate-700">
            <span>Company name</span>
            <input
              className={inputClass}
              value={settings.company_name}
              maxLength={160}
              onChange={(event) => update("company_name", event.target.value)}
            />
          </label>
          {textFields.map(({ key, label, limit, rows }) => (
            <label key={key} className="block space-y-1 text-sm font-medium text-slate-700">
              <span>{label}</span>
              <textarea
                className={inputClass}
                value={settings[key]}
                maxLength={limit}
                rows={rows}
                onChange={(event) => update(key, event.target.value)}
              />
            </label>
          ))}
        </fieldset>
        <fieldset
          disabled={!canEdit || save.isPending}
          className={cardClass + " min-w-0 space-y-3"}
        >
          <h2 className="font-semibold text-slate-800">Show on quotes</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            {displayOptions.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  className="size-4 accent-emerald-700"
                  checked={settings[key]}
                  onChange={(event) => update(key, event.target.checked)}
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className={primaryClass} disabled={save.isPending || readingLogo}>
              {save.isPending ? "Saving…" : "Save settings"}
            </button>
            {save.isSuccess && (
              <p role="status" className="text-sm text-emerald-800">
                Print settings saved.
              </p>
            )}
            {save.isError && (
              <p role="alert" className="text-sm text-rose-700">
                {save.error.message}
              </p>
            )}
          </div>
        )}
      </form>
      <section className={cardClass + " min-w-0 space-y-4 xl:sticky xl:top-[92px]"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold text-slate-800">PDF preview</h2>
          <button
            type="button"
            className={secondaryClass}
            onClick={generatePreview}
            disabled={preview.isPending || save.isPending || readingLogo}
          >
            <FileText size={15} aria-hidden="true" />
            {preview.isPending ? "Generating…" : pdfUrl ? "Refresh preview" : "Generate preview"}
          </button>
        </div>
        <p className="text-sm text-slate-600">Uses a sample customer and quote items.</p>
        {preview.isError && (
          <p role="alert" className="text-sm text-rose-700">
            {preview.error.message}
          </p>
        )}
        {pdfUrl && (
          <>
            {canEdit && previewSettings !== settings && (
              <p role="status" className="text-sm text-slate-600">
                Refresh the preview to see your latest settings.
              </p>
            )}
            <iframe
              className="h-[min(62vh,650px)] w-full rounded-xl border border-slate-200"
              title="Sample quotation PDF"
              src={pdfUrl}
            />
            <a href={pdfUrl} download="quote-preview.pdf" className={secondaryClass}>
              Download sample PDF
            </a>
          </>
        )}
      </section>
    </div>
  );
}
