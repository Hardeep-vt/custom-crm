import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import {
  addQuoteActivityNote,
  fetchQuoteActivity,
  quoteActivityKey,
  quoteActivityPageSize,
} from "../api/quoteActivity";

const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
const button =
  "min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const labels = new Map([
  ["created", "Draft created"],
  ["issued", "Quote issued"],
  ["sent", "Marked sent"],
  ["responded", "Response recorded"],
  ["viewed", "Customer viewed quote"],
  ["downloaded", "Customer downloaded PDF"],
  ["accepted", "Customer accepted quote"],
  ["rejected", "Customer rejected quote"],
  ["commented", "Customer commented"],
  ["approval_requested", "Approval requested"],
  ["approval_approved", "Quote approved"],
  ["approval_rejected", "Approval declined"],
  ["email_sending", "Email delivery in progress"],
  ["email_sent", "Email accepted by the provider"],
  ["email_failed", "Email delivery failed"],
  ["email_uncertain", "Email delivery unconfirmed"],
  ["recipient_added", "Recipient added"],
  ["recipient_removed", "Recipient removed"],
  ["staff_note", "Internal note added"],
]);

export function QuoteActivityPanel({ quoteId }: { quoteId: string }) {
  const queryClient = useQueryClient();
  const [offset, setOffset] = useState(0);
  const [note, setNote] = useState("");
  const key = quoteActivityKey(quoteId);
  const activity = useQuery({
    queryKey: [...key, offset],
    queryFn: ({ signal }) => fetchQuoteActivity(quoteId, offset, signal),
  });
  const addNote = useMutation({
    mutationFn: () => addQuoteActivityNote(quoteId, note),
    onSuccess: async () => {
      setNote("");
      setOffset(0);
      await queryClient.invalidateQueries({ queryKey: key });
    },
  });
  return (
    <section className="min-w-0 space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 text-sm sm:p-5">
      <h2 className="text-base font-semibold text-slate-900">Quote activity</h2>
      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (note.trim() && !addNote.isPending) addNote.mutate();
        }}
      >
        <label className="block space-y-1 font-medium text-slate-700">
          <span>Internal note</span>
          <textarea
            className="block w-full rounded-xl border border-slate-200 px-3 py-2 focus-visible:outline-emerald-700"
            rows={2}
            required
            maxLength={2000}
            disabled={addNote.isPending}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        {addNote.error && (
          <p role="alert" className="text-rose-700">
            {addNote.error.message}
          </p>
        )}
        <button className={button} disabled={!note.trim() || addNote.isPending}>
          {addNote.isPending ? "Adding note…" : "Add note"}
        </button>
      </form>
      {activity.isPending && (
        <p role="status" className="text-slate-600">
          Loading activity…
        </p>
      )}
      {activity.error && (
        <div className="space-y-2">
          <p role="alert" className="text-rose-700">
            {activity.error.message}
          </p>
          <button type="button" className={button} onClick={() => void activity.refetch()}>
            Retry
          </button>
        </div>
      )}
      {activity.data && (
        <ol className="divide-y divide-slate-100">
          {activity.data.items.map((item) => (
            <li key={item.id} className="space-y-1 py-2">
              <p className="font-medium text-slate-800">
                {labels.get(item.kind) ?? "Quote updated"}
              </p>
              <div className="flex flex-wrap gap-x-3 text-xs text-slate-600">
                <time dateTime={item.occurred_at}>
                  {timestamp.format(new Date(item.occurred_at))}
                </time>
                {item.actor_name && <span>{item.actor_name}</span>}
              </div>
              {item.detail && (
                <p className="wrap-break-word whitespace-pre-wrap text-slate-700">{item.detail}</p>
              )}
            </li>
          ))}
        </ol>
      )}
      {(offset > 0 || activity.data?.has_more) && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className={button}
            disabled={offset === 0}
            onClick={() => setOffset(offset - quoteActivityPageSize)}
          >
            Newer
          </button>
          <button
            type="button"
            className={button}
            disabled={!activity.data?.has_more}
            onClick={() => setOffset(offset + quoteActivityPageSize)}
          >
            Older
          </button>
        </div>
      )}
    </section>
  );
}
