import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import {
  extraFieldsQueryKey,
  extraFieldTypes,
  listExtraFields,
  saveExtraField,
  type ExtraFieldDefinition,
  type ExtraFieldInput,
  type ExtraFieldType,
} from "../api/quoteExtraFields";
import { useAuth } from "../auth/AuthProvider";

const panel = "rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const fieldClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus-visible:outline-emerald-700";
const button =
  "inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const newField: ExtraFieldInput = {
  label: "",
  field_type: "text",
  help_text: "",
  required: false,
  sort_order: 0,
  active: true,
  options: [],
};

export function QuoteExtraFieldsPage() {
  const { user } = useAuth();
  return (
    <div className="max-w-3xl space-y-4">
      <Link
        to="/quotes"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
      </Link>
      <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
        Extra fields
      </h1>
      {user?.role === "lead" ? (
        <ExtraFieldsManager />
      ) : (
        <p className={panel + " text-sm text-slate-600"}>
          Only team leads can manage extra fields.
        </p>
      )}
    </div>
  );
}

function ExtraFieldsManager() {
  const [editing, setEditing] = useState<ExtraFieldDefinition | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const queryClient = useQueryClient();
  const fields = useQuery({
    queryKey: extraFieldsQueryKey,
    queryFn: ({ signal }) => listExtraFields(signal),
  });

  return (
    <div className="space-y-4">
      <button
        type="button"
        className={primary}
        disabled={editing !== null}
        onClick={() => {
          setNotice("");
          setEditing("new");
        }}
      >
        <Plus size={16} aria-hidden="true" /> Add field
      </button>
      {editing && (
        <ExtraFieldEditor
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            await queryClient.invalidateQueries({ queryKey: extraFieldsQueryKey });
            setEditing(null);
            setNotice("Extra field saved.");
          }}
        />
      )}
      {notice && (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {fields.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading extra fields…
        </p>
      )}
      {fields.error && (
        <p role="alert" className="text-sm text-rose-700">
          {fields.error.message}
        </p>
      )}
      {fields.data?.length === 0 && (
        <p className={panel + " text-sm text-slate-600"}>No extra fields yet.</p>
      )}
      {fields.data?.map((field) => (
        <article key={field.id} className={panel + " flex items-start justify-between gap-3"}>
          <div className="min-w-0">
            <h2 className="wrap-break-word font-semibold text-slate-800">{field.label}</h2>
            <p className="mt-1 text-sm text-slate-600">
              {extraFieldTypes[field.field_type]} · {field.required ? "Required" : "Optional"} ·{" "}
              {field.active ? "Active" : "Inactive"} · Order {field.sort_order}
            </p>
            {field.help_text && (
              <p className="mt-1 wrap-break-word text-sm text-slate-600">{field.help_text}</p>
            )}
          </div>
          <button
            type="button"
            className={button}
            aria-label={`Edit ${field.label}`}
            disabled={editing !== null}
            onClick={() => {
              setNotice("");
              setEditing(field);
            }}
          >
            Edit
          </button>
        </article>
      ))}
    </div>
  );
}

function ExtraFieldEditor({
  initial,
  onClose,
  onSaved,
}: {
  initial?: ExtraFieldDefinition;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<ExtraFieldInput>(() => {
    if (!initial) return newField;
    const { label, field_type, help_text, required, sort_order, active, options } = initial;
    return { label, field_type, help_text, required, sort_order, active, options };
  });
  const [optionsText, setOptionsText] = useState(() => values.options.join("\n"));
  const save = useMutation({
    mutationFn: () =>
      saveExtraField(
        {
          ...values,
          options:
            values.field_type === "dropdown"
              ? optionsText
                  .split("\n")
                  .map((option) => option.trim())
                  .filter(Boolean)
              : [],
        },
        initial?.id,
      ),
    onSuccess: onSaved,
  });

  return (
    <form
      className={panel + " space-y-4"}
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <h2 className="font-semibold text-slate-800">
        {initial ? "Edit extra field" : "Add extra field"}
      </h2>
      <fieldset disabled={save.isPending} className="grid gap-3 text-sm sm:grid-cols-2">
        <label className="block space-y-1">
          <span>Field label</span>
          <input
            className={fieldClass}
            required
            maxLength={120}
            value={values.label}
            onChange={(event) => setValues({ ...values, label: event.target.value })}
          />
        </label>
        <label className="block space-y-1">
          <span>Field type</span>
          <select
            className={fieldClass}
            value={values.field_type}
            onChange={(event) =>
              setValues({ ...values, field_type: event.target.value as ExtraFieldType })
            }
          >
            {Object.entries(extraFieldTypes).map(([type, label]) => (
              <option key={type} value={type}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="block space-y-1 sm:col-span-2">
          <span>Help text (optional)</span>
          <textarea
            className={fieldClass}
            rows={2}
            maxLength={500}
            value={values.help_text}
            onChange={(event) => setValues({ ...values, help_text: event.target.value })}
          />
        </label>
        {values.field_type === "dropdown" && (
          <label className="block space-y-1 sm:col-span-2">
            <span>Dropdown options (one per line)</span>
            <textarea
              className={fieldClass}
              required
              rows={3}
              value={optionsText}
              onChange={(event) => setOptionsText(event.target.value)}
            />
          </label>
        )}
        <label className="block space-y-1 sm:col-span-2">
          <span>Display order (lowest first)</span>
          <input
            className={fieldClass + " block max-w-36"}
            type="number"
            required
            min={0}
            max={9999}
            value={Number.isNaN(values.sort_order) ? "" : values.sort_order}
            onChange={(event) => setValues({ ...values, sort_order: event.target.valueAsNumber })}
          />
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={values.required}
            onChange={(event) => setValues({ ...values, required: event.target.checked })}
          />
          Required
        </label>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={values.active}
            onChange={(event) => setValues({ ...values, active: event.target.checked })}
          />
          Active
        </label>
      </fieldset>
      {save.error && (
        <p role="alert" className="text-sm text-rose-700">
          {save.error.message}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button className={primary} disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save field"}
        </button>
        <button className={button} type="button" onClick={onClose} disabled={save.isPending}>
          Cancel
        </button>
      </div>
    </form>
  );
}
