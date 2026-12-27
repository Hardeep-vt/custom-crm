import { useRef, useState } from "react";

import {
  chargeKinds,
  pricingRules,
  type Charge,
  type QuotePricing,
  type QuotePricingInput,
} from "../api/quoteCharges";
import type { QuoteKind } from "../api/quoteTemplates";
import type { useQuotePricingPreview } from "../hooks/useQuotePricingPreview";
import { QuoteCataloguePicker } from "./QuoteCataloguePicker";

const field =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-emerald-700";
const button =
  "inline-flex min-h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";

export function QuotePricingEditor({
  values,
  kind,
  charges,
  onChange,
}: {
  values: QuotePricingInput;
  kind: QuoteKind;
  charges?: Charge[];
  onChange: (patch: Partial<QuotePricingInput>) => void;
}) {
  const [rowKeys, setRowKeys] = useState(() => values.line_items.map((_, index) => index));
  const [showCatalogue, setShowCatalogue] = useState(false);
  const nextKey = useRef(values.line_items.length);
  const hasCatalogueLines = values.line_items.some((item) => Boolean(item.catalogue_item_id));
  const canAdd = values.line_items.length < 100;
  const validCurrency = /^[A-Z]{3}$/.test(values.currency);

  function addLine(item: QuotePricingInput["line_items"][number]) {
    if (!canAdd) return;
    const key = nextKey.current++;
    setRowKeys((current) => [...current, key]);
    onChange({ line_items: [...values.line_items, item] });
  }

  return (
    <fieldset className="min-w-0 space-y-3">
      <legend className="mb-3 text-base font-semibold text-slate-900">Quote pricing</legend>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1 text-sm font-medium">
          Currency code
          <input
            className={field}
            required
            pattern="[A-Z]{3}"
            maxLength={3}
            value={values.currency}
            disabled={hasCatalogueLines}
            onChange={(event) =>
              onChange({ currency: event.target.value.toUpperCase(), charge_ids: [] })
            }
          />
        </label>
        <label className="block space-y-1 text-sm font-medium">
          Tax rate (%)
          <input
            className={field}
            type="number"
            required
            min="0"
            max="100"
            step="0.01"
            value={values.tax_rate}
            onChange={(event) => onChange({ tax_rate: event.target.value })}
          />
        </label>
      </div>
      {hasCatalogueLines && (
        <p className="text-xs text-slate-600">
          Remove catalogue items or make them custom to change currency or quotation type.
        </p>
      )}
      {values.line_items.map((item, index) => (
        <fieldset
          key={rowKeys[index]}
          className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-2"
        >
          <legend className="px-1 text-sm font-medium">
            Item {index + 1}
            {item.catalogue_item_id && " · Catalogue"}
          </legend>
          <label className="block space-y-1 text-sm font-medium sm:col-span-2">
            Product or service
            <input
              className={field}
              required
              maxLength={200}
              value={item.description}
              readOnly={Boolean(item.catalogue_item_id)}
              onChange={(event) =>
                onChange({
                  line_items: values.line_items.map((row, at) =>
                    at === index ? { ...row, description: event.target.value } : row,
                  ),
                })
              }
            />
          </label>
          {(
            [
              ["quantity", "Quantity", "0.001", "999999"],
              ["unit_price", "Unit price", "0.01", "999999999"],
            ] as const
          ).map(([key, label, step, max]) => (
            <label key={key} className="block space-y-1 text-sm font-medium">
              {label}
              <input
                className={field}
                type="number"
                required
                min={key === "quantity" ? step : "0"}
                max={max}
                step={step}
                value={item[key]}
                readOnly={key === "unit_price" && Boolean(item.catalogue_item_id)}
                onChange={(event) =>
                  onChange({
                    line_items: values.line_items.map((row, at) =>
                      at === index ? { ...row, [key]: event.target.value } : row,
                    ),
                  })
                }
              />
            </label>
          ))}
          <div className="flex flex-wrap gap-2 sm:col-span-2">
            <button
              type="button"
              className={button}
              aria-label={`Remove item ${index + 1}`}
              onClick={() => {
                setRowKeys((current) => current.filter((_, at) => at !== index));
                onChange({ line_items: values.line_items.filter((_, at) => at !== index) });
              }}
            >
              Remove item
            </button>
            {item.catalogue_item_id && (
              <button
                type="button"
                className={button}
                onClick={() =>
                  onChange({
                    line_items: values.line_items.map((row, at) =>
                      at === index
                        ? {
                            description: row.description,
                            quantity: row.quantity,
                            unit_price: row.unit_price,
                          }
                        : row,
                    ),
                  })
                }
              >
                Make custom
              </button>
            )}
          </div>
        </fieldset>
      ))}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={button}
          disabled={!canAdd}
          onClick={() => addLine({ description: "", quantity: "1", unit_price: "" })}
        >
          Add line item
        </button>
        <button
          type="button"
          className={button}
          disabled={!canAdd || !validCurrency}
          aria-expanded={showCatalogue && validCurrency && canAdd}
          onClick={() => setShowCatalogue((current) => !current)}
        >
          Add from catalogue
        </button>
      </div>
      {showCatalogue && validCurrency && canAdd && (
        <QuoteCataloguePicker
          key={`${values.currency}-${kind}`}
          currency={values.currency}
          kind={kind}
          onSelect={(item) => {
            addLine({
              description: item.name,
              quantity: "1",
              unit_price: item.unit_price,
              catalogue_item_id: item.id,
            });
            setShowCatalogue(false);
          }}
        />
      )}

      <fieldset className="space-y-2">
        <legend className="text-sm font-semibold">Document charges</legend>
        {charges?.length === 0 && (
          <p className="text-sm text-slate-600">No active charges for this currency.</p>
        )}
        {charges?.map((charge) => (
          <label key={charge.id} className="flex items-start gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-emerald-700"
              disabled={charge.mandatory}
              checked={charge.mandatory || values.charge_ids.includes(charge.id)}
              onChange={(event) =>
                onChange({
                  charge_ids: event.target.checked
                    ? [...values.charge_ids, charge.id]
                    : values.charge_ids.filter((id) => id !== charge.id),
                })
              }
            />
            <span>
              {charge.name} · {chargeKinds[charge.kind]} ·{" "}
              {charge.method === "percentage"
                ? `${charge.value}%`
                : `${charge.currency} ${charge.value}`}
              {charge.mandatory ? " · Mandatory" : ""}
            </span>
          </label>
        ))}
      </fieldset>
      <p className="text-xs leading-5 text-slate-600">{pricingRules}</p>
    </fieldset>
  );
}

export function formatQuoteMoney(currency: string, value: string) {
  const [whole, decimal] = value.split(".");
  return `${currency} ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${(decimal ?? "").padEnd(2, "0")}`;
}

export function QuotePricingSummary({
  preview,
}: {
  preview: ReturnType<typeof useQuotePricingPreview>;
}) {
  const pricing = preview.data?.pricing;

  return (
    <section className="space-y-3" aria-label="Quote summary">
      <h2 className="text-base font-semibold text-slate-900">Quote summary</h2>
      <div aria-live="polite">
        {!preview.valid ? (
          <p className="text-sm text-slate-600">
            {preview.chargesReady
              ? "Complete the pricing fields to see the total."
              : "Pricing will appear when document charges are available."}
          </p>
        ) : preview.pending ? (
          <p className="text-sm text-slate-600">Calculating pricing…</p>
        ) : preview.error ? (
          <p role="alert" className="text-sm text-rose-700">
            {preview.error.message}
          </p>
        ) : (
          pricing && (
            <dl className="space-y-2 text-sm text-slate-700">
              {[
                ["Subtotal", pricing.subtotal],
                ["Discounts", pricing.discount_total],
                ["Fees", pricing.fee_total],
                [`Tax (${pricing.tax_rate}%)`, pricing.tax_amount],
                ["Grand total", pricing.total],
              ].map(([label, amount]) => (
                <div
                  key={label}
                  className={`flex flex-wrap justify-between gap-x-3 ${label === "Grand total" ? "border-t border-slate-200 pt-3 font-semibold text-slate-900" : ""}`}
                >
                  <dt>{label}</dt>
                  <dd className="tabular-nums">{formatQuoteMoney(pricing.currency, amount)}</dd>
                </div>
              ))}
            </dl>
          )
        )}
      </div>
      {pricing && (
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-emerald-800">
            View pricing breakdown
          </summary>
          <div className="mt-2">
            <QuotePricingBreakdown pricing={pricing} />
          </div>
        </details>
      )}
      {preview.valid && (
        <button
          type="button"
          className="text-sm font-semibold text-emerald-800 hover:underline disabled:opacity-50"
          disabled={preview.pending}
          onClick={() => void preview.refresh()}
        >
          {preview.error ? "Retry pricing" : "Refresh pricing"}
        </button>
      )}
    </section>
  );
}

export function QuotePricingBreakdown({
  pricing,
  showLineItems = true,
}: {
  pricing: QuotePricing;
  showLineItems?: boolean;
}) {
  const { currency, line_items: items, charges } = pricing;
  const discounts = charges.filter(({ kind }) => kind === "discount");
  const fees = charges.filter(({ kind }) => kind !== "discount");
  function row(label: string, value: string, detail?: string) {
    return (
      <div className="flex items-start justify-between gap-3 py-1.5">
        <dt className="min-w-0 wrap-break-word">
          {label}
          {detail && <span className="block text-xs text-slate-500">{detail}</span>}
        </dt>
        <dd className="shrink-0 text-right tabular-nums">{formatQuoteMoney(currency, value)}</dd>
      </div>
    );
  }
  function chargeDetail(charge: QuotePricing["charges"][number]) {
    const calculation =
      charge.base === null
        ? "Fixed"
        : `${charge.value}% of ${formatQuoteMoney(currency, charge.base)}`;
    return charge.mandatory ? `${calculation} · Mandatory` : calculation;
  }
  return (
    <section className="space-y-2 rounded-xl border border-slate-200 bg-slate-50/70 p-4 text-sm">
      <h2 className="font-semibold text-slate-800">Pricing breakdown</h2>
      <dl>
        {showLineItems &&
          items.map((item, index) => (
            <div key={index}>
              {row(
                item.description,
                item.amount,
                `${item.quantity} × ${formatQuoteMoney(currency, item.unit_price)}`,
              )}
            </div>
          ))}
        <div className="border-y border-slate-200 font-medium">
          {row("Subtotal", pricing.subtotal)}
        </div>
        {discounts.map((charge) => (
          <div key={charge.id}>{row(charge.name, charge.amount, chargeDetail(charge))}</div>
        ))}
        {row("Discount total", pricing.discount_total)}
        {row("Subtotal after discounts", pricing.discounted_subtotal)}
        {fees.map((charge) => (
          <div key={charge.id}>{row(charge.name, charge.amount, chargeDetail(charge))}</div>
        ))}
        {row("Fee total", pricing.fee_total)}
        {row("Taxable amount", pricing.taxable_amount)}
        {row(`Tax (${pricing.tax_rate}%)`, pricing.tax_amount)}
        <div className="border-t border-slate-300 font-semibold">
          {row("Grand total", pricing.total)}
        </div>
      </dl>
    </section>
  );
}
