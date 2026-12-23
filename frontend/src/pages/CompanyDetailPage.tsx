import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BriefcaseBusiness,
  Building2,
  ExternalLink,
  FileText,
  LoaderCircle,
  MessageSquareHeart,
  Pencil,
  Plus,
  Trash2,
  UserCheck,
} from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";

import {
  createCompanyFeedback,
  deleteCompanyFeedback,
  fetchCompanyFeedback,
  type CustomerFeedbackDraft,
} from "../api/activities";
import {
  archiveCompany,
  createCompanyNote,
  deleteCompanyNote,
  fetchCompany,
  fetchCompanyNotes,
  updateCompanyNote,
  type Company,
  type CompanyNote,
} from "../api/companies";
import { fetchContacts, fetchFormerCompanyContacts } from "../api/contacts";
import { fetchDeals } from "../api/deals";
import { useAuth } from "../auth/AuthProvider";
import { ReassignModal } from "../components/ReassignModal";
import { TaskSummary } from "../components/TaskSummary";
import { VisualTimeline } from "../components/VisualTimeline";

type DetailTab = "overview" | "context" | "contacts" | "deals" | "timeline" | "tasks";
const tabs: { id: DetailTab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "context", label: "Company notes" },
  { id: "contacts", label: "Contacts" },
  { id: "deals", label: "Deals" },
  { id: "timeline", label: "Timeline" },
  { id: "tasks", label: "Tasks" },
];
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

export function CompanyDetailPage() {
  const { companyId = "" } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<DetailTab>("overview");
  const [newNote, setNewNote] = useState("");
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [reassignOpen, setReassignOpen] = useState(false);
  const [reassignNotice, setReassignNotice] = useState<string | null>(null);

  const companyQuery = useQuery({
    queryKey: ["company", companyId],
    queryFn: () => fetchCompany(companyId),
  });
  const notesQuery = useQuery({
    queryKey: ["company-notes", companyId],
    queryFn: () => fetchCompanyNotes(companyId),
    enabled: tab === "context",
  });

  async function refreshNotes() {
    await queryClient.invalidateQueries({ queryKey: ["company-notes", companyId] });
  }

  const addNoteMutation = useMutation({
    mutationFn: () => createCompanyNote(companyId, newNote),
    onSuccess: async () => {
      setNewNote("");
      setNoteError(null);
      await refreshNotes();
    },
    onError: (error: Error) => setNoteError(error.message),
  });
  const updateNoteMutation = useMutation({
    mutationFn: () => {
      if (!editing) throw new Error("Choose a note to edit");
      return updateCompanyNote(companyId, editing.id, editing.body);
    },
    onSuccess: async () => {
      setEditing(null);
      setNoteError(null);
      await refreshNotes();
    },
    onError: (error: Error) => setNoteError(error.message),
  });
  const deleteNoteMutation = useMutation({
    mutationFn: (noteId: string) => deleteCompanyNote(companyId, noteId),
    onSuccess: refreshNotes,
    onError: (error: Error) => setNoteError(error.message),
  });
  const archiveMutation = useMutation({
    mutationFn: () => archiveCompany(companyId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["companies"] });
      navigate("/companies", { replace: true });
    },
  });

  if (companyQuery.isPending) {
    return <p className="p-10 text-center text-sm text-slate-500">Loading company…</p>;
  }
  if (companyQuery.isError) {
    return (
      <div role="alert" className="p-10 text-center">
        <p className="text-sm text-rose-700">{companyQuery.error.message}</p>
        <button
          onClick={() => void companyQuery.refetch()}
          className="mt-3 text-sm font-semibold text-emerald-800"
        >
          Try again
        </button>
      </div>
    );
  }
  const company = companyQuery.data;
  const canEditCompany = user?.role === "lead" || company.owner_id === user?.id;

  function removeCompany() {
    if (
      window.confirm(
        `Archive ${company.name}? It will be hidden from the active company list.`,
      )
    ) {
      archiveMutation.mutate();
    }
  }

  return (
    <div className="space-y-6">
      <Link
        to="/companies"
        className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-emerald-800"
      >
        <ArrowLeft size={15} /> All companies
      </Link>
      <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 sm:flex-row sm:items-center sm:p-7">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <Building2 size={22} />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700">
              Company account
            </p>
            <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.04em] text-[#14211f]">
              {company.name}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {company.industry || "Industry not set"}
              {company.city ? ` · ${company.city}` : ""} · Owner: {company.owner.name}
            </p>
          </div>
        </div>
        {canEditCompany && (
          <div className="flex flex-wrap gap-2 sm:shrink-0">
            {user?.role === "lead" && (
              <button
                type="button"
                onClick={() => setReassignOpen(true)}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
              >
                <UserCheck size={14} /> Reassign
              </button>
            )}
            <Link
              to={`/companies/${company.id}/edit`}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Pencil size={14} /> Edit
            </Link>
            <button
              type="button"
              onClick={removeCompany}
              disabled={archiveMutation.isPending}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-rose-200 px-3.5 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
            >
              {archiveMutation.isPending ? (
                <LoaderCircle size={14} className="animate-spin" />
              ) : (
                <Trash2 size={14} />
              )}{" "}
              Archive
            </button>
          </div>
        )}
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
          mode="company"
          recordId={company.id}
          recordName={company.name}
          currentOwnerId={company.owner_id}
          onClose={() => setReassignOpen(false)}
          onDone={(summary) => {
            setReassignOpen(false);
            setReassignNotice(summary);
          }}
        />
      )}

      <nav
        aria-label="Company sections"
        className="flex gap-1 overflow-x-auto border-b border-slate-200"
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`whitespace-nowrap border-b-2 px-4 py-3 text-xs font-semibold transition ${
              tab === item.id
                ? "border-emerald-700 text-emerald-800"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === "overview" && (
        <div className="space-y-5">
          <Overview company={company} />
          <CompanyFeedbackSection companyId={company.id} currentUserId={user?.id} isLead={user?.role === "lead"} />
        </div>
      )}
      {tab === "deals" && <CompanyDeals companyId={company.id} />}
      {tab === "timeline" && (
        <VisualTimeline
          scope="company"
          scopeId={company.id}
          entityName={company.name}
          companyId={company.id}
        />
      )}
      {tab === "tasks" && <TaskSummary companyId={companyId} />}
      {tab === "contacts" && <CompanyContacts companyId={company.id} />}
      {tab === "context" && (
        <section className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              addNoteMutation.mutate();
            }}
            className="h-fit rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6"
          >
            <div className="flex items-center gap-2">
              <FileText size={16} className="text-emerald-700" />
              <h2 className="text-sm font-semibold text-slate-800">Add a company note</h2>
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-500">
              Share useful account context with the team. Any salesperson can add a note to any
              company.
            </p>
            <textarea
              required
              maxLength={5000}
              value={newNote}
              onChange={(event) => setNewNote(event.target.value)}
              placeholder="Add a meeting takeaway, relationship detail, or other useful context…"
              rows={6}
              className="mt-4 w-full resize-y rounded-xl border border-slate-200 p-3.5 text-sm leading-6 text-slate-700 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10"
            />
            <div className="mt-3 flex items-center justify-between">
              <span className="text-[10px] text-slate-400">{newNote.length}/5000</span>
              <button
                type="submit"
                disabled={!newNote.trim() || addNoteMutation.isPending}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#18342d] px-3.5 text-xs font-semibold text-white disabled:opacity-50"
              >
                {addNoteMutation.isPending ? (
                  <LoaderCircle size={14} className="animate-spin" />
                ) : (
                  <Plus size={14} />
                )}{" "}
                Add note
              </button>
            </div>
            {noteError && (
              <p role="alert" className="mt-3 text-xs text-rose-700">
                {noteError}
              </p>
            )}
          </form>
          <div className="space-y-3">
            <div className="flex items-end justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-800">Company notes</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Visible to everyone in the workspace.
                </p>
              </div>
              <button
                onClick={() => void notesQuery.refetch()}
                className="text-xs font-semibold text-emerald-800"
              >
                Refresh
              </button>
            </div>
            {notesQuery.isPending ? (
              <p className="rounded-2xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
                Loading context…
              </p>
            ) : notesQuery.isError ? (
              <p
                role="alert"
                className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700"
              >
                {notesQuery.error.message}
              </p>
            ) : notesQuery.data?.length ? (
              notesQuery.data.map((note) => (
                <NoteCard
                  key={note.id}
                  note={note}
                  currentUserId={user?.id}
                  isLead={user?.role === "lead"}
                  editing={editing}
                  setEditing={setEditing}
                  onSave={() => updateNoteMutation.mutate()}
                  onCancel={() => setEditing(null)}
                  onDelete={() => {
                    if (window.confirm("Delete this context note?")) {
                      deleteNoteMutation.mutate(note.id);
                    }
                  }}
                  saving={updateNoteMutation.isPending}
                  deleting={deleteNoteMutation.isPending}
                />
              ))
            ) : (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                <p className="text-sm font-semibold text-slate-700">No context notes yet</p>
                <p className="mt-1 text-xs text-slate-500">
                  Add the first note to give teammates more context.
                </p>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

function CompanyDeals({ companyId }: { companyId: string }) {
  const dealsQuery = useQuery({
    queryKey: ["deals", { company_id: companyId }],
    queryFn: ({ signal }) => fetchDeals({ company_id: companyId, limit: 100 }, signal),
  });
  const items = dealsQuery.data?.items ?? [];
  const openDeals = items.filter((d) => !d.stage.is_won && !d.stage.is_lost);
  const wonDeals = items.filter((d) => d.stage.is_won);
  const openValue = openDeals.reduce((sum, d) => sum + Number(d.amount ?? 0), 0);
  const wonValue = wonDeals.reduce((sum, d) => sum + Number(d.amount ?? 0), 0);

  return (
    <div className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
            Total deals
          </p>
          <p className="mt-2 text-2xl font-semibold text-slate-800">{items.length}</p>
          <p className="mt-1 text-xs text-slate-500">{openDeals.length} active in pipeline</p>
        </div>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
            Open pipeline (USD)
          </p>
          <p className="mt-2 text-2xl font-semibold text-slate-800">{usd.format(openValue)}</p>
          <p className="mt-1 text-xs text-slate-500">Current active opportunities</p>
        </div>
        <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700">
            Closed won (USD)
          </p>
          <p className="mt-2 text-2xl font-semibold text-emerald-900">{usd.format(wonValue)}</p>
          <p className="mt-1 text-xs text-emerald-700">{wonDeals.length} won deal(s)</p>
        </div>
      </div>

      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">Company deals & stage status</h2>
            <p className="mt-1 text-xs text-slate-500">
              Live status synced with the Deals list and Kanban pipeline board.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              to="/pipeline"
              className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Open pipeline board
            </Link>
            <Link
              to={`/deals?company_id=${companyId}`}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#18342d] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#24483e]"
            >
              <Plus size={14} /> Add deal
            </Link>
          </div>
        </div>
        {dealsQuery.isPending ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading deals…</p>
        ) : dealsQuery.isError ? (
          <p role="alert" className="p-8 text-center text-sm text-rose-700">
            {dealsQuery.error.message}
          </p>
        ) : items.length ? (
          <div className="divide-y divide-slate-100">
            {items.map((deal) => {
              const stageBadge = deal.stage.is_won
                ? "bg-emerald-100 text-emerald-900"
                : deal.stage.is_lost
                  ? "bg-rose-100 text-rose-800"
                  : "bg-amber-50 text-amber-900";
              return (
                <Link
                  key={deal.id}
                  to={`/deals/${deal.id}`}
                  className="flex flex-col justify-between gap-3 px-5 py-4 transition hover:bg-emerald-50/30 sm:flex-row sm:items-center"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-800">{deal.name}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${stageBadge}`}
                      >
                        {deal.stage.name}
                      </span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold capitalize text-slate-600">
                        {deal.priority}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {deal.pipeline.name} · Owner: {deal.owner.name}
                      {deal.primary_contact
                        ? ` · Contact: ${deal.primary_contact.first_name} ${deal.primary_contact.last_name}`
                        : ""}
                      {deal.expected_close_date
                        ? ` · Close: ${new Date(`${deal.expected_close_date}T00:00:00`).toLocaleDateString()}`
                        : ""}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-semibold text-slate-800">
                      {deal.amount == null ? "—" : usd.format(Number(deal.amount))}
                    </p>
                    <p className="mt-0.5 text-[11px] text-emerald-800">View deal →</p>
                  </div>
                </Link>
              );
            })}
          </div>
        ) : (
          <div className="flex min-h-48 flex-col items-center justify-center p-8 text-center">
            <BriefcaseBusiness size={22} className="text-slate-400" />
            <p className="mt-3 text-sm font-semibold text-slate-700">No deals for this company yet</p>
            <p className="mt-1 text-xs text-slate-500">
              Create an opportunity to track it across the sales pipeline.
            </p>
          </div>
        )}
      </section>
    </div>
  );
}

function CompanyFeedbackSection({
  companyId,
  currentUserId,
  isLead,
}: {
  companyId: string;
  currentUserId?: string;
  isLead: boolean;
}) {
  const queryClient = useQueryClient();
  const [sentiment, setSentiment] = useState<CustomerFeedbackDraft["sentiment"]>("positive");
  const [rating, setRating] = useState("5");
  const [recordedAt, setRecordedAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [summary, setSummary] = useState("");

  const feedbackQuery = useQuery({
    queryKey: ["company-feedback", companyId],
    queryFn: ({ signal }) => fetchCompanyFeedback(companyId, signal),
  });

  const addMutation = useMutation({
    mutationFn: () =>
      createCompanyFeedback(companyId, {
        sentiment,
        rating: rating ? Number(rating) : null,
        summary,
        recorded_at: recordedAt,
      }),
    onSuccess: async () => {
      setSummary("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["company-feedback", companyId] }),
        queryClient.invalidateQueries({ queryKey: ["timeline", "company", companyId] }),
      ]);
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (feedbackId: string) => deleteCompanyFeedback(companyId, feedbackId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["company-feedback", companyId] }),
        queryClient.invalidateQueries({ queryKey: ["timeline", "company", companyId] }),
      ]);
    },
  });

  return (
    <section className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          addMutation.mutate();
        }}
        className="h-fit rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6"
      >
        <div className="flex items-center gap-2">
          <MessageSquareHeart size={16} className="text-emerald-700" />
          <h2 className="text-sm font-semibold text-slate-800">Record customer feedback</h2>
        </div>
        <p className="mt-1.5 text-xs leading-5 text-slate-500">
          Capture product feedback and satisfaction alongside the account&apos;s customer-since date.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <label className="text-xs font-semibold text-slate-700">
            Sentiment
            <select
              value={sentiment}
              onChange={(e) => setSentiment(e.target.value as CustomerFeedbackDraft["sentiment"])}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs"
            >
              <option value="positive">Positive</option>
              <option value="neutral">Neutral</option>
              <option value="negative">Negative</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Rating (1–5)
            <select
              value={rating}
              onChange={(e) => setRating(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs"
            >
              <option value="5">5 / 5</option>
              <option value="4">4 / 5</option>
              <option value="3">3 / 5</option>
              <option value="2">2 / 5</option>
              <option value="1">1 / 5</option>
              <option value="">No score</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Date
            <input
              type="date"
              required
              value={recordedAt}
              onChange={(e) => setRecordedAt(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs"
            />
          </label>
        </div>
        <textarea
          required
          rows={3}
          maxLength={5000}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          placeholder="What feedback did the customer share about onboarding, pricing, or product usage?"
          className="mt-3 w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-700 outline-none focus:border-emerald-600"
        />
        <div className="mt-3 flex items-center justify-between">
          {addMutation.isError ? (
            <span role="alert" className="text-xs text-rose-700">
              {addMutation.error.message}
            </span>
          ) : (
            <span />
          )}
          <button
            type="submit"
            disabled={!summary.trim() || addMutation.isPending}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-[#18342d] px-3.5 text-xs font-semibold text-white disabled:opacity-50"
          >
            <Plus size={14} /> Save feedback
          </button>
        </div>
      </form>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
        <h2 className="text-sm font-semibold text-slate-800">Customer feedback history</h2>
        <p className="mt-1 text-xs text-slate-500">
          Manually logged customer sentiment and product feedback.
        </p>
        {feedbackQuery.isPending ? (
          <p className="mt-4 text-xs text-slate-500">Loading feedback…</p>
        ) : feedbackQuery.isError ? (
          <p role="alert" className="mt-4 text-xs text-rose-700">
            {feedbackQuery.error.message}
          </p>
        ) : feedbackQuery.data.length ? (
          <div className="mt-4 divide-y divide-slate-100">
            {feedbackQuery.data.map((item) => {
              const badge =
                item.sentiment === "positive"
                  ? "bg-emerald-50 text-emerald-800"
                  : item.sentiment === "negative"
                    ? "bg-rose-50 text-rose-700"
                    : "bg-slate-100 text-slate-700";
              const canDelete = isLead || item.author_id === currentUserId;
              return (
                <article key={item.id} className="py-3 first:pt-1 last:pb-1">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold capitalize ${badge}`}
                      >
                        {item.sentiment}
                      </span>
                      {item.rating != null && (
                        <span className="text-xs font-semibold text-amber-600">
                          {item.rating}/5 ★
                        </span>
                      )}
                      <span className="text-xs text-slate-400">
                        {new Date(`${item.recorded_at}T00:00:00`).toLocaleDateString()} ·{" "}
                        {item.author.name}
                      </span>
                    </div>
                    {canDelete && (
                      <button
                        type="button"
                        aria-label="Delete feedback"
                        disabled={deleteMutation.isPending}
                        onClick={() => {
                          if (window.confirm("Delete this feedback entry?")) {
                            deleteMutation.mutate(item.id);
                          }
                        }}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 size={13} />
                      </button>
                    )}
                  </div>
                  <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-slate-700">
                    {item.summary}
                  </p>
                </article>
              );
            })}
          </div>
        ) : (
          <p className="mt-4 rounded-xl bg-slate-50 px-4 py-5 text-xs text-slate-500">
            No customer feedback recorded yet.
          </p>
        )}
      </div>
    </section>
  );
}

function Overview({ company }: { company: Company }) {
  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-7">
      <h2 className="text-sm font-semibold text-slate-800">Company overview</h2>
      <dl className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
        <Info label="Owner" value={company.owner.name} />
        <Info label="Industry" value={company.industry} />
        <Info label="City" value={company.city} />
        <Info label="Employee count" value={company.employee_count?.toLocaleString()} />
        <Info label="Expected team size" value={company.expected_team_size?.toLocaleString()} />
        <Info
          label="Annual revenue (USD)"
          value={
            company.annual_revenue == null ? null : usd.format(Number(company.annual_revenue))
          }
        />
        <Info label="Timezone" value={company.timezone} />
        <Info
          label="Customer since"
          value={
            company.customer_since
              ? new Date(`${company.customer_since}T00:00:00`).toLocaleDateString()
              : null
          }
        />
        <Info label="Website" value={company.website} href={company.website} />
        <Info label="LinkedIn" value={company.linkedin_url} href={company.linkedin_url} />
      </dl>
    </section>
  );
}

function CompanyContacts({ companyId }: { companyId: string }) {
  const contactsQuery = useQuery({
    queryKey: ["contacts", { company_id: companyId }],
    queryFn: () => fetchContacts({ company_id: companyId, limit: 100 }),
  });
  const formerQuery = useQuery({
    queryKey: ["former-contacts", companyId],
    queryFn: () => fetchFormerCompanyContacts(companyId),
  });
  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">Current contacts</h2>
            <p className="mt-1 text-xs text-slate-500">People associated with this company.</p>
          </div>
          <Link
            to={`/contacts/new?company_id=${companyId}`}
            className="rounded-xl bg-[#18342d] px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-[#24483e]"
          >
            Add contact
          </Link>
        </div>
        {contactsQuery.isPending ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading contacts…</p>
        ) : contactsQuery.isError ? (
          <p role="alert" className="p-8 text-center text-sm text-rose-700">
            {contactsQuery.error.message}
          </p>
        ) : contactsQuery.data.items.length ? (
          <div className="divide-y divide-slate-100">
            {contactsQuery.data.items.map((contact) => (
              <Link
                key={contact.id}
                to={`/contacts/${contact.id}`}
                className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-emerald-50/30"
              >
                <span>
                  <span className="block text-sm font-semibold text-slate-800">
                    {contact.first_name} {contact.last_name}
                  </span>
                  <span className="mt-1 block text-xs text-slate-500">
                    {contact.position || "Position not set"}
                  </span>
                </span>
                <span className="text-xs text-emerald-800">View</span>
              </Link>
            ))}
          </div>
        ) : (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-600">No current contacts.</p>
          </div>
        )}
      </section>
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-800">Past contacts</h2>
          <p className="mt-1 text-xs text-slate-500">
            People who have moved on to another company.
          </p>
        </div>
        {formerQuery.isPending ? (
          <p className="p-8 text-center text-sm text-slate-500">Loading past contacts…</p>
        ) : formerQuery.isError ? (
          <p role="alert" className="p-8 text-center text-sm text-rose-700">
            {formerQuery.error.message}
          </p>
        ) : formerQuery.data.length ? (
          <div className="divide-y divide-slate-100">
            {formerQuery.data.map((contact) => (
              <Link
                key={contact.id}
                to={`/contacts/${contact.id}`}
                className="flex items-center justify-between gap-3 px-5 py-4 hover:bg-emerald-50/30"
              >
                <span>
                  <span className="block text-sm font-semibold text-slate-800">
                    {contact.first_name} {contact.last_name}
                  </span>
                  <span className="mt-1 block text-xs text-slate-500">
                    Now at {contact.company?.name || "no company"}
                  </span>
                </span>
                <span className="text-xs text-emerald-800">View</span>
              </Link>
            ))}
          </div>
        ) : (
          <div className="p-8 text-center">
            <p className="text-sm text-slate-600">No past contacts.</p>
          </div>
        )}
      </section>
    </div>
  );
}

function Info({
  label,
  value,
  href,
}: {
  label: string;
  value?: string | number | null;
  href?: string | null;
}) {
  return (
    <div>
      <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{label}</dt>
      <dd className="mt-1.5 break-words text-sm text-slate-700">
        {href && value ? (
          <a
            href={href}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 text-emerald-800 hover:underline"
          >
            {value}
            <ExternalLink size={12} />
          </a>
        ) : (
          value || "—"
        )}
      </dd>
    </div>
  );
}

function NoteCard({
  note,
  currentUserId,
  isLead,
  editing,
  setEditing,
  onSave,
  onCancel,
  onDelete,
  saving,
  deleting,
}: {
  note: CompanyNote;
  currentUserId?: string;
  isLead: boolean;
  editing: { id: string; body: string } | null;
  setEditing: (value: { id: string; body: string } | null) => void;
  onSave: () => void;
  onCancel: () => void;
  onDelete: () => void;
  saving: boolean;
  deleting: boolean;
}) {
  const canManage = isLead || note.author_id === currentUserId;
  const isEditing = editing?.id === note.id;
  return (
    <article className="rounded-2xl border border-slate-200/80 bg-white p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold text-slate-700">{note.author.name}</p>
          <p className="mt-1 text-[10px] text-slate-400">
            {new Date(note.created_at).toLocaleString()}
            {note.updated_at !== note.created_at ? " · edited" : ""}
          </p>
        </div>
        {canManage && !isEditing && (
          <div className="flex gap-1">
            <button
              type="button"
              aria-label="Edit context note"
              onClick={() => setEditing({ id: note.id, body: note.body })}
              className="rounded-lg p-2 text-slate-400 hover:bg-slate-50 hover:text-emerald-800"
            >
              <Pencil size={14} />
            </button>
            <button
              type="button"
              aria-label="Delete context note"
              onClick={onDelete}
              disabled={deleting}
              className="rounded-lg p-2 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
            >
              <Trash2 size={14} />
            </button>
          </div>
        )}
      </div>
      {isEditing ? (
        <div className="mt-3">
          <textarea
            maxLength={5000}
            value={editing.body}
            onChange={(event) => setEditing({ id: note.id, body: event.target.value })}
            rows={4}
            className="w-full rounded-xl border border-slate-200 p-3 text-sm leading-6 outline-none focus:border-emerald-600"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg px-3 py-2 text-xs font-semibold text-slate-500"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!editing.body.trim() || saving}
              onClick={onSave}
              className="rounded-lg bg-[#18342d] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>
        </div>
      ) : (
        <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-slate-600">{note.body}</p>
      )}
    </article>
  );
}
