import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import {
  approvalPolicyKey,
  approvalQueryKey,
  fetchApprovalPolicy,
  fetchPendingApprovals,
  saveApprovalPolicy,
} from "../api/quoteApprovals";
import { useAuth } from "../auth/AuthProvider";

const panel = "rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const primary =
  "inline-flex min-h-10 items-center justify-center rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const button =
  "min-h-9 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const pageSize = 25;
const timestamp = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

export function QuoteApprovalSettingsPage() {
  const { user } = useAuth();
  return (
    <div className="max-w-4xl space-y-4">
      <Link
        to="/quotes/settings"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800 hover:underline"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to quote settings
      </Link>
      <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
        Quote approvals
      </h1>
      {user?.role === "lead" ? (
        <>
          <ApprovalPolicyEditor />
          <PendingApprovalQueue />
        </>
      ) : (
        <p className={panel + " text-sm text-slate-600"}>
          Quote owners can request approval in Quote Details. Team leads manage the policy and the
          review queue here.
        </p>
      )}
    </div>
  );
}

function ApprovalPolicyEditor() {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<boolean | null>(null);
  const policy = useQuery({
    queryKey: approvalPolicyKey,
    queryFn: ({ signal }) => fetchApprovalPolicy(signal),
  });
  const save = useMutation({
    mutationFn: saveApprovalPolicy,
    onSuccess: async (result) => {
      queryClient.setQueryData(approvalPolicyKey, result);
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["quote-draft"] });
    },
  });
  const required = editing ?? policy.data?.required ?? false;
  return (
    <section className={panel + " space-y-3"}>
      <h2 className="text-base font-semibold text-slate-900">Approval policy</h2>
      {policy.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading policy…
        </p>
      )}
      {policy.error && (
        <p role="alert" className="text-sm text-rose-700">
          {policy.error.message}
        </p>
      )}
      {policy.data && (
        <form
          className="space-y-3 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            if (!save.isPending && required !== policy.data.required) save.mutate(required);
          }}
        >
          <label className="flex items-start gap-2 font-semibold text-slate-800">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-emerald-700"
              checked={required}
              disabled={save.isPending}
              onChange={(event) => {
                setEditing(event.target.checked);
                save.reset();
              }}
            />
            Require approval before sales reps issue quotes
          </label>
          <p className="text-slate-600">
            Team leads can issue their own quotes directly. Rep quotes already submitted for review
            still need approval when this setting is off.
          </p>
          {save.error && (
            <p role="alert" className="text-rose-700">
              {save.error.message}
            </p>
          )}
          {save.isSuccess && (
            <p role="status" className="text-emerald-800">
              Approval policy saved.
            </p>
          )}
          <button
            className={primary}
            disabled={save.isPending || required === policy.data.required}
          >
            {save.isPending ? "Saving…" : "Save policy"}
          </button>
        </form>
      )}
    </section>
  );
}

function PendingApprovalQueue() {
  const [offset, setOffset] = useState(0);
  const pending = useQuery({
    queryKey: [...approvalQueryKey, "pending", offset],
    queryFn: ({ signal }) => fetchPendingApprovals(offset, signal),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  return (
    <section className={panel + " space-y-3 text-sm"}>
      <h2 className="text-base font-semibold text-slate-900">Pending approvals</h2>
      {pending.isPending && (
        <p role="status" className="text-slate-600">
          Loading pending quotes…
        </p>
      )}
      {pending.error && (
        <div className="space-y-2">
          <p role="alert" className="text-rose-700">
            {pending.error.message}
          </p>
          <button type="button" className={button} onClick={() => void pending.refetch()}>
            Try again
          </button>
        </div>
      )}
      {pending.data?.items.length === 0 && (
        <p className="text-slate-600">No pending quotes on this page.</p>
      )}
      {pending.data && pending.data.items.length > 0 && (
        <ul className="divide-y divide-slate-100">
          {pending.data.items.map((item) => (
            <li
              key={item.quote_id}
              className="flex flex-wrap items-center justify-between gap-2 py-3"
            >
              <div className="min-w-0">
                <Link
                  className="wrap-break-word font-semibold text-emerald-800 hover:underline"
                  to={`/quotes/drafts/${item.quote_id}#quote-approval`}
                >
                  {item.number && `${item.number} · `}
                  {item.title}
                </Link>
                <p className="text-slate-600">
                  Requested by {item.requester_name} ·{" "}
                  <time dateTime={item.requested_at}>
                    {timestamp.format(new Date(item.requested_at))}
                  </time>
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {pending.data && (offset > 0 || pending.data.has_more) && (
        <div className="flex gap-2">
          <button
            type="button"
            className={button}
            disabled={offset === 0}
            onClick={() => setOffset(offset - pageSize)}
          >
            Previous
          </button>
          <button
            type="button"
            className={button}
            disabled={!pending.data.has_more}
            onClick={() => setOffset(offset + pageSize)}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
