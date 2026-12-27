import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router";

import { quoteActivityKey } from "../api/quoteActivity";
import {
  approvalLabels,
  approvalQueryKey,
  fetchQuoteApprovals,
  requestQuoteApproval,
  reviewQuoteApproval,
  type ApprovalDecision,
  type ApprovalRecord,
} from "../api/quoteApprovals";
import type { QuoteDraft } from "../api/quoteTemplates";

const button =
  "min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const field =
  "block w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus-visible:outline-emerald-700";
const label = "block space-y-1 font-medium text-slate-800";
const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function QuoteApprovalPanel({ quote }: { quote: QuoteDraft }) {
  const queryClient = useQueryClient();
  const { hash } = useLocation();
  const panel = useRef<HTMLElement>(null);
  const [note, setNote] = useState("");
  useEffect(() => {
    if (hash === "#quote-approval") panel.current?.scrollIntoView();
  }, [hash]);
  const requests = useQuery({
    queryKey: [...approvalQueryKey, "quote", quote.id],
    queryFn: ({ signal }) => fetchQuoteApprovals(quote.id, signal),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  async function refresh() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: approvalQueryKey }),
      queryClient.invalidateQueries({ queryKey: ["quote-draft", quote.id] }),
      queryClient.invalidateQueries({ queryKey: quoteActivityKey(quote.id) }),
    ]);
  }
  const submit = useMutation({
    mutationFn: () => requestQuoteApproval(quote.id, note),
    onSuccess: async () => {
      setNote("");
      await refresh();
    },
  });
  const current = requests.data?.items[0];

  return (
    <section
      id="quote-approval"
      ref={panel}
      className="min-w-0 scroll-mt-24 space-y-3 rounded-2xl border border-slate-200/90 bg-white p-4 text-sm sm:p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Internal approval</h2>
        {current && (
          <span
            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${current.status === "approved" ? "bg-emerald-50 text-emerald-800" : current.status === "rejected" ? "bg-rose-50 text-rose-800" : "bg-amber-50 text-amber-900"}`}
          >
            {approvalLabels[current.status]}
          </span>
        )}
      </div>
      {requests.isPending && (
        <p role="status" className="text-slate-600">
          Loading approval requests…
        </p>
      )}
      {requests.error && (
        <div className="space-y-2">
          <p role="alert" className="text-rose-700">
            {requests.error.message}
          </p>
          <button type="button" className={button} onClick={() => void requests.refetch()}>
            Try again
          </button>
        </div>
      )}
      {requests.data?.can_issue_without_approval && (
        <p className="text-slate-600">Your role allows you to issue this quote directly.</p>
      )}
      {requests.data && !requests.data.can_issue_without_approval && !current && (
        <p className="text-slate-600">
          {quote.approval_required
            ? "The quote owner must request approval before this quote can be issued."
            : "The quote owner can request a review before issuing."}
        </p>
      )}
      {requests.data?.can_request && (
        <form
          className="space-y-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!submit.isPending) submit.mutate();
          }}
        >
          <label className={label}>
            <span>Note to reviewer (optional)</span>
            <textarea
              className={field}
              rows={2}
              maxLength={2000}
              value={note}
              disabled={submit.isPending}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          {submit.error && (
            <p role="alert" className="text-rose-700">
              {submit.error.message}
            </p>
          )}
          <button className={button} disabled={submit.isPending}>
            {submit.isPending
              ? "Submitting…"
              : current?.status === "rejected"
                ? "Resubmit for approval"
                : "Request approval"}
          </button>
        </form>
      )}
      {current && requests.data?.can_review && (
        <ApprovalReviewForm
          key={current.id}
          quoteId={quote.id}
          request={current}
          onReviewed={refresh}
        />
      )}
      {requests.data && requests.data.items.length > 0 && (
        <ol aria-label="Approval history" className="divide-y divide-slate-100">
          {requests.data.items.map((item) => (
            <li key={item.id} className="space-y-1 py-2">
              <p className="font-semibold text-slate-800">
                Request {item.attempt} · {approvalLabels[item.status]}
              </p>
              <p className="text-slate-600">
                Requested by {item.requester_name} ·{" "}
                <time dateTime={item.requested_at}>
                  {dateTime.format(new Date(item.requested_at))}
                </time>
              </p>
              {item.request_note && (
                <p className="wrap-break-word whitespace-pre-wrap text-slate-800">
                  {item.request_note}
                </p>
              )}
              {item.reviewer_name && item.reviewed_at && (
                <p className="text-slate-600">
                  Reviewed by {item.reviewer_name} ·{" "}
                  <time dateTime={item.reviewed_at}>
                    {dateTime.format(new Date(item.reviewed_at))}
                  </time>
                </p>
              )}
              {item.review_note && (
                <p className="wrap-break-word whitespace-pre-wrap text-slate-800">
                  {item.review_note}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

function ApprovalReviewForm({
  quoteId,
  request,
  onReviewed,
}: {
  quoteId: string;
  request: ApprovalRecord;
  onReviewed: () => Promise<void>;
}) {
  const [decision, setDecision] = useState<ApprovalDecision | "">("");
  const [note, setNote] = useState("");
  const submit = useMutation({
    mutationFn: (selection: ApprovalDecision) =>
      reviewQuoteApproval(quoteId, request.id, selection, note),
    onSuccess: onReviewed,
  });
  return (
    <form
      className="space-y-2 rounded-xl border border-slate-200 p-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (decision && !submit.isPending) submit.mutate(decision);
      }}
    >
      <fieldset disabled={submit.isPending} className="space-y-2">
        <label className={label}>
          <span>Review decision</span>
          <select
            className={field}
            required
            value={decision}
            onChange={(event) => setDecision(event.target.value as ApprovalDecision | "")}
          >
            <option value="">Select a decision</option>
            <option value="approved">Approve quote</option>
            <option value="rejected">Reject quote</option>
          </select>
        </label>
        <label className={label}>
          <span>{decision === "rejected" ? "Reason for rejection" : "Review note (optional)"}</span>
          <textarea
            className={field}
            rows={2}
            required={decision === "rejected"}
            maxLength={2000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
      </fieldset>
      {submit.error && (
        <p role="alert" className="text-rose-700">
          {submit.error.message}
        </p>
      )}
      <button
        className={button}
        disabled={!decision || submit.isPending || (decision === "rejected" && !note.trim())}
      >
        {submit.isPending ? "Recording…" : "Record decision"}
      </button>
    </form>
  );
}
