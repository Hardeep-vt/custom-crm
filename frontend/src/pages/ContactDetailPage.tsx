import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  BriefcaseBusiness,
  Clock,
  ContactRound,
  ExternalLink,
  Mail,
  Pencil,
  Search,
} from "lucide-react";
import { useState } from "react";
import { Link, useLocation, useParams } from "react-router";

import { fetchContactResponsePatterns } from "../api/activities";
import { fetchCompanies } from "../api/companies";
import { fetchContact, fetchContactHistory, moveContact, type Contact } from "../api/contacts";
import { fetchDeals } from "../api/deals";
import { snoozeContactFollowup } from "../api/notifications";
import { useAuth } from "../auth/AuthProvider";
import { TaskSummary } from "../components/TaskSummary";
import { VisualTimeline } from "../components/VisualTimeline";
import { ContactNotes } from "./ContactNotes";

type Tab = "overview" | "notes" | "timeline" | "tasks";
const tabs: { id: Tab; label: string }[] = [
  { id: "overview", label: "Overview" },
  { id: "notes", label: "Notes" },
  { id: "timeline", label: "Timeline" },
  { id: "tasks", label: "Tasks" },
];

export function ContactDetailPage() {
  const { contactId = "" } = useParams();
  const location = useLocation();
  const { user } = useAuth();
  const [tab, setTab] = useState<Tab>("overview");
  const [showMoveForm, setShowMoveForm] = useState(false);
  const [moveSearch, setMoveSearch] = useState("");
  const [selectedCompany, setSelectedCompany] = useState<{ id: string; name: string } | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["contact", contactId],
    queryFn: () => fetchContact(contactId),
  });
  const historyQuery = useQuery({
    queryKey: ["contact-history", contactId],
    queryFn: () => fetchContactHistory(contactId),
  });
  const companiesQuery = useQuery({
    queryKey: ["contact-move-companies", moveSearch],
    queryFn: ({ signal }) =>
      fetchCompanies({ q: moveSearch.trim() || undefined, limit: 8 }, signal),
    enabled: showMoveForm,
  });
  const moveMutation = useMutation({
    mutationFn: () => moveContact(contactId, selectedCompany?.id ?? null),
    onSuccess: async () => {
      setShowMoveForm(false);
      setSelectedCompany(null);
      setMoveSearch("");
      setMoveError(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["contact", contactId] }),
        queryClient.invalidateQueries({ queryKey: ["contact-history", contactId] }),
        queryClient.invalidateQueries({ queryKey: ["contacts"] }),
      ]);
    },
    onError: (error: Error) => setMoveError(error.message),
  });
  if (query.isPending) {
    return <p className="p-10 text-center text-sm text-slate-500">Loading contact…</p>;
  }
  if (query.isError) {
    return (
      <div role="alert" className="p-10 text-center text-sm text-rose-700">
        {query.error.message}
      </div>
    );
  }
  const contact = query.data;
  const canEdit = user?.role === "lead" || user?.id === contact.owner_id;
  const warnings = (location.state as { warnings?: string[] } | null)?.warnings ?? [];

  return (
    <div className="space-y-6">
      <Link
        to="/contacts"
        className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-emerald-800"
      >
        <ArrowLeft size={15} />
        All contacts
      </Link>
      {warnings.map((warning) => (
        <p
          key={warning}
          role="status"
          className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          {warning}
        </p>
      ))}
      <header className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 sm:flex-row sm:items-center sm:p-7">
        <div className="flex items-start gap-4">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700">
            <ContactRound size={22} />
          </span>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700">
              Contact
            </p>
            <h1 className="mt-1 text-[26px] font-semibold tracking-[-0.04em] text-[#14211f]">
              {contact.first_name} {contact.last_name}
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {contact.position || "Position not set"} ·{" "}
              {contact.company ? (
                <Link
                  to={`/companies/${contact.company_id}`}
                  className="text-emerald-800 hover:underline"
                >
                  {contact.company.name}
                </Link>
              ) : (
                "No company"
              )}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            to={`/tasks?${new URLSearchParams({
              ...(contact.company_id ? { company_id: contact.company_id } : {}),
              contact_id: contact.id,
            })}`}
            className="inline-flex h-10 items-center rounded-xl bg-[#18342d] px-3.5 text-xs font-semibold text-white hover:bg-[#24483e]"
          >
            Schedule meeting / reminder
          </Link>
          {canEdit && (
            <>
              <Link
                to={`/contacts/${contact.id}/edit`}
                className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Pencil size={14} />
                Edit
              </Link>
              <button
                type="button"
                onClick={() => {
                  setShowMoveForm((show) => !show);
                  setMoveError(null);
                }}
                className="inline-flex h-10 items-center rounded-xl border border-slate-200 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Moved to another company
              </button>
            </>
          )}
        </div>
      </header>
      {showMoveForm && canEdit && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-800">Move contact to a new company</h2>
          <p className="mt-1 text-xs text-slate-500">
            The current company affiliation will be kept in employment history.
          </p>
          <div className="relative mt-4 max-w-lg">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={selectedCompany ? selectedCompany.name : moveSearch}
              onFocus={() => {
                setSelectedCompany(null);
              }}
              onChange={(event) => {
                setMoveSearch(event.target.value);
                setSelectedCompany(null);
              }}
              placeholder="Search companies…"
              className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-600"
            />
            {companiesQuery.isFetching && (
              <p className="mt-2 text-xs text-slate-500">Searching…</p>
            )}
            {!selectedCompany && companiesQuery.data?.items.length ? (
              <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg">
                {companiesQuery.data.items
                  .filter((item) => item.id !== contact.company_id)
                  .map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setSelectedCompany({ id: item.id, name: item.name })}
                      className="block w-full px-3 py-2 text-left text-sm text-slate-700 hover:bg-emerald-50"
                    >
                      {item.name}
                    </button>
                  ))}
              </div>
            ) : null}
          </div>
          {moveError && (
            <p role="alert" className="mt-3 text-sm text-rose-700">
              {moveError}
            </p>
          )}
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              disabled={!selectedCompany || moveMutation.isPending}
              onClick={() => moveMutation.mutate()}
              className="rounded-xl bg-[#18342d] px-4 py-2.5 text-xs font-semibold text-white disabled:opacity-50"
            >
              {moveMutation.isPending ? "Moving…" : "Move contact"}
            </button>
            <button
              type="button"
              onClick={() => {
                setShowMoveForm(false);
                setSelectedCompany(null);
              }}
              className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600"
            >
              Cancel
            </button>
          </div>
        </section>
      )}
      <nav
        aria-label="Contact sections"
        className="flex gap-1 overflow-x-auto border-b border-slate-200"
      >
        {tabs.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`whitespace-nowrap border-b-2 px-4 py-3 text-xs font-semibold ${
              tab === item.id
                ? "border-emerald-700 text-emerald-800"
                : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>
      {tab === "notes" && <ContactNotes contactId={contactId} />}
      {tab === "timeline" && (
        <VisualTimeline
          scope="contact"
          scopeId={contact.id}
          entityName={`${contact.first_name} ${contact.last_name}`}
          companyId={contact.company_id ?? undefined}
          contactId={contact.id}
        />
      )}
      {tab === "tasks" && (
        <TaskSummary companyId={contact.company_id ?? undefined} contactId={contactId} />
      )}
      {tab === "overview" ? (
        <div className="space-y-5">
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-7">
            <h2 className="text-sm font-semibold text-slate-800">Contact overview</h2>
            <dl className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2 lg:grid-cols-3">
              <Info label="First name" value={contact.first_name} />
              <Info label="Last name" value={contact.last_name} />
              <Info label="Position" value={contact.position} />
              <Info label="Buying role" value={contact.role} />
              <Info
                label="Company"
                value={contact.company?.name ?? "No company"}
                href={contact.company_id ? `/companies/${contact.company_id}` : null}
              />
              <Info
                label="Email"
                value={contact.email}
                href={contact.email ? `mailto:${contact.email}` : null}
              />
              <Info label="Phone" value={contact.phone} />
            </dl>
          </section>
          <ContactResponsePatternsCard contact={contact} canEdit={canEdit} />
          <ContactDealsCard contactId={contact.id} companyId={contact.company_id} />
          <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-7">
            <h2 className="text-sm font-semibold text-slate-800">Employment history</h2>
            {historyQuery.isPending ? (
              <p className="mt-4 text-sm text-slate-500">Loading employment history…</p>
            ) : historyQuery.isError ? (
              <p role="alert" className="mt-4 text-sm text-rose-700">
                {historyQuery.error.message}
              </p>
            ) : historyQuery.data.length ? (
              <ol className="mt-4 divide-y divide-slate-100">
                {historyQuery.data.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-col justify-between gap-1 py-3 sm:flex-row sm:items-center"
                  >
                    <Link
                      to={`/companies/${item.company_id}`}
                      className="text-sm font-semibold text-emerald-800 hover:underline"
                    >
                      {item.company.name}
                    </Link>
                    <span className="text-xs text-slate-500">
                      {new Date(item.started_at).toLocaleDateString()} –{" "}
                      {item.ended_at ? new Date(item.ended_at).toLocaleDateString() : "Present"}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="mt-4 text-sm text-slate-500">No company affiliations recorded.</p>
            )}
          </section>
        </div>
      ) : null}
    </div>
  );
}

function ContactResponsePatternsCard({
  contact,
  canEdit,
}: {
  contact: Contact;
  canEdit: boolean;
}) {
  const queryClient = useQueryClient();
  const [nowMs] = useState(() => Date.now());
  const query = useQuery({
    queryKey: ["response-patterns", contact.id],
    queryFn: ({ signal }) => fetchContactResponsePatterns(contact.id, signal),
  });
  const snoozeMutation = useMutation({
    mutationFn: (days: number) => snoozeContactFollowup(contact.id, days),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["contact", contact.id] }),
  });
  const data = query.data;
  const isSnoozed =
    Boolean(contact.followup_snoozed_until) &&
    new Date(contact.followup_snoozed_until!).getTime() > nowMs;

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Mail size={16} className="text-emerald-700" />
          <h2 className="text-sm font-semibold text-slate-800">Response patterns</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {data && (
            <span
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${
                data.status_label.includes("overdue")
                  ? "bg-rose-50 text-rose-700"
                  : data.status_label === "Responsive"
                    ? "bg-emerald-50 text-emerald-800"
                    : "bg-slate-100 text-slate-700"
              }`}
            >
              {data.status_label}
            </span>
          )}
          {canEdit && (
            <button
              type="button"
              disabled={snoozeMutation.isPending}
              onClick={() => snoozeMutation.mutate(isSnoozed ? 0 : 7)}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
            >
              <Clock size={12} />
              {isSnoozed
                ? `Snoozed until ${new Date(contact.followup_snoozed_until!).toLocaleDateString()} (Clear)`
                : "Snooze 10d reminder (7d)"}
            </button>
          )}
        </div>
      </div>
      {query.isPending ? (
        <p className="mt-3 text-xs text-slate-500">Analyzing activity history…</p>
      ) : query.isError || !data ? (
        <p className="mt-3 text-xs text-slate-500">Could not load response pattern summary.</p>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Emails (Out / In)
            </p>
            <p className="mt-1 text-base font-semibold text-slate-800">
              {data.emails_sent} / {data.emails_received}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Calls & Meetings
            </p>
            <p className="mt-1 text-base font-semibold text-slate-800">
              {data.calls_count} calls · {data.meetings_count} meetings
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Avg reply time
            </p>
            <p className="mt-1 text-base font-semibold text-slate-800">
              {data.avg_response_hours != null ? `${data.avg_response_hours} hrs` : "—"}
            </p>
          </div>
          <div className="rounded-xl bg-slate-50 p-3">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
              Preferred channel
            </p>
            <p className="mt-1 text-base font-semibold capitalize text-slate-800">
              {data.preferred_channel ?? "—"}
            </p>
          </div>
        </div>
      )}
    </section>
  );
}

function ContactDealsCard({
  contactId,
  companyId,
}: {
  contactId: string;
  companyId: string | null;
}) {
  const dealsQuery = useQuery({
    queryKey: ["deals", { contact_id: contactId }],
    queryFn: ({ signal }) => fetchDeals({ contact_id: contactId, limit: 100 }, signal),
  });
  const items = dealsQuery.data?.items ?? [];
  const params = new URLSearchParams({ contact_id: contactId });
  if (companyId) params.set("company_id", companyId);

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-7">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <BriefcaseBusiness size={16} className="text-emerald-700" />
          <h2 className="text-sm font-semibold text-slate-800">
            Deals ({items.length})
          </h2>
        </div>
        <Link
          to={`/deals?${params}`}
          className="text-xs font-semibold text-emerald-800 hover:underline"
        >
          + New deal with contact
        </Link>
      </div>
      {dealsQuery.isPending ? (
        <p className="mt-3 text-xs text-slate-500">Loading deals…</p>
      ) : items.length ? (
        <div className="mt-3 divide-y divide-slate-100">
          {items.map((deal) => (
            <Link
              key={deal.id}
              to={`/deals/${deal.id}`}
              className="flex items-center justify-between gap-3 py-3 hover:bg-emerald-50/30"
            >
              <div>
                <p className="text-sm font-semibold text-slate-800">{deal.name}</p>
                <p className="mt-0.5 text-xs text-slate-500">
                  {deal.pipeline.name} · {deal.stage.name}
                </p>
              </div>
              <span className="text-xs font-semibold text-emerald-800">View →</span>
            </Link>
          ))}
        </div>
      ) : (
        <p className="mt-3 text-xs text-slate-500">
          No deals linked to this contact as primary contact yet.
        </p>
      )}
    </section>
  );
}

function Info({
  label,
  value,
  href,
}: {
  label: string;
  value?: string | null;
  href?: string | null;
}) {
  return (
    <div>
      <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{label}</dt>
      <dd className="mt-1.5 break-words text-sm text-slate-700">
        {href && value ? (
          <a
            href={href}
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
