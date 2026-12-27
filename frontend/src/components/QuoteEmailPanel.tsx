import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { quoteActivityKey } from "../api/quoteActivity";
import {
  fetchQuoteEmailOptions,
  sendQuoteEmail,
  type QuoteEmailInput,
  type QuoteEmailOptions,
  type QuoteEmailReceipt,
} from "../api/quoteEmail";
import { quoteListKey, QuoteRequestError } from "../api/quoteTemplates";

const button =
  "min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const field =
  "block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus-visible:outline-emerald-700";
const statusText = {
  sending: "Delivery is in progress.",
  sent: "Email accepted by the provider.",
  failed: "The provider did not accept this email.",
  uncertain: "Delivery could not be confirmed. Check before sending again.",
};

function DeliveryStatus({ receipt }: { receipt: QuoteEmailReceipt }) {
  return (
    <p role="status" className="wrap-break-word text-slate-700">
      {statusText[receipt.status]} Recipient {receipt.recipient}.
    </p>
  );
}

export function QuoteEmailPanel({ quoteId }: { quoteId: string }) {
  const options = useQuery({
    queryKey: ["quote-email", quoteId],
    queryFn: ({ signal }) => fetchQuoteEmailOptions(quoteId, signal),
    staleTime: 0,
  });
  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 text-sm sm:p-5">
      <h2 className="text-base font-semibold text-slate-900">Email quotation PDF</h2>
      {options.isPending && (
        <p role="status" className="text-slate-600">
          Loading email details…
        </p>
      )}
      {options.error && (
        <p role="alert" className="text-rose-700">
          {options.error.message}
        </p>
      )}
      {options.data && (
        <QuoteEmailForm
          quoteId={quoteId}
          options={options.data}
          refresh={() => void options.refetch()}
        />
      )}
    </section>
  );
}

function QuoteEmailForm({
  quoteId,
  options,
  refresh,
}: {
  quoteId: string;
  options: QuoteEmailOptions;
  refresh: () => void;
}) {
  const queryClient = useQueryClient();
  const [recipient, setRecipient] = useState(options.recipient);
  const [subject, setSubject] = useState(options.subject);
  const [message, setMessage] = useState(options.message);
  const attempt = useRef<QuoteEmailInput | null>(null);
  const send = useMutation({
    mutationFn: (input: QuoteEmailInput) => sendQuoteEmail(quoteId, input),
    onError: (error) => {
      if (error instanceof QuoteRequestError && error.status === 422) attempt.current = null;
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["quote-email", quoteId] }),
        queryClient.invalidateQueries({ queryKey: ["quote-draft", quoteId] }),
        queryClient.invalidateQueries({ queryKey: quoteListKey }),
        queryClient.invalidateQueries({ queryKey: quoteActivityKey(quoteId) }),
      ]);
    },
  });
  const latest =
    send.data?.status === "sending" ? (options.latest ?? send.data) : (send.data ?? options.latest);
  const blocked = !options.configured || !options.can_send;
  const previouslySent = Boolean(send.data);
  const retrying =
    send.isError && !(send.error instanceof QuoteRequestError && send.error.status === 422);
  return (
    <div className="space-y-3">
      {latest && <DeliveryStatus receipt={latest} />}
      {blocked && (
        <p className="text-slate-600">
          {options.configured
            ? "Email sending is available for issued, unexpired quotes."
            : "Quotation email delivery is not configured."}
        </p>
      )}
      {latest?.status === "sending" && (
        <button type="button" className={button} onClick={refresh}>
          Refresh delivery status
        </button>
      )}
      {!blocked &&
        latest?.status !== "sending" &&
        (previouslySent ? (
          <button
            type="button"
            className={button}
            onClick={() => {
              attempt.current = null;
              send.reset();
            }}
          >
            Prepare another email
          </button>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              if (send.isPending) return;
              attempt.current ??= { request_id: crypto.randomUUID(), recipient, subject, message };
              send.mutate(attempt.current);
            }}
          >
            <fieldset disabled={send.isPending || retrying} className="space-y-2">
              {options.recipients.length > 0 && (
                <label className="block space-y-1 font-medium">
                  <span>Saved recipients</span>
                  <select
                    className={field}
                    value={
                      options.recipients.some((item) => item.email === recipient) ? recipient : ""
                    }
                    onChange={(event) => setRecipient(event.target.value)}
                  >
                    <option value="">Enter an email address</option>
                    {options.recipients.map((item) => (
                      <option key={item.id} value={item.email}>
                        {item.name ? `${item.name} (${item.email})` : item.email}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className="block space-y-1 font-medium">
                <span>Recipient email</span>
                <input
                  className={field}
                  type="email"
                  required
                  maxLength={254}
                  value={recipient}
                  onChange={(event) => setRecipient(event.target.value)}
                />
              </label>
              <label className="block space-y-1 font-medium">
                <span>Subject</span>
                <input
                  className={field}
                  required
                  maxLength={180}
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                />
              </label>
              <label className="block space-y-1 font-medium">
                <span>Message</span>
                <textarea
                  className={field}
                  required
                  rows={3}
                  maxLength={5000}
                  value={message}
                  onChange={(event) => setMessage(event.target.value)}
                />
              </label>
            </fieldset>
            {send.error && (
              <p role="alert" className="text-rose-700">
                {send.error.message}
              </p>
            )}
            <button className={button} disabled={send.isPending}>
              {send.isPending ? "Sending…" : retrying ? "Retry same request" : "Send quotation PDF"}
            </button>
          </form>
        ))}
    </div>
  );
}
