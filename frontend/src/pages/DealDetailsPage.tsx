import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  CalendarDays,
  LoaderCircle,
  MessageSquare,
  Pencil,
  Send,
  Trash2,
  UserCheck,
  UserRound,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { fetchContacts } from "../api/contacts";
import {
  fetchDeal,
  fetchDealStageHistory,
  fetchDeals,
  fetchPipelines,
  moveDeal,
} from "../api/deals";
import type { DealStageHistory } from "../api/deals";
import {
  createDealComment,
  deleteDealComment,
  fetchDealComments,
  updateDealComment,
} from "../api/lead";
import { useAuth } from "../auth/AuthProvider";
import { ReassignModal } from "../components/ReassignModal";
import { TaskSummary } from "../components/TaskSummary";
import { VisualTimeline } from "../components/VisualTimeline";

type DetailTab = "overview" | "notes" | "contacts" | "deals" | "timeline";
const tabs: { id: DetailTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "notes", label: "Notes" },
  { id: "contacts", label: "Contacts" },
  { id: "deals", label: "Deals" },
  { id: "timeline", label: "Timeline" },
];

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

export function DealDetailsPage() {
  const { dealId = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<DetailTab>("overview");
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignNotice, setReassignNotice] = useState<string | null>(null);
  const deal = useQuery({
    queryKey: ["deal", dealId],
    queryFn: ({ signal }) => fetchDeal(dealId, signal),
    enabled: Boolean(dealId),
  });
  const history = useQuery({
    queryKey: ["deal-stage-history", dealId],
    queryFn: ({ signal }) => fetchDealStageHistory(dealId, signal),
    enabled: Boolean(dealId),
  });
  const pipelines = useQuery({
    queryKey: ["pipelines"],
    queryFn: ({ signal }) => fetchPipelines(signal),
    enabled: tab === "overview",
  });

  const stageMutation = useMutation({
    mutationFn: (stageId: string) => moveDeal(dealId, stageId),
    onSuccess: async (updatedDeal) => {
      queryClient.setQueryData(["deal", dealId], updatedDeal);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["deal-stage-history", dealId] }),
        queryClient.invalidateQueries({ queryKey: ["deals"] }),
        queryClient.invalidateQueries({ queryKey: ["timeline"] }),
      ]);
    },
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
  const pipeline = pipelines.data?.find((item) => item.id === record.pipeline_id);
  const stages = [...(pipeline?.stages ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  const currentStageIndex = stages.findIndex((stage) => stage.id === record.stage_id);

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
            <button type="button" onClick={() => setReassignOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-100">
              <UserCheck size={15} /> Reassign
            </button>
          )}
          {canEdit && (
            <button type="button" onClick={() => navigate("/deals", { state: { editDeal: record } })} className="rounded-xl bg-[#18342d] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#24483e]">
              Edit deal
            </button>
          )}
        </div>
      </header>

      {reassignNotice && (
        <p role="status" className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900">
          <span>{reassignNotice}</span>
          <button type="button" onClick={() => setReassignNotice(null)} className="underline">Dismiss</button>
        </p>
      )}
      {reassignOpen && (
        <ReassignModal mode="deal" recordId={record.id} recordName={record.name} currentOwnerId={record.owner_id} onClose={() => setReassignOpen(false)} onDone={(summary) => { setReassignOpen(false); setReassignNotice(summary); }} />
      )}

      <nav aria-label="Deal sections" className="flex gap-1 overflow-x-auto border-b border-slate-200">
        {tabs.map((item) => (
          <button key={item.id} type="button" onClick={() => setTab(item.id)} className={`whitespace-nowrap border-b-2 px-4 py-3 text-xs font-semibold transition ${tab === item.id ? "border-emerald-700 text-emerald-800" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
            {item.label}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="space-y-5">
          <StageTracker stages={stages} currentStageIndex={currentStageIndex} currentStageId={record.stage_id} canEdit={canEdit} isLoading={pipelines.isPending} isError={pipelines.isError} error={pipelines.error?.message} isUpdating={stageMutation.isPending} updateError={stageMutation.error?.message} onSelect={(stageId) => stageMutation.mutate(stageId)} />
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <InfoCard icon={<Building2 size={17} />} label="Company" value={record.company.name} to={`/companies/${record.company_id}`} />
            <InfoCard icon={<UserRound size={17} />} label="Primary contact" value={record.primary_contact ? `${record.primary_contact.first_name} ${record.primary_contact.last_name}` : "Not set"} to={record.primary_contact_id ? `/contacts/${record.primary_contact_id}` : undefined} />
            <InfoCard icon={<UserRound size={17} />} label="Owner" value={record.owner.name} />
            <InfoCard label="Pipeline" value={record.pipeline.name} />
            <InfoCard label="Stage" value={record.stage.name} />
            <InfoCard label="Priority" value={record.priority} />
            <InfoCard label="Amount" value={record.amount == null ? "Not set" : usd.format(Number(record.amount))} />
            <InfoCard icon={<CalendarDays size={17} />} label="Expected close" value={date} />
            <InfoCard label="Created" value={new Date(record.created_at).toLocaleString()} />
            <InfoCard label="Last updated" value={new Date(record.updated_at).toLocaleString()} />
          </section>
          <TaskSummary companyId={record.company_id} contactId={record.primary_contact_id ?? undefined} dealId={record.id} />
        </div>
      )}
      {tab === "notes" && <DealCommentsSection dealId={record.id} currentUserId={user?.id} isLead={user?.role === "lead"} />}
      {tab === "contacts" && <DealContacts companyId={record.company_id} primaryContactId={record.primary_contact_id} />}
      {tab === "deals" && <RelatedDeals companyId={record.company_id} currentDealId={record.id} />}
      {tab === "timeline" && (
        <div className="space-y-5">
          <VisualTimeline scope="deal" scopeId={record.id} entityName={record.name} companyId={record.company_id} contactId={record.primary_contact_id ?? undefined} dealId={record.id} />
          <StageHistory history={history.data ?? []} isLoading={history.isPending} error={history.error?.message} />
        </div>
      )}
    </div>
  );
}

function StageTracker({
  stages,
  currentStageIndex,
  currentStageId,
  canEdit,
  isLoading,
  isError,
  error,
  isUpdating,
  updateError,
  onSelect,
}: {
  stages: { id: string; name: string }[];
  currentStageIndex: number;
  currentStageId: string;
  canEdit: boolean;
  isLoading: boolean;
  isError: boolean;
  error?: string;
  isUpdating: boolean;
  updateError?: string;
  onSelect: (stageId: string) => void;
}) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold text-slate-800">Sales stage</h2>
          <p className="mt-1 text-xs text-slate-500">Move this deal through its configured pipeline stages.</p>
        </div>
        {isUpdating && <span className="inline-flex items-center gap-1.5 text-xs text-slate-500"><LoaderCircle size={13} className="animate-spin" /> Saving stage…</span>}
      </div>
      {isLoading ? <p className="mt-5 text-sm text-slate-500">Loading pipeline stages…</p> : isError ? <p role="alert" className="mt-5 text-sm text-rose-700">{error ?? "Could not load pipeline stages"}</p> : stages.length ? (
        <div className="mt-5 overflow-x-auto pb-1">
        <ol aria-label="Deal pipeline stages" className="grid min-w-max gap-2" style={{ gridTemplateColumns: `repeat(${stages.length}, minmax(120px, 1fr))` }}>
          {stages.map((stage, index) => {
            const isCurrent = stage.id === currentStageId;
            const isComplete = currentStageIndex >= 0 && index < currentStageIndex;
            const style = isCurrent ? "border-emerald-700 bg-emerald-700 text-white" : isComplete ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-500";
            return (
              <li key={stage.id} className="min-w-0">
                <button type="button" disabled={!canEdit || isUpdating || isCurrent} aria-current={isCurrent ? "step" : undefined} onClick={() => onSelect(stage.id)} className={`flex min-h-12 w-full items-center justify-center rounded-xl border px-2 py-2 text-center text-xs font-semibold transition disabled:cursor-default ${style} ${canEdit && !isCurrent ? "hover:border-emerald-500" : ""}`}>
                  <span className="truncate">{stage.name}</span>
                </button>
              </li>
            );
          })}
        </ol>
        </div>
      ) : <p className="mt-5 text-sm text-slate-500">No stages are configured for this pipeline.</p>}
      {!canEdit && !isLoading && <p className="mt-3 text-xs text-slate-500">Only the deal owner or a team lead can change this stage.</p>}
      {updateError && <p role="alert" className="mt-3 text-xs text-rose-700">{updateError}</p>}
    </section>
  );
}

function DealContacts({ companyId, primaryContactId }: { companyId: string; primaryContactId: string | null }) {
  const contacts = useQuery({
    queryKey: ["contacts", "deal-company", companyId],
    queryFn: ({ signal }) => fetchContacts({ company_id: companyId, limit: 100 }, signal),
  });
  if (contacts.isPending) return <SectionCard title="Contacts"><p className="text-sm text-slate-500">Loading company contacts…</p></SectionCard>;
  if (contacts.isError) return <SectionCard title="Contacts"><p role="alert" className="text-sm text-rose-700">{contacts.error.message}</p></SectionCard>;
  return <SectionCard title="Contacts">
    {contacts.data.items.length ? <ul className="divide-y divide-slate-100">{contacts.data.items.map((contact) => <li key={contact.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0">
      <div><Link to={`/contacts/${contact.id}`} className="text-sm font-semibold text-emerald-800 hover:underline">{contact.first_name} {contact.last_name}</Link><p className="mt-1 text-xs text-slate-500">{contact.position || contact.role || "Contact"}{contact.email ? ` · ${contact.email}` : ""}</p></div>
      {contact.id === primaryContactId && <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800">Primary contact</span>}
    </li>)}</ul> : <p className="text-sm text-slate-500">No active contacts are linked to this deal’s company.</p>}
  </SectionCard>;
}

function RelatedDeals({ companyId, currentDealId }: { companyId: string; currentDealId: string }) {
  const deals = useQuery({
    queryKey: ["deals", "company", companyId],
    queryFn: ({ signal }) => fetchDeals({ company_id: companyId, limit: 100 }, signal),
  });
  if (deals.isPending) return <SectionCard title="Company deals"><p className="text-sm text-slate-500">Loading related deals…</p></SectionCard>;
  if (deals.isError) return <SectionCard title="Company deals"><p role="alert" className="text-sm text-rose-700">{deals.error.message}</p></SectionCard>;
  const related = deals.data.items.filter((item) => item.id !== currentDealId);
  return <SectionCard title="Other deals for this company">
    {related.length ? <ul className="divide-y divide-slate-100">{related.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3 first:pt-0"><Link to={`/deals/${item.id}`} className="text-sm font-semibold text-emerald-800 hover:underline">{item.name}</Link><span className="text-xs text-slate-500">{item.stage.name}</span></li>)}</ul> : <p className="text-sm text-slate-500">No other active deals are linked to this company.</p>}
  </SectionCard>;
}

function StageHistory({ history, isLoading, error }: { history: DealStageHistory[]; isLoading: boolean; error?: string }) {
  return <SectionCard title="Stage history">
    {isLoading ? <p className="text-sm text-slate-500">Loading stage history…</p> : error ? <p role="alert" className="text-sm text-rose-700">{error}</p> : history.length ? <ol className="divide-y divide-slate-100">{history.map((item) => <li key={item.id} className="flex flex-col justify-between gap-1 py-3 first:pt-0 sm:flex-row sm:items-center"><p className="text-sm text-slate-700"><span className="font-medium">{item.previous_stage.name}</span><span className="px-2 text-slate-400">→</span><span className="font-semibold">{item.new_stage.name}</span></p><p className="text-xs text-slate-500">{item.changed_by.name} · {new Date(item.changed_at).toLocaleString()}</p></li>)}</ol> : <p className="text-sm text-slate-500">No stage changes have been recorded yet.</p>}
  </SectionCard>;
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6"><h2 className="mb-4 text-base font-semibold text-slate-800">{title}</h2>{children}</section>;
}

function DealCommentsSection({ dealId, currentUserId, isLead }: { dealId: string; currentUserId?: string; isLead: boolean }) {
  const queryClient = useQueryClient();
  const [body, setBody] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const commentsQuery = useQuery({ queryKey: ["deal-comments", dealId], queryFn: ({ signal }) => fetchDealComments(dealId, signal) });
  const addMutation = useMutation({ mutationFn: () => createDealComment(dealId, body), onSuccess: async () => { setBody(""); await queryClient.invalidateQueries({ queryKey: ["deal-comments", dealId] }); } });
  const updateMutation = useMutation({ mutationFn: () => { if (!editing) throw new Error("Select a comment"); return updateDealComment(dealId, editing.id, editing.body); }, onSuccess: async () => { setEditing(null); await queryClient.invalidateQueries({ queryKey: ["deal-comments", dealId] }); } });
  const deleteMutation = useMutation({ mutationFn: (commentId: string) => deleteDealComment(dealId, commentId), onSuccess: () => queryClient.invalidateQueries({ queryKey: ["deal-comments", dealId] }) });
  return <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
    <div className="mb-4 flex items-center gap-2"><MessageSquare size={16} className="text-emerald-700" /><h2 className="text-base font-semibold text-slate-800">Deal notes and discussion</h2></div>
    {commentsQuery.isPending ? <p className="text-sm text-slate-500">Loading notes…</p> : commentsQuery.isError ? <p role="alert" className="text-sm text-rose-700">{commentsQuery.error.message}</p> : commentsQuery.data.length ? <div className="divide-y divide-slate-100">{commentsQuery.data.map((comment) => {
      const canManage = isLead || comment.author_id === currentUserId;
      const isEditing = editing?.id === comment.id;
      return <article key={comment.id} className="py-3 first:pt-0"><div className="flex items-start justify-between gap-3"><div><span className="text-xs font-semibold text-slate-800">{comment.author.name}</span><span className="ml-2 text-[11px] text-slate-400">{new Date(comment.created_at).toLocaleString()}</span></div>{canManage && !isEditing && <div className="flex gap-1"><button type="button" aria-label="Edit note" onClick={() => setEditing({ id: comment.id, body: comment.body })} className="rounded-lg p-1.5 text-slate-400 hover:text-emerald-800"><Pencil size={13} /></button><button type="button" aria-label="Delete note" disabled={deleteMutation.isPending} onClick={() => { if (window.confirm("Delete this deal note?")) deleteMutation.mutate(comment.id); }} className="rounded-lg p-1.5 text-slate-400 hover:text-rose-700"><Trash2 size={13} /></button></div>}</div>
        {isEditing ? <div className="mt-2 space-y-2"><textarea rows={3} maxLength={5000} value={editing.body} onChange={(event) => setEditing({ id: comment.id, body: event.target.value })} className="w-full rounded-xl border border-slate-200 p-2.5 text-sm" /><div className="flex justify-end gap-2"><button type="button" onClick={() => setEditing(null)} className="rounded-lg px-3 py-1.5 text-xs font-semibold text-slate-500">Cancel</button><button type="button" disabled={!editing.body.trim() || updateMutation.isPending} onClick={() => updateMutation.mutate()} className="rounded-lg bg-[#18342d] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-50">Save</button></div>{updateMutation.isError && <p role="alert" className="text-xs text-rose-700">{updateMutation.error.message}</p>}</div> : <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">{comment.body}</p>}</article>;
    })}</div> : <p className="rounded-xl bg-slate-50 px-4 py-4 text-sm text-slate-500">No notes have been added to this deal yet.</p>}
    <form onSubmit={(event) => { event.preventDefault(); addMutation.mutate(); }} className="mt-4 flex flex-col gap-2.5 border-t border-slate-100 pt-4 sm:flex-row sm:items-end"><textarea rows={2} required maxLength={5000} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Add a note or discussion update…" className="flex-1 rounded-xl border border-slate-200 p-3 text-sm text-slate-700 outline-none focus:border-emerald-600" /><button type="submit" disabled={!body.trim() || addMutation.isPending} className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-[#18342d] px-4 text-xs font-semibold text-white hover:bg-[#24483e] disabled:opacity-50"><Send size={13} /> Add note</button></form>
    {addMutation.isError && <p role="alert" className="mt-2 text-xs text-rose-700">{addMutation.error.message}</p>}
  </section>;
}

function InfoCard({ icon, label, value, to }: { icon?: React.ReactNode; label: string; value: string; to?: string }) {
  return <div className="rounded-2xl border border-slate-200/80 bg-white p-4"><p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{icon}{label}</p>{to ? <Link to={to} className="mt-2 block text-sm font-semibold text-emerald-800 hover:underline">{value}</Link> : <p className="mt-2 text-sm font-semibold capitalize text-slate-800">{value}</p>}</div>;
}
