import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FileText, ImagePlus } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import {
  duplicateQuoteTemplate,
  fetchQuoteTemplate,
  listQuoteTemplates,
  previewQuoteTemplate,
  quoteKinds,
  saveQuoteTemplate,
  setQuoteTemplateActive,
  setQuoteTemplateDefault,
  type QuoteKind,
  type QuoteTemplate,
  type QuoteTemplateInput,
  type QuoteTemplateSummary,
} from "../api/quoteTemplates";
import { useAuth } from "../auth/AuthProvider";

const basePath = "/quotes/settings/templates";
const headingClass = "text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]";
const panel = "rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const input =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15 disabled:bg-slate-50";
const button =
  "inline-flex min-h-9 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center justify-center rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const queryKey = ["quote-templates"];

const emptyTemplate: QuoteTemplateInput = {
  name: "",
  description: "",
  kind: "mixed",
  header: "",
  footer: "",
  logo: null,
  item_layout: "detailed",
  show_terms: true,
  terms: "",
};

function BackLink({ to, children }: { to: string; children: string }) {
  return (
    <Link
      to={to}
      className="inline-flex items-center gap-2 text-sm font-medium text-emerald-800 hover:underline"
    >
      <ArrowLeft size={16} aria-hidden="true" />
      {children}
    </Link>
  );
}

export function QuoteTemplatesPage() {
  const { user } = useAuth();
  return (
    <div className="space-y-5">
      <BackLink to="/quotes">Back to Quotes</BackLink>
      <h1 className={headingClass}>Quote templates</h1>
      {user?.role === "lead" ? (
        <TemplateList />
      ) : (
        <p className={panel + " text-sm text-slate-600"}>
          Only team leads can manage quote templates. Active templates are available when you create
          a quote.
        </p>
      )}
    </div>
  );
}

function TemplateList() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [notice, setNotice] = useState("");
  const list = useQuery({ queryKey, queryFn: ({ signal }) => listQuoteTemplates(signal) });
  const action = useMutation({
    mutationFn: ({
      action,
      template,
    }: {
      action: "duplicate" | "default" | "active";
      template: QuoteTemplateSummary;
    }) => {
      if (action === "duplicate") return duplicateQuoteTemplate(template.id);
      if (action === "default") return setQuoteTemplateDefault(template.id);
      return setQuoteTemplateActive(template.id, !template.active);
    },
    onSuccess: async (result, command) => {
      queryClient.setQueryData([...queryKey, result.id], result);
      await queryClient.invalidateQueries({ queryKey });
      if (command.action === "duplicate") navigate(`${basePath}/${result.id}/edit`);
      else
        setNotice(
          command.action === "default"
            ? "Default template updated."
            : result.active
              ? "Template activated."
              : "Template deactivated.",
        );
    },
  });
  function runAction(template: QuoteTemplateSummary, command: "duplicate" | "default" | "active") {
    setNotice("");
    action.mutate({ action: command, template });
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">Set a default template for each quotation type.</p>
        <Link to={basePath + "/new"} className={primary}>
          New template
        </Link>
      </div>
      {notice && (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {(action.error || list.error) && (
        <p role="alert" className="text-sm text-rose-700">
          {(action.error ?? list.error)?.message}
        </p>
      )}
      {list.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading templates…
        </p>
      )}
      {list.data?.length === 0 && (
        <p className={panel + " text-sm text-slate-600"}>No quote templates yet.</p>
      )}
      {list.data?.map((template) => (
        <article
          key={template.id}
          className={panel + " flex flex-wrap items-center justify-between gap-4"}
        >
          <div className="min-w-0">
            <h2 className="break-words font-semibold text-slate-800">{template.name}</h2>
            <p className="mt-1 text-xs font-medium text-slate-600">
              {quoteKinds[template.kind]} · {template.active ? "Active" : "Inactive"}
              {template.is_default ? " · Default" : ""}
            </p>
            {template.description && (
              <p className="mt-2 break-words text-sm text-slate-600">{template.description}</p>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to={`${basePath}/${template.id}/edit`}
              className={button}
              aria-label={`Edit ${template.name}`}
            >
              Edit
            </Link>
            <button
              type="button"
              className={button}
              disabled={action.isPending}
              onClick={() => runAction(template, "duplicate")}
              aria-label={`Duplicate ${template.name}`}
            >
              Duplicate
            </button>
            {template.active && !template.is_default && (
              <button
                type="button"
                className={button}
                disabled={action.isPending}
                onClick={() => runAction(template, "default")}
                aria-label={`Set ${template.name} as default`}
              >
                Set default
              </button>
            )}
            <button
              type="button"
              className={button}
              disabled={action.isPending}
              onClick={() => runAction(template, "active")}
              aria-label={`${template.active ? "Deactivate" : "Activate"} ${template.name}`}
            >
              {template.active ? "Deactivate" : "Activate"}
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

export function QuoteTemplateEditorPage() {
  const { user } = useAuth();
  const { templateId } = useParams();
  const selected = useQuery({
    queryKey: [...queryKey, templateId],
    enabled: Boolean(templateId) && user?.role === "lead",
    queryFn: ({ signal }) => fetchQuoteTemplate(templateId!, signal),
  });
  return (
    <div className="space-y-5">
      <BackLink to={basePath}>Back to Quote templates</BackLink>
      <h1 className={headingClass}>{templateId ? "Edit template" : "New template"}</h1>
      {user?.role !== "lead" ? (
        <p className={panel}>Only team leads can edit quote templates.</p>
      ) : templateId && selected.isError ? (
        <p role="alert" className="text-sm text-rose-700">
          {selected.error.message}
        </p>
      ) : templateId && !selected.data ? (
        <p role="status">Loading template…</p>
      ) : (
        <TemplateForm key={templateId ?? "new"} initial={selected.data} />
      )}
    </div>
  );
}

function TemplateForm({ initial }: { initial?: QuoteTemplate }) {
  const [values, setValues] = useState<QuoteTemplateInput>(() => {
    if (!initial) return emptyTemplate;
    return {
      name: initial.name,
      description: initial.description,
      kind: initial.kind,
      header: initial.header,
      footer: initial.footer,
      logo: initial.logo,
      item_layout: initial.item_layout,
      show_terms: initial.show_terms,
      terms: initial.terms,
    };
  });
  const [readingLogo, setReadingLogo] = useState(false);
  const [logoError, setLogoError] = useState("");
  const [pdfUrl, setPdfUrl] = useState("");
  const [previewVersion, setPreviewVersion] = useState<QuoteTemplateInput>();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const save = useMutation({
    mutationFn: (payload: QuoteTemplateInput) => saveQuoteTemplate(payload, initial?.id),
    onSuccess: async (record) => {
      queryClient.setQueryData([...queryKey, record.id], record);
      await queryClient.invalidateQueries({ queryKey });
      navigate(basePath);
    },
  });
  const preview = useMutation({ mutationFn: previewQuoteTemplate });

  useEffect(() => {
    if (pdfUrl) return () => URL.revokeObjectURL(pdfUrl);
  }, [pdfUrl]);

  function update<K extends keyof QuoteTemplateInput>(key: K, value: QuoteTemplateInput[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function chooseLogo(file?: File) {
    if (!file) return;
    setLogoError("");
    if (
      !["image/png", "image/jpeg"].includes(file.type) ||
      !file.size ||
      file.size > 2 * 1024 * 1024
    ) {
      setLogoError("Choose a PNG or JPEG logo of up to 2 MB.");
      return;
    }
    setReadingLogo(true);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") update("logo", reader.result);
      setReadingLogo(false);
    };
    reader.onerror = () => {
      setLogoError("Could not read this logo.");
      setReadingLogo(false);
    };
    reader.readAsDataURL(file);
  }

  return (
    <div className="grid items-start gap-5 xl:grid-cols-2">
      <form
        className={panel + " min-w-0 space-y-4"}
        onSubmit={(event) => {
          event.preventDefault();
          if (!readingLogo && !save.isPending) save.mutate(values);
        }}
      >
        <fieldset disabled={save.isPending} className="min-w-0 space-y-4">
          <label className="block space-y-1 text-sm font-medium">
            Template name
            <input
              className={input}
              required
              maxLength={120}
              value={values.name}
              onChange={(event) => update("name", event.target.value)}
            />
          </label>
          <label className="block space-y-1 text-sm font-medium">
            Description
            <textarea
              className={input}
              rows={2}
              maxLength={600}
              value={values.description}
              onChange={(event) => update("description", event.target.value)}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1 text-sm font-medium">
              Quotation type
              <select
                className={input}
                value={values.kind}
                onChange={(event) => update("kind", event.target.value as QuoteKind)}
              >
                {Object.entries(quoteKinds).map(([kind, name]) => (
                  <option key={kind} value={kind}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block space-y-1 text-sm font-medium">
              Line item layout
              <select
                className={input}
                value={values.item_layout}
                onChange={(event) =>
                  update("item_layout", event.target.value === "simple" ? "simple" : "detailed")
                }
              >
                <option value="detailed">Detailed (quantity and unit price)</option>
                <option value="simple">Simple (item and amount)</option>
              </select>
            </label>
          </div>
          <div className="space-y-2">
            <div className="grid h-16 w-32 place-items-center rounded-xl border border-slate-200 bg-slate-50">
              {values.logo ? (
                <img
                  className="max-h-14 max-w-28 object-contain"
                  src={values.logo}
                  alt="Template logo preview"
                  onError={() => setLogoError("This logo could not be displayed.")}
                />
              ) : (
                <ImagePlus size={19} className="text-slate-400" aria-hidden="true" />
              )}
            </div>
            <label className="block space-y-1 text-sm font-medium">
              Template logo
              <input
                type="file"
                accept="image/png,image/jpeg"
                disabled={readingLogo}
                className={input}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  chooseLogo(file);
                }}
              />
            </label>
            <p className="text-xs text-slate-500">
              PNG or JPEG, up to 2 MB. Uses the Print Settings logo if left empty.
            </p>
            {values.logo && (
              <button
                type="button"
                className={button}
                disabled={readingLogo}
                onClick={() => {
                  setLogoError("");
                  update("logo", null);
                }}
              >
                Remove template logo
              </button>
            )}
            {logoError && (
              <p role="alert" className="text-sm text-rose-700">
                {logoError}
              </p>
            )}
          </div>
          {(
            [
              ["header", "Header"],
              ["footer", "Footer (up to six lines)"],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="block space-y-1 text-sm font-medium">
              {label}
              <textarea
                className={input}
                rows={2}
                maxLength={500}
                value={values[key]}
                onChange={(event) => update(key, event.target.value)}
              />
            </label>
          ))}
          <label className="flex items-center gap-2 text-sm font-medium">
            <input
              type="checkbox"
              className="size-4 accent-emerald-700"
              checked={values.show_terms}
              onChange={(event) => update("show_terms", event.target.checked)}
            />{" "}
            Show terms and conditions
          </label>
          {values.show_terms && (
            <label className="block space-y-1 text-sm font-medium">
              Terms and conditions
              <textarea
                className={input}
                rows={4}
                maxLength={1500}
                value={values.terms}
                onChange={(event) => update("terms", event.target.value)}
              />
            </label>
          )}
        </fieldset>
        <button className={primary} disabled={save.isPending || readingLogo}>
          {save.isPending ? "Saving…" : "Save template"}
        </button>
        {save.error && (
          <p role="alert" className="text-sm text-rose-700">
            {save.error.message}
          </p>
        )}
      </form>
      <section className={panel + " min-w-0 space-y-3 xl:sticky xl:top-[92px]"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">PDF preview</h2>
          <button
            type="button"
            className={button}
            disabled={readingLogo || preview.isPending || !values.name.trim()}
            onClick={() =>
              preview.mutate(values, {
                onSuccess: (blob, snapshot) => {
                  setPdfUrl(URL.createObjectURL(blob));
                  setPreviewVersion(snapshot);
                },
              })
            }
          >
            <FileText size={15} aria-hidden="true" />
            {preview.isPending ? "Generating…" : pdfUrl ? "Refresh preview" : "Generate preview"}
          </button>
        </div>
        <p className="text-sm text-slate-600">
          Uses sample quote items and the page size and orientation from Print Settings.
        </p>
        {preview.error && (
          <p role="alert" className="text-sm text-rose-700">
            {preview.error.message}
          </p>
        )}
        {pdfUrl && (
          <>
            {previewVersion !== values && (
              <p className="text-sm text-slate-600">Refresh the preview to see your changes.</p>
            )}
            <iframe
              title="Quote template PDF"
              src={pdfUrl}
              className="h-[min(62vh,650px)] w-full rounded-xl border border-slate-200"
            />
            <a className={button} href={pdfUrl} download="quote-template-preview.pdf">
              Download sample PDF
            </a>
          </>
        )}
      </section>
    </div>
  );
}
