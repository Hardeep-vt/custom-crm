import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  MessageSquare,
  Pencil,
  Send,
  Trash2,
  UserCheck,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { dealDetailKey, fetchDeal, fetchDealStageHistory } from "../api/deals";
import {
  createDealComment,
  deleteDealComment,
  fetchDealComments,
  updateDealComment,
} from "../api/lead";
import { useAuth } from "../auth/AuthProvider";
import { DealQuotesSection } from "../components/DealQuotesSection";
import { ReassignModal } from "../components/ReassignModal";
import { TaskSummary } from "../components/TaskSummary";
import { VisualTimeline } from "../components/VisualTimeline";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

export function DealDetailsPage() {
  const { dealId = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignNotice, setReassignNotice] = useState<string | null>(null);
  const deal = useQuery({
    queryKey: dealDetailKey(dealId),
    queryFn: ({ signal }) => fetchDeal(dealId, signal),
    enabled: Boolean(dealId),
    staleTime: 0,
    refetchOnWindowFocus: true,
  });
  const history = useQuery({
    queryKey: ["deal-stage-history", dealId],
    queryFn: ({ signal }) => fetchDealStageHistory(dealId, signal),
    enabled: Boolean(dealId),
  });

  if (deal.isPending) return <p className="p-8 text-sm text-slate-500">Loading deal…</p>;
  if (deal.isError || !deal.data) {
    return (
      <div className="space-y-4 rounded-2xl border border-rose-100 bg-white p-8">
        <p role="alert" className="text-sm text-rose-700">{deal.error?.message ?? "Deal not found"}</p>
        <Link to="/deals" className="text-sm font-semibold text-emerald-800">Back to deals</Link>
      </div>
    );
  }

  const record = deal.data;
  const canEdit = user?.role === "lead" || user?.id === record.owner_id;
  const date = record.expected_close_date
    ? new Date(`${record.expected_close_date}T00:00:00`).toLocaleDateString()
    : "Not set";

  return (
    <div className="space-y-6">
      <Link to="/deals" className="inline-flex items-center gap-2 text-sm font-medium text-slate-500 hover:text-emerald-800">
        <ArrowLeft size={15} /> Back to deals
      </Link>
      <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-6 sm:flex-row sm:items-start">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700">Deal</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#14211f]">{record.name}</h1>
          <p className="mt-2 text-sm text-slate-500">{record.company.name}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {user?.role === "lead" && (
            <button
              type="button"
              onClick={() => setReassignOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-100"
            >
              <UserCheck size={15} /> Reassign
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              onClick={() => navigate("/deals", { state: { editDeal: record } })}
              className="rounded-xl bg-[#18342d] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#24483e]"
            >
              Edit deal
            </button>
          )}
        </div>
      </header>

      {reassignNotice && (
        <p
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900"
        >
          <span>{reassignNotice}</span>
          <button type="button" onClick={() => setReassignNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}

      {reassignOpen && (
        <ReassignModal
          mode="deal"
          recordId={record.id}
          recordName={record.name}
          currentOwnerId={record.owner_id}
          onClose={() => setReassignOpen(false)}
          onDone={(summary) => {
            setReassignOpen(false);
            setReassignNotice(summary);
          }}
        />
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <InfoCard
          icon={<Building2 size={17} />}
          label="Company"
          value={record.company.name}
          to={`/companies/${record.company_id}`}
        />
        <InfoCard
          icon={<UserRound size={17} />}
          label="Primary contact"
          value={
            record.primary_contact
              ? `${record.primary_contact.first_name} ${record.primary_contact.last_name}`
              : "Not set"
          }
          to={record.primary_contact_id ? `/contacts/${record.primary_contact_id}` : undefined}
        />
        <InfoCard icon={<UserRound size={17} />} label="Owner" value={record.owner.name} />
        <InfoCard label="Pipeline" value={record.pipeline.name} />
        <InfoCard label="Stage" value={record.stage.name} />
        <InfoCard label="Priority" value={record.priority} />
        <InfoCard label="Amount" value={record.amount == null ? "Not set" : usd.format(Number(record.amount))} />
        <InfoCard icon={<CalendarDays size={17} />} label="Expected close" value={date} />
        <InfoCard label="Created" value={new Date(record.created_at).toLocaleString()} />
        <InfoCard label="Last updated" value={new Date(record.updated_at).toLocaleString()} />
      </section>

      <DealQuotesSection deal={record} />

      <DealCommentsSection dealId={record.id} currentUserId={user?.id} isLead={user?.role === "lead"} />

      <TaskSummary
        companyId={record.company_id}
        contactId={record.primary_contact_id ?? undefined}
        dealId={record.id}
      />

      <VisualTimeline
        scope="deal"
        scopeId={record.id}
        entityName={record.name}
        companyId={record.company_id}
        contactId={record.primary_contact_id ?? undefined}
        dealId={record.id}
      />

      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-800">Stage history</h2>
            <p className="mt-1 text-xs text-slate-500">Recorded stage changes and who made them.</p>
          </div>
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{history.data?.length ?? 0}</span>
        </div>
        {history.isPending ? (
          <p className="mt-5 text-sm text-slate-500">Loading stage history…</p>
        ) : history.isError ? (
          <p role="alert" className="mt-5 text-sm text-rose-700">{history.error.message}</p>
        ) : history.data?.length ? (
          <ol className="mt-5 divide-y divide-slate-100">
            {history.data.map((item) => (
              <li key={item.id} className="flex flex-col justify-between gap-1 py-3 sm:flex-row sm:items-center">
                <p className="text-sm text-slate-700"><span className="font-medium">{item.previous_stage.name}</span><span className="px-2 text-slate-400">→</span><span className="font-semibold">{item.new_stage.name}</span></p>
                <p className="text-xs text-slate-500">{item.changed_by.name} · {new Date(item.changed_at).toLocaleString()}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="mt-5 rounded-xl bg-slate-50 px-4 py-5 text-sm text-slate-500">No stage changes have been recorded yet.</p>
        )}
      </section>
    </div>
  );
}

function DealCommentsSection({
  dealId,
  currentUserId,
  isLead,
}: {
  dealId: string;
  currentUserId?: string;
  isLead: boolean;
}) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);

  const commentsQuery = useQuery({
    queryKey: ["deal-comments", dealId],
    queryFn: ({ signal }) => fetchDealComments(dealId, signal),
  });

  const addMutation = useMutation({
    mutationFn: () => createDealComment(dealId, body),
    onSuccess: async () => {
      setBody("");
      await queryClient.invalidateQueries({ queryKey: ["deal-comments", dealId] });
    },
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error("Select a comment");
      return updateDealComment(dealId, editing.id, editing.body);
    },
    onSuccess: async () => {
      setEditing(null);
      await queryClient.invalidateQueries({ queryKey: ["deal-comments", dealId] });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (commentId: string) => deleteDealComment(dealId, commentId),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["deal-comments", dealId] }),
  });

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <MessageSquare size={16} className="text-emerald-700" />
          <h2 className="text-base font-semibold text-slate-800">
            Deal comments ({commentsQuery.data?.length ?? 0})
          </h2>
        </div>
        <span className="text-xs text-slate-400">Lead ↔ Rep discussion</span>
      </div>

      {commentsQuery.isPending ? (
        <p className="mt-4 text-xs text-slate-500">Loading comments…</p>
      ) : commentsQuery.isError ? (
        <p role="alert" className="mt-4 text-xs text-rose-700">
          {commentsQuery.error.message}
        </p>
      ) : commentsQuery.data.length ? (
        <div className="mt-4 divide-y divide-slate-100">
          {commentsQuery.data.map((comment) => {
            const canManage = isLead || comment.author_id === currentUserId;
            const isEditing = editing?.id === comment.id;
            return (
              <article key={comment.id} className="py-3 first:pt-1">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-slate-800">
                      {comment.author.name}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${
                        comment.author.role === "lead"
                          ? "bg-emerald-50 text-emerald-800"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      {comment.author.role === "lead" ? "Team lead" : "Sales rep"}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {new Date(comment.created_at).toLocaleString()}
                    </span>
                  </div>
                  {canManage && !isEditing && (
                    <div className="flex gap-1">
                      <button
                        type="button"
                        aria-label="Edit comment"
                        onClick={() => setEditing({ id: comment.id, body: comment.body })}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-50 hover:text-emerald-800"
                      >
                        <Pencil size={13} />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete comment"
                        disabled={deleteMutation.isPending}
                        onClick={() => {
                          if (window.confirm("Delete this deal comment?")) {
                            deleteMutation.mutate(comment.id);
                          }
                        }}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 size={13} />
                      </button>
                    </div>
                  )}
                </div>
                {isEditing ? (
                  <div className="mt-2 space-y-2">
                    <textarea
                      rows={3}
                      maxLength={5000}
                      value={editing.body}
                      onChange={(e) => setEditing({ id: comment.id, body: e.target.value })}
                      className="w-full rounded-xl border border-slate-200 p-2.5 text-sm"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditing(null)}
                        className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={!editing.body.trim() || updateMutation.isPending}
                        onClick={() => updateMutation.mutate()}
                        className="rounded-lg bg-[#18342d] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50"
                      >
                        Save
                      </button>
                    </div>
                  </div>
                ) : (
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                    {comment.body}
                  </p>
                )}
              </article>
            );
          })}
        </div>
      ) : (
        <p className="mt-4 rounded-xl bg-slate-50 px-4 py-4 text-xs text-slate-500">
          No comments on this deal yet.
        </p>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          addMutation.mutate();
        }}
        className="mt-4 flex flex-col gap-2.5 border-t border-slate-100 pt-4 sm:flex-row sm:items-end"
      >
        <textarea
          rows={2}
          required
          maxLength={5000}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Leave coaching feedback, deal guidance, or a reply…"
          className="flex-1 rounded-xl border border-slate-200 p-3 text-sm text-slate-700 outline-none focus:border-emerald-600"
        />
        <button
          type="submit"
          disabled={!body.trim() || addMutation.isPending}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#18342d] px-4 text-xs font-semibold text-white hover:bg-[#24483e] disabled:opacity-50"
        >
          <Send size={13} /> Post comment
        </button>
      </form>
      {addMutation.isError && (
        <p role="alert" className="mt-2 text-xs text-rose-700">
          {addMutation.error.message}
        </p>
      )}
    </section>
  );
}

function InfoCard({
  icon,
  label,
  value,
  to,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  to?: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
      <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{icon}{label}</p>
      {to ? (
        <Link to={to} className="mt-2 block text-sm font-semibold text-emerald-800 hover:underline">
          {value}
        </Link>
      ) : (
        <p className="mt-2 text-sm font-semibold capitalize text-slate-800">{value}</p>
      )}
    </div>
  );
}
