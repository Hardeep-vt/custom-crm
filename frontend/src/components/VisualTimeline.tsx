import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BriefcaseBusiness,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  Clock,
  FileText,
  ListChecks,
  Mail,
  MessageSquareHeart,
  Pencil,
  Phone,
  Plus,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";

import {
  createActivity,
  deleteActivity,
  fetchCompanyTimeline,
  fetchContactTimeline,
  fetchDealTimeline,
  updateActivity,
  type ActivityDirection,
  type ActivityDraft,
  type ActivityKind,
  type TimelineEvent,
  type TimelineKind,
} from "../api/activities";
import { fetchContacts } from "../api/contacts";
import { fetchDeals } from "../api/deals";
import { buildSampleTimelineEvents } from "../data/sampleTimeline";

type FilterCategory = "all" | "meeting" | "call" | "email" | "deal" | "other";

interface VisualTimelineProps {
  scope: "company" | "contact" | "deal";
  scopeId: string;
  entityName: string;
  companyId?: string;
  contactId?: string;
  dealId?: string;
}

interface DayGroup {
  dayKey: string;
  dateObj: Date;
  events: TimelineEvent[];
}

const KIND_META: Record<
  TimelineKind,
  {
    label: string;
    badgeClass: string;
    nodeClass: string;
    ringClass: string;
    Icon: typeof Users;
  }
> = {
  meeting: {
    label: "Meeting",
    badgeClass: "bg-emerald-50 text-emerald-800 border-emerald-200",
    nodeClass: "bg-[#18342d] text-[#b8ed79]",
    ringClass: "ring-emerald-300",
    Icon: Users,
  },
  call: {
    label: "Call",
    badgeClass: "bg-sky-50 text-sky-800 border-sky-200",
    nodeClass: "bg-sky-600 text-white",
    ringClass: "ring-sky-300",
    Icon: Phone,
  },
  email: {
    label: "Email",
    badgeClass: "bg-indigo-50 text-indigo-800 border-indigo-200",
    nodeClass: "bg-indigo-600 text-white",
    ringClass: "ring-indigo-300",
    Icon: Mail,
  },
  note: {
    label: "Note",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    nodeClass: "bg-slate-700 text-white",
    ringClass: "ring-slate-300",
    Icon: FileText,
  },
  deal_created: {
    label: "Deal opened",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200",
    nodeClass: "bg-amber-500 text-white",
    ringClass: "ring-amber-300",
    Icon: BriefcaseBusiness,
  },
  deal_stage: {
    label: "Stage change",
    badgeClass: "bg-amber-50 text-amber-900 border-amber-200",
    nodeClass: "bg-amber-600 text-white",
    ringClass: "ring-amber-300",
    Icon: BriefcaseBusiness,
  },
  task: {
    label: "Task",
    badgeClass: "bg-violet-50 text-violet-800 border-violet-200",
    nodeClass: "bg-violet-600 text-white",
    ringClass: "ring-violet-300",
    Icon: ListChecks,
  },
  contact_move: {
    label: "Contact move",
    badgeClass: "bg-teal-50 text-teal-800 border-teal-200",
    nodeClass: "bg-teal-600 text-white",
    ringClass: "ring-teal-300",
    Icon: UserCheck,
  },
  company_note: {
    label: "Company note",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    nodeClass: "bg-slate-600 text-white",
    ringClass: "ring-slate-300",
    Icon: FileText,
  },
  contact_note: {
    label: "Contact note",
    badgeClass: "bg-slate-100 text-slate-700 border-slate-200",
    nodeClass: "bg-slate-600 text-white",
    ringClass: "ring-slate-300",
    Icon: FileText,
  },
  feedback: {
    label: "Feedback",
    badgeClass: "bg-rose-50 text-rose-800 border-rose-200",
    nodeClass: "bg-rose-600 text-white",
    ringClass: "ring-rose-300",
    Icon: MessageSquareHeart,
  },
};

function toLocalDayKey(iso: string): string {
  const date = new Date(iso);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toDatetimeLocalInput(iso?: string): string {
  const date = iso ? new Date(iso) : new Date();
  const offset = date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60_000);
  return local.toISOString().slice(0, 16);
}

function relativeDayLabel(dateObj: Date): string {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startTarget = new Date(
    dateObj.getFullYear(),
    dateObj.getMonth(),
    dateObj.getDate(),
  ).getTime();
  const diffDays = Math.round((startTarget - startToday) / 86_400_000);
  if (diffDays === 0) return "Today";
  if (diffDays === -1) return "Yesterday";
  if (diffDays === 1) return "Tomorrow";
  if (diffDays < 0) return `${Math.abs(diffDays)}d ago`;
  return `In ${diffDays}d`;
}

function matchesFilter(kind: TimelineKind, filter: FilterCategory): boolean {
  if (filter === "all") return true;
  if (filter === "meeting") return kind === "meeting";
  if (filter === "call") return kind === "call";
  if (filter === "email") return kind === "email";
  if (filter === "deal") return kind === "deal_created" || kind === "deal_stage";
  return (
    kind === "task" ||
    kind === "note" ||
    kind === "company_note" ||
    kind === "contact_note" ||
    kind === "contact_move" ||
    kind === "feedback"
  );
}

export function VisualTimeline({
  scope,
  scopeId,
  entityName,
  companyId,
  contactId,
  dealId,
}: VisualTimelineProps) {
  const queryClient = useQueryClient();
  const trackRef = useRef<HTMLDivElement>(null);

  const [filter, setFilter] = useState<FilterCategory>("all");
  const [showSample, setShowSample] = useState(true);
  const [hoveredDay, setHoveredDay] = useState<string | null>(null);
  const [selectedEvent, setSelectedEvent] = useState<TimelineEvent | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<TimelineEvent | null>(null);
  const [defaultFormDateIso, setDefaultFormDateIso] = useState<string | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const timelineQuery = useQuery({
    queryKey: ["timeline", scope, scopeId],
    queryFn: ({ signal }) => {
      if (scope === "company") return fetchCompanyTimeline(scopeId, signal);
      if (scope === "contact") return fetchContactTimeline(scopeId, signal);
      return fetchDealTimeline(scopeId, signal);
    },
    enabled: Boolean(scopeId),
  });

  const sampleEvents = useMemo(
    () =>
      buildSampleTimelineEvents({
        scope,
        scopeId,
        entityName,
        companyId,
        contactId,
        dealId,
      }),
    [scope, scopeId, entityName, companyId, contactId, dealId],
  );

  const mergedEvents = useMemo(() => {
    const dbEvents = timelineQuery.data?.events ?? [];
    const combined = showSample ? [...sampleEvents, ...dbEvents] : [...dbEvents];
    return combined.sort(
      (a, b) => new Date(a.occurred_at).getTime() - new Date(b.occurred_at).getTime(),
    );
  }, [timelineQuery.data, sampleEvents, showSample]);

  const filteredEvents = useMemo(
    () => mergedEvents.filter((event) => matchesFilter(event.kind, filter)),
    [mergedEvents, filter],
  );

  const dayGroups = useMemo<DayGroup[]>(() => {
    const map = new Map<string, DayGroup>();
    for (const event of filteredEvents) {
      const key = toLocalDayKey(event.occurred_at);
      const existing = map.get(key);
      if (existing) {
        existing.events.push(event);
      } else {
        const dt = new Date(event.occurred_at);
        map.set(key, {
          dayKey: key,
          dateObj: new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()),
          events: [event],
        });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.dateObj.getTime() - b.dateObj.getTime());
  }, [filteredEvents]);

  const overviewStats = useMemo(() => {
    const pastOrNow = mergedEvents.filter((e) => new Date(e.occurred_at).getTime() <= nowMs);
    const upcoming = mergedEvents.filter((e) => new Date(e.occurred_at).getTime() > nowMs);
    const latest = pastOrNow[pastOrNow.length - 1] ?? null;
    const nextUpcoming = upcoming[0] ?? null;
    return {
      total: mergedEvents.length,
      dbCount: timelineQuery.data?.events.length ?? 0,
      meetings: mergedEvents.filter((e) => e.kind === "meeting").length,
      calls: mergedEvents.filter((e) => e.kind === "call").length,
      emails: mergedEvents.filter((e) => e.kind === "email").length,
      deals: mergedEvents.filter((e) => e.kind === "deal_created" || e.kind === "deal_stage").length,
      latest,
      nextUpcoming,
    };
  }, [mergedEvents, timelineQuery.data, nowMs]);

  const deleteMutation = useMutation({
    mutationFn: (activityId: string) => deleteActivity(activityId),
    onSuccess: async () => {
      setSelectedEvent(null);
      setNotice("Activity deleted from timeline.");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["timeline"] }),
        queryClient.invalidateQueries({ queryKey: ["response-patterns"] }),
      ]);
    },
  });

  function scrollTrack(direction: "left" | "right") {
    if (!trackRef.current) return;
    trackRef.current.scrollBy({
      left: direction === "left" ? -360 : 360,
      behavior: "smooth",
    });
  }

  function openNewActivity(suggestedIso?: string) {
    setEditingEvent(null);
    setDefaultFormDateIso(suggestedIso);
    setFormOpen(true);
  }

  function openEditActivity(event: TimelineEvent) {
    setSelectedEvent(null);
    setEditingEvent(event);
    setDefaultFormDateIso(event.occurred_at);
    setFormOpen(true);
  }

  return (
    <div className="space-y-5">
      {/* At-a-glance journey summary */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
        <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-center">
          <div>
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <CalendarClock size={16} />
              </span>
              <h2 className="text-base font-semibold text-slate-800">
                Relationship & Activity Timeline
              </h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Hover any date node to zoom in on what happened that day, or click to inspect and
              edit full meeting details.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-600">
              <input
                type="checkbox"
                checked={showSample}
                onChange={(e) => setShowSample(e.target.checked)}
                className="accent-emerald-700"
              />
              <Sparkles size={13} className="text-emerald-700" />
              Sample milestones
            </label>
            <button
              type="button"
              onClick={() => openNewActivity()}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-[#18342d] px-4 text-xs font-semibold text-white transition hover:bg-[#24483e]"
            >
              <Plus size={15} /> Log meeting / activity
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <SummaryPill label="Total milestones" value={String(overviewStats.total)} sub={`${overviewStats.dbCount} saved in DB`} />
          <SummaryPill label="Meetings" value={String(overviewStats.meetings)} sub="Logged & sample" />
          <SummaryPill label="Calls & Emails" value={String(overviewStats.calls + overviewStats.emails)} sub={`${overviewStats.calls} calls · ${overviewStats.emails} emails`} />
          <SummaryPill label="Deal milestones" value={String(overviewStats.deals)} sub="Created & stage moves" />
          <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/50 px-3.5 py-2.5">
            <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-emerald-700">
              {overviewStats.latest
                ? "Last interaction"
                : overviewStats.nextUpcoming
                  ? "Next upcoming"
                  : "Last interaction"}
            </p>
            <p className="mt-1 truncate text-xs font-semibold text-slate-800">
              {overviewStats.latest
                ? overviewStats.latest.title
                : overviewStats.nextUpcoming
                  ? overviewStats.nextUpcoming.title
                  : "No past interactions yet"}
            </p>
            <p className="mt-0.5 text-[11px] text-slate-500">
              {overviewStats.latest
                ? new Date(overviewStats.latest.occurred_at).toLocaleDateString()
                : overviewStats.nextUpcoming
                  ? `Scheduled ${new Date(overviewStats.nextUpcoming.occurred_at).toLocaleDateString()}`
                  : "Log a meeting to start"}
            </p>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Filter timeline events">
            {(
              [
                ["all", "All"],
                ["meeting", "Meetings"],
                ["call", "Calls"],
                ["email", "Emails"],
                ["deal", "Deals"],
                ["other", "Tasks & Notes"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setFilter(key)}
                className={`rounded-full px-3 py-1.5 text-xs font-semibold transition ${
                  filter === key
                    ? "bg-[#18342d] text-white"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollTrack("left")}
              aria-label="Scroll timeline left"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <ChevronLeft size={16} />
            </button>
            <button
              type="button"
              onClick={() => scrollTrack("right")}
              aria-label="Scroll timeline right"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50"
            >
              <ChevronRight size={16} />
            </button>
          </div>
        </div>
      </section>

      {notice && (
        <p
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900"
        >
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}

      {timelineQuery.isError && (
        <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">
          {timelineQuery.error.message}
        </p>
      )}

      {/* Visual Interactive Timeline Diagram */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-6">
        {timelineQuery.isPending && !showSample ? (
          <p className="py-16 text-center text-sm text-slate-500">Loading timeline…</p>
        ) : dayGroups.length === 0 ? (
          <div className="flex min-h-64 flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 px-6 py-12 text-center">
            <CalendarClock size={24} className="text-slate-400" />
            <h3 className="mt-3 text-sm font-semibold text-slate-800">
              No timeline events match this filter
            </h3>
            <p className="mt-1 max-w-sm text-xs text-slate-500">
              Log a meeting, call, or email to add a milestone to the database, or enable sample
              milestones above.
            </p>
            <button
              type="button"
              onClick={() => openNewActivity()}
              className="mt-4 rounded-xl bg-[#18342d] px-4 py-2 text-xs font-semibold text-white"
            >
              Log first activity
            </button>
          </div>
        ) : (
          <div
            ref={trackRef}
            className="relative overflow-x-auto pb-60 pt-10"
            aria-label="Visual timeline diagram"
          >
            <div className="relative flex min-w-max items-start gap-8 px-6">
              {/* Continuous horizontal timeline rail */}
              <div
                aria-hidden="true"
                className="pointer-events-none absolute left-6 right-6 top-[66px] h-1 rounded-full bg-gradient-to-r from-slate-200 via-emerald-300 to-[#18342d]"
              />

              {dayGroups.map((group) => {
                const primary = group.events[0];
                const meta = KIND_META[primary.kind];
                const Icon = meta.Icon;
                const isZoomed = hoveredDay === group.dayKey;
                const hasDbEvent = group.events.some((e) => !e.is_sample);

                return (
                  <div
                    key={group.dayKey}
                    onMouseEnter={() => setHoveredDay(group.dayKey)}
                    onMouseLeave={() =>
                      setHoveredDay((current) => (current === group.dayKey ? null : current))
                    }
                    className={`relative flex w-[184px] shrink-0 flex-col items-center transition-all duration-200 ease-out ${
                      isZoomed ? "z-30 -translate-y-1 scale-110" : "z-10"
                    }`}
                  >
                    {/* Date header */}
                    <div className="mb-3 text-center">
                      <span
                        className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold transition ${
                          isZoomed
                            ? "bg-[#18342d] text-[#b8ed79] shadow-sm"
                            : "bg-slate-100 text-slate-700"
                        }`}
                      >
                        {group.dateObj.toLocaleDateString(undefined, {
                          month: "short",
                          day: "numeric",
                          year: "numeric",
                        })}
                      </span>
                      <p className="mt-0.5 text-[10px] font-medium text-slate-400">
                        {relativeDayLabel(group.dateObj)}
                      </p>
                    </div>

                    {/* Zoomable Date Node on the track */}
                    <button
                      type="button"
                      onFocus={() => setHoveredDay(group.dayKey)}
                      onClick={() => setSelectedEvent(primary)}
                      aria-label={`Inspect ${group.dateObj.toLocaleDateString()} (${primary.title})`}
                      className={`relative flex h-12 w-12 items-center justify-center rounded-2xl border-4 border-white shadow-md transition-all duration-200 ${
                        meta.nodeClass
                      } ${isZoomed ? `ring-4 ${meta.ringClass} shadow-xl` : "hover:scale-105"}`}
                    >
                      <Icon size={19} />
                      {group.events.length > 1 && (
                        <span className="absolute -right-2 -top-2 flex h-5 min-w-5 items-center justify-center rounded-full bg-[#12201d] px-1 text-[10px] font-bold text-[#b8ed79] ring-2 ring-white">
                          {group.events.length}
                        </span>
                      )}
                    </button>

                    {/* Compact label below node */}
                    <div className="mt-3 w-full rounded-xl border border-slate-200/80 bg-slate-50/70 p-2.5 text-center transition">
                      <div className="flex items-center justify-center gap-1">
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider ${meta.badgeClass}`}
                        >
                          {meta.label}
                        </span>
                        {!hasDbEvent && (
                          <span className="rounded-full bg-slate-200/70 px-1.5 py-0.5 text-[9px] font-semibold text-slate-600">
                            Sample
                          </span>
                        )}
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-xs font-semibold text-slate-800">
                        {primary.title}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-400">
                        {group.events.length > 1
                          ? `+${group.events.length - 1} more on this day`
                          : primary.actor_name || "CRM"}
                      </p>
                    </div>

                    {/* Expanded Hover Zoom Card */}
                    {isZoomed && (
                      <div className="absolute left-1/2 top-[128px] z-40 w-[300px] -translate-x-1/2 rounded-2xl border border-emerald-200 bg-white p-4 shadow-2xl ring-1 ring-black/5">
                        <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                          <span className="text-[11px] font-bold text-emerald-800">
                            {group.dateObj.toLocaleDateString(undefined, {
                              weekday: "short",
                              month: "short",
                              day: "numeric",
                              year: "numeric",
                            })}
                          </span>
                          <span className="text-[10px] font-semibold text-slate-400">
                            {group.events.length}{" "}
                            {group.events.length === 1 ? "event" : "events"}
                          </span>
                        </div>

                        <div className="mt-2.5 max-h-44 space-y-2.5 overflow-y-auto pr-0.5">
                          {group.events.map((event) => {
                            const itemMeta = KIND_META[event.kind];
                            return (
                              <div
                                key={event.id}
                                className="rounded-xl border border-slate-100 bg-slate-50/70 p-2.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span
                                    className={`rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase ${itemMeta.badgeClass}`}
                                  >
                                    {itemMeta.label}
                                  </span>
                                  <span className="text-[10px] text-slate-400">
                                    {new Date(event.occurred_at).toLocaleTimeString([], {
                                      hour: "2-digit",
                                      minute: "2-digit",
                                    })}
                                  </span>
                                </div>
                                <p className="mt-1.5 text-xs font-semibold text-slate-800">
                                  {event.title}
                                </p>
                                {(event.summary || event.details) && (
                                  <p className="mt-1 line-clamp-2 text-[11px] leading-4 text-slate-600">
                                    {event.summary || event.details}
                                  </p>
                                )}
                                <div className="mt-2 flex items-center justify-between">
                                  <span className="text-[10px] text-slate-400">
                                    {event.actor_name || "CRM"}
                                    {event.is_sample ? " · Sample" : " · Saved"}
                                  </span>
                                  <button
                                    type="button"
                                    onClick={() => setSelectedEvent(event)}
                                    className="text-[11px] font-semibold text-emerald-800 hover:underline"
                                  >
                                    Open full details →
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}

              {/* Quick "+ Add next date" end node on the diagram */}
              <div className="relative z-10 flex w-[160px] shrink-0 flex-col items-center">
                <div className="mb-3 text-center">
                  <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    Next step
                  </span>
                  <p className="mt-0.5 text-[10px] text-slate-400">Add to DB</p>
                </div>
                <button
                  type="button"
                  onClick={() => openNewActivity()}
                  className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-dashed border-emerald-500 bg-emerald-50 text-emerald-800 transition hover:scale-105 hover:bg-emerald-100"
                  aria-label="Add next date meeting or activity"
                >
                  <Plus size={20} />
                </button>
                <p className="mt-3 text-center text-xs font-medium text-emerald-800">
                  Add next date
                </p>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Chronological index below diagram for quick scanning */}
      {filteredEvents.length > 0 && (
        <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2 pb-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-800">
                Chronological Log ({filteredEvents.length})
              </h3>
              <p className="text-xs text-slate-500">
                Click any entry to view full stored meeting notes, outcome, and next steps.
              </p>
            </div>
          </div>
          <div className="divide-y divide-slate-100">
            {[...filteredEvents].reverse().map((event) => {
              const meta = KIND_META[event.kind];
              return (
                <button
                  key={event.id}
                  type="button"
                  onClick={() => setSelectedEvent(event)}
                  className="flex w-full flex-col justify-between gap-2 py-3.5 text-left transition hover:bg-emerald-50/30 sm:flex-row sm:items-center sm:px-2"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${meta.badgeClass}`}
                      >
                        {meta.label}
                      </span>
                      <span className="text-sm font-semibold text-slate-800">{event.title}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[10px] font-medium ${
                          event.is_sample
                            ? "bg-slate-100 text-slate-500"
                            : "bg-emerald-50 text-emerald-800"
                        }`}
                      >
                        {event.is_sample ? "Sample" : "Saved in DB"}
                      </span>
                    </div>
                    {(event.summary || event.details) && (
                      <p className="mt-1 truncate text-xs text-slate-500">
                        {event.summary || event.details}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 text-right text-xs text-slate-500">
                    <p className="font-medium text-slate-700">
                      {new Date(event.occurred_at).toLocaleDateString()}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {event.actor_name || "CRM"}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      )}

      {/* Full Detail Modal */}
      {selectedEvent && (
        <EventDetailModal
          event={selectedEvent}
          deleting={deleteMutation.isPending}
          onClose={() => setSelectedEvent(null)}
          onEdit={() => openEditActivity(selectedEvent)}
          onDelete={() => {
            if (window.confirm(`Delete "${selectedEvent.title}"?`)) {
              deleteMutation.mutate(selectedEvent.source_id);
            }
          }}
          onAddFollowUp={() => {
            const nextDate = new Date(selectedEvent.occurred_at);
            nextDate.setDate(nextDate.getDate() + 3);
            setSelectedEvent(null);
            openNewActivity(nextDate.toISOString());
          }}
        />
      )}

      {/* Sales Rep Log / Edit Meeting Modal */}
      {formOpen && (
        <ActivityFormModal
          key={editingEvent ? editingEvent.id : `new-${defaultFormDateIso ?? "now"}`}
          editingEvent={editingEvent}
          defaultDateIso={defaultFormDateIso}
          companyId={companyId}
          contactId={contactId}
          dealId={dealId}
          onClose={() => {
            setFormOpen(false);
            setEditingEvent(null);
          }}
          onSaved={async (message) => {
            setFormOpen(false);
            setEditingEvent(null);
            setNotice(message);
            await Promise.all([
              queryClient.invalidateQueries({ queryKey: ["timeline"] }),
              queryClient.invalidateQueries({ queryKey: ["activities"] }),
              queryClient.invalidateQueries({ queryKey: ["response-patterns"] }),
            ]);
          }}
        />
      )}
    </div>
  );
}

function SummaryPill({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-slate-50/60 px-3.5 py-2.5">
      <p className="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{label}</p>
      <p className="mt-1 text-lg font-semibold text-slate-800">{value}</p>
      <p className="text-[11px] text-slate-500">{sub}</p>
    </div>
  );
}

function EventDetailModal({
  event,
  deleting,
  onClose,
  onEdit,
  onDelete,
  onAddFollowUp,
}: {
  event: TimelineEvent;
  deleting: boolean;
  onClose: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onAddFollowUp: () => void;
}) {
  const meta = KIND_META[event.kind];
  const isEditableActivity =
    !event.is_sample &&
    event.can_edit &&
    (event.kind === "meeting" ||
      event.kind === "call" ||
      event.kind === "email" ||
      event.kind === "note");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Timeline event details"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-slate-100 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase ${meta.badgeClass}`}
              >
                {meta.label}
              </span>
              {event.direction && (
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-semibold capitalize text-slate-600">
                  {event.direction}
                </span>
              )}
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                  event.is_sample
                    ? "bg-amber-50 text-amber-800"
                    : "bg-emerald-50 text-emerald-800"
                }`}
              >
                {event.is_sample ? "Sample starter milestone" : "Stored in database"}
              </span>
            </div>
            <h3 className="mt-2.5 text-xl font-semibold text-[#14211f]">{event.title}</h3>
            <p className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Clock size={13} />
                {new Date(event.occurred_at).toLocaleString()}
              </span>
              {event.duration_minutes != null && <span>{event.duration_minutes} mins</span>}
              {event.actor_name && <span>Logged by {event.actor_name}</span>}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close details"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-5 space-y-4">
          <div className="grid gap-3 rounded-xl bg-slate-50 p-4 sm:grid-cols-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Company
              </p>
              {event.company_id && event.company_name ? (
                <Link
                  to={`/companies/${event.company_id}`}
                  onClick={onClose}
                  className="mt-1 block text-xs font-semibold text-emerald-800 hover:underline"
                >
                  {event.company_name}
                </Link>
              ) : (
                <p className="mt-1 text-xs text-slate-600">{event.company_name || "—"}</p>
              )}
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Contact
              </p>
              {event.contact_id && event.contact_name ? (
                <Link
                  to={`/contacts/${event.contact_id}`}
                  onClick={onClose}
                  className="mt-1 block text-xs font-semibold text-emerald-800 hover:underline"
                >
                  {event.contact_name}
                </Link>
              ) : (
                <p className="mt-1 text-xs text-slate-600">{event.contact_name || "—"}</p>
              )}
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Deal
              </p>
              {event.deal_id && event.deal_name ? (
                <Link
                  to={`/deals/${event.deal_id}`}
                  onClick={onClose}
                  className="mt-1 block text-xs font-semibold text-emerald-800 hover:underline"
                >
                  {event.deal_name}
                </Link>
              ) : (
                <p className="mt-1 text-xs text-slate-600">{event.deal_name || "—"}</p>
              )}
            </div>
          </div>

          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
              Full Meeting / Interaction Details
            </h4>
            <p className="mt-2 whitespace-pre-wrap rounded-xl border border-slate-200/80 bg-white p-4 text-sm leading-6 text-slate-700">
              {event.details || event.summary || "No additional details recorded."}
            </p>
          </div>

          {(event.outcome || event.next_steps) && (
            <div className="grid gap-4 sm:grid-cols-2">
              {event.outcome && (
                <div className="rounded-xl border border-emerald-200/70 bg-emerald-50/40 p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-800">
                    Outcome
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-700">{event.outcome}</p>
                </div>
              )}
              {event.next_steps && (
                <div className="rounded-xl border border-amber-200/70 bg-amber-50/40 p-3.5">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-amber-800">
                    Next Steps
                  </p>
                  <p className="mt-1 whitespace-pre-wrap text-xs leading-5 text-slate-700">
                    {event.next_steps}
                  </p>
                </div>
              )}
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
          <div className="flex flex-wrap gap-2">
            {isEditableActivity && (
              <>
                <button
                  type="button"
                  onClick={onEdit}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Pencil size={13} /> Edit details
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={onDelete}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                >
                  <Trash2 size={13} /> Delete
                </button>
              </>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={onAddFollowUp}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#18342d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#24483e]"
            >
              <Plus size={14} /> Log next date / follow-up
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function ActivityFormModal({
  editingEvent,
  defaultDateIso,
  companyId,
  contactId,
  dealId,
  onClose,
  onSaved,
}: {
  editingEvent: TimelineEvent | null;
  defaultDateIso?: string;
  companyId?: string;
  contactId?: string;
  dealId?: string;
  onClose: () => void;
  onSaved: (message: string) => Promise<void>;
}) {
  const initialType: ActivityKind =
    editingEvent &&
    (editingEvent.kind === "meeting" ||
      editingEvent.kind === "call" ||
      editingEvent.kind === "email" ||
      editingEvent.kind === "note")
      ? editingEvent.kind
      : "meeting";

  const [activityType, setActivityType] = useState<ActivityKind>(initialType);
  const [occurredAt, setOccurredAt] = useState(
    toDatetimeLocalInput(editingEvent?.occurred_at ?? defaultDateIso),
  );
  const [title, setTitle] = useState(editingEvent?.title ?? "");
  const [details, setDetails] = useState(editingEvent?.details ?? "");
  const [outcome, setOutcome] = useState(editingEvent?.outcome ?? "");
  const [nextSteps, setNextSteps] = useState(editingEvent?.next_steps ?? "");
  const [direction, setDirection] = useState<ActivityDirection>(
    (editingEvent?.direction as ActivityDirection | null) ?? "outbound",
  );
  const [durationMinutes, setDurationMinutes] = useState(
    editingEvent?.duration_minutes != null ? String(editingEvent.duration_minutes) : "",
  );
  const [selectedContactId, setSelectedContactId] = useState(
    editingEvent?.contact_id ?? contactId ?? "",
  );
  const [selectedDealId, setSelectedDealId] = useState(editingEvent?.deal_id ?? dealId ?? "");

  const contactsQuery = useQuery({
    queryKey: ["timeline-contacts", companyId],
    queryFn: ({ signal }) => fetchContacts({ company_id: companyId, limit: 100 }, signal),
    enabled: Boolean(companyId),
  });
  const dealsQuery = useQuery({
    queryKey: ["timeline-deals", companyId],
    queryFn: ({ signal }) => fetchDeals({ company_id: companyId, limit: 100 }, signal),
    enabled: Boolean(companyId),
  });

  const saveMutation = useMutation({
    mutationFn: (draft: ActivityDraft) =>
      editingEvent
        ? updateActivity(editingEvent.source_id, draft)
        : createActivity(draft),
    onSuccess: async () => {
      await onSaved(
        editingEvent
          ? "Activity details updated in database."
          : "New activity saved to database and added to timeline.",
      );
    },
  });

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    saveMutation.mutate({
      activity_type: activityType,
      title,
      details: details.trim() || null,
      outcome: outcome.trim() || null,
      next_steps: nextSteps.trim() || null,
      direction: activityType === "email" || activityType === "call" ? direction : null,
      duration_minutes: durationMinutes === "" ? null : Number(durationMinutes),
      occurred_at: new Date(occurredAt).toISOString(),
      company_id: companyId ?? null,
      contact_id: selectedContactId || null,
      deal_id: selectedDealId || null,
    });
  }

  const inputClass =
    "mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label={editingEvent ? "Edit activity details" : "Log meeting or activity"}
    >
      <form
        onSubmit={handleSubmit}
        className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-700">
              Sales rep log
            </p>
            <h3 className="mt-1 text-lg font-semibold text-[#14211f]">
              {editingEvent ? "Edit meeting / activity details" : "Log meeting or activity"}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Saved directly to the PostgreSQL database and placed on the timeline by date.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close form"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X size={18} />
          </button>
        </div>

        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-700">
            Activity type
            <select
              className={inputClass}
              value={activityType}
              onChange={(e) => setActivityType(e.target.value as ActivityKind)}
            >
              <option value="meeting">Meeting</option>
              <option value="call">Call</option>
              <option value="email">Email</option>
              <option value="note">Note</option>
            </select>
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Date and time
            <input
              type="datetime-local"
              required
              className={inputClass}
              value={occurredAt}
              onChange={(e) => setOccurredAt(e.target.value)}
            />
          </label>
          <label className="text-xs font-semibold text-slate-700 sm:col-span-2">
            Headline / what happened
            <input
              type="text"
              required
              maxLength={200}
              className={inputClass}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Technical architecture call & pricing discussion"
            />
          </label>

          {(activityType === "email" || activityType === "call") && (
            <label className="text-xs font-semibold text-slate-700">
              Direction
              <select
                className={inputClass}
                value={direction}
                onChange={(e) => setDirection(e.target.value as ActivityDirection)}
              >
                <option value="outbound">Outbound (Rep → Contact)</option>
                <option value="inbound">Inbound (Contact → Rep)</option>
              </select>
            </label>
          )}

          <label className="text-xs font-semibold text-slate-700">
            Duration (minutes)
            <input
              type="number"
              min="0"
              max="1440"
              className={inputClass}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              placeholder="e.g. 30"
            />
          </label>

          {companyId && (
            <>
              <label className="text-xs font-semibold text-slate-700">
                Contact
                <select
                  className={inputClass}
                  value={selectedContactId}
                  onChange={(e) => setSelectedContactId(e.target.value)}
                >
                  <option value="">No specific contact</option>
                  {(contactsQuery.data?.items ?? []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.first_name} {c.last_name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-700">
                Linked deal
                <select
                  className={inputClass}
                  value={selectedDealId}
                  onChange={(e) => setSelectedDealId(e.target.value)}
                >
                  <option value="">No specific deal</option>
                  {(dealsQuery.data?.items ?? []).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name} ({d.stage.name})
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}

          <label className="text-xs font-semibold text-slate-700 sm:col-span-2">
            Full meeting notes / interaction details
            <textarea
              rows={4}
              maxLength={10000}
              className={inputClass}
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              placeholder="Record attendees, key discussion points, questions raised, and decisions made…"
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Outcome
            <input
              type="text"
              maxLength={200}
              className={inputClass}
              value={outcome}
              onChange={(e) => setOutcome(e.target.value)}
              placeholder="e.g. Approved for proposal"
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Next steps
            <input
              type="text"
              maxLength={5000}
              className={inputClass}
              value={nextSteps}
              onChange={(e) => setNextSteps(e.target.value)}
              placeholder="e.g. Send contract draft on Friday"
            />
          </label>
        </div>

        {saveMutation.isError && (
          <p role="alert" className="mt-4 text-xs text-rose-700">
            {saveMutation.error.message}
          </p>
        )}

        <div className="mt-6 flex justify-end gap-2.5 border-t border-slate-100 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saveMutation.isPending}
            className="rounded-xl bg-[#18342d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#24483e] disabled:opacity-50"
          >
            {saveMutation.isPending
              ? "Saving…"
              : editingEvent
                ? "Save changes"
                : "Save to timeline"}
          </button>
        </div>
      </form>
    </div>
  );
}
