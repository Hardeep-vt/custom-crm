import { useId } from "react";

import type { ExtraFieldDefinition, ExtraFieldValue } from "../api/quoteExtraFields";

const fieldClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/15";

export function QuoteExtraField({
  field,
  value,
  onChange,
}: {
  field: ExtraFieldDefinition;
  value: ExtraFieldValue;
  onChange: (value: ExtraFieldValue) => void;
}) {
  const id = useId();
  const label = (
    <label htmlFor={id} className="text-sm font-medium text-slate-800">
      {field.label}
      {field.required && " (required)"}
    </label>
  );
  const inputProps = {
    id,
    required: field.required,
    "aria-describedby": field.help_text ? id + "-help" : undefined,
  };
  return (
    <div className="space-y-1">
      {field.field_type === "checkbox" ? (
        <div className="flex items-center gap-2">
          <input
            {...inputProps}
            type="checkbox"
            checked={value === true}
            onChange={(event) => onChange(event.target.checked)}
          />
          {label}
        </div>
      ) : (
        <>
          {label}
          {field.field_type === "dropdown" ? (
            <select
              {...inputProps}
              className={fieldClass}
              value={typeof value === "string" ? value : ""}
              onChange={(event) => onChange(event.target.value || null)}
            >
              <option value="">Select an option</option>
              {field.options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          ) : (
            <input
              {...inputProps}
              className={fieldClass}
              type={field.field_type}
              step={field.field_type === "number" ? "any" : undefined}
              maxLength={field.field_type === "text" ? 2000 : undefined}
              value={typeof value === "boolean" ? "" : (value ?? "")}
              onChange={(event) => {
                const input = event.currentTarget;
                onChange(
                  input.value
                    ? input.type === "number"
                      ? input.valueAsNumber
                      : input.value
                    : null,
                );
              }}
            />
          )}
        </>
      )}
      {field.help_text && (
        <p id={id + "-help"} className="text-sm text-slate-600">
          {field.help_text}
        </p>
      )}
    </div>
  );
}
