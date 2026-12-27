import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";

import { previewPricing, type QuotePricingInput } from "../api/quoteCharges";
import type { QuoteKind } from "../api/quoteTemplates";

function canPreview({ currency, line_items, tax_rate }: QuotePricingInput) {
  return (
    /^[A-Z]{3}$/.test(currency) &&
    tax_rate.trim() !== "" &&
    line_items.every(
      (item) => item.description.trim() && item.quantity.trim() && item.unit_price.trim(),
    )
  );
}

export function useQuotePricingPreview(
  values: QuotePricingInput,
  kind: QuoteKind,
  chargesReady: boolean,
) {
  const { currency, line_items, tax_rate, charge_ids } = values;
  const request = useMemo(
    () => ({ payload: { currency, line_items, tax_rate, charge_ids }, kind }),
    [currency, line_items, tax_rate, charge_ids, kind],
  );
  const [scheduled, setScheduled] = useState(request);
  useEffect(() => {
    const handle = setTimeout(() => setScheduled(request), 300);
    return () => clearTimeout(handle);
  }, [request]);
  const valid = canPreview(request.payload) && chargesReady;
  const current = request === scheduled;
  const preview = useQuery({
    queryKey: ["quote-pricing-preview", scheduled],
    queryFn: ({ signal }) => previewPricing(scheduled.payload, scheduled.kind, signal),
    enabled: valid && current,
    retry: false,
    staleTime: 0,
  });
  const pending = valid && (!current || preview.isPending || preview.isFetching);
  const error = valid && current ? preview.error : null;

  return {
    chargesReady,
    valid,
    pending,
    error,
    data: valid && !pending && !error ? preview.data : undefined,
    refresh: preview.refetch,
  };
}
