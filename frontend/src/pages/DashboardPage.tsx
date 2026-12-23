import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BriefcaseBusiness,
  Building2,
  Check,
  CircleAlert,
  Clock3,
  Database,
  ListChecks,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  UsersRound,
} from "lucide-react";
import { Link } from "react-router";

import { fetchHealth } from "../api/client";
import { fetchCompanies } from "../api/companies";
import { fetchContacts } from "../api/contacts";
import { fetchDeals } from "../api/deals";
import { useAuth } from "../auth/AuthProvider";
import { request, type Task } from "./TasksPage";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

const workspaceModules = [
  {
    label: "Companies",
    description: "Organize accounts, deals, feedback, and interactive activity timelines",
    Icon: Building2,
    to: "/companies",
  },
  {
    label: "Contacts",
    description: "Keep people, notes, response patterns, and company history connected",
    Icon: UsersRound,
    to: "/contacts",
  },
  {
    label: "Deals & pipeline",
    description: "Track deal value, stage changes, and drag-and-drop pipeline progress",
    Icon: BriefcaseBusiness,
    to: "/pipeline",
  },
  {
    label: "Tasks & meeting reminders",
    description: "Schedule follow-ups and meetings with 24-hour reminders",
    Icon: ListChecks,
    to: "/tasks",
  },
];

export function DashboardPage() {
  const { user } = useAuth();
  const health = useQuery({
    queryKey: ["api", "health"],
    queryFn: ({ signal }) => fetchHealth(signal),
    refetchInterval: 30_000,
  });
  const companiesQuery = useQuery({
    queryKey: ["dashboard-companies-count"],
    queryFn: ({ signal }) => fetchCompanies({ limit: 1 }, signal),
  });
  const contactsQuery = useQuery({
    queryKey: ["dashboard-contacts-count"],
    queryFn: ({ signal }) => fetchContacts({ limit: 1 }, signal),
  });
  const dealsQuery = useQuery({
    queryKey: ["dashboard-deals"],
    queryFn: ({ signal }) => fetchDeals({ limit: 100 }, signal),
  });
  const tasksQuery = useQuery({
    queryKey: ["tasks"],
    queryFn: () => request<Task[]>("/api/tasks"),
    refetchInterval: 60_000,
  });

  const nowMs = new Date().getTime();
  const myOpenTasks = (tasksQuery.data ?? []).filter(
    (t) => t.status === "open" && t.assignee_id === user?.id,
  );
  const myOverdueTasks = myOpenTasks.filter((t) => new Date(t.due_at).getTime() < nowMs);
  const openDeals = (dealsQuery.data?.items ?? []).filter(
    (d) => !d.stage.is_won && !d.stage.is_lost,
  );
  const openPipelineValue = openDeals.reduce((sum, d) => sum + Number(d.amount ?? 0), 0);

  const metrics = [
    {
      label: "Companies",
      value: companiesQuery.data ? String(companiesQuery.data.total) : "—",
      note: "Accounts in your workspace",
      Icon: Building2,
      to: "/companies",
    },
    {
      label: "Contacts",
      value: contactsQuery.data ? String(contactsQuery.data.total) : "—",
      note: "People behind the relationships",
      Icon: UsersRound,
      to: "/contacts",
    },
    {
      label: "My open tasks",
      value: tasksQuery.data ? String(myOpenTasks.length) : "—",
      note: tasksQuery.data
        ? `${myOverdueTasks.length} overdue right now`
        : "Meetings & follow-up reminders",
      Icon: ListChecks,
      to: "/tasks",
    },
    {
      label: "Active deals",
      value: dealsQuery.data ? String(openDeals.length) : "—",
      note: dealsQuery.data
        ? `${usd.format(openPipelineValue)} open pipeline`
        : "Opportunities pipeline",
      Icon: BriefcaseBusiness,
      to: "/deals",
    },
  ];

  const isHealthy = health.data?.status === "ok";
  const lastChecked = health.dataUpdatedAt
    ? new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(
        health.dataUpdatedAt,
      )
    : null;

  return (
    <div className="space-y-7">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">
            Your workspace
          </p>
          <h1 className="text-[30px] font-semibold tracking-[-0.045em] text-[#14211f] sm:text-[36px]">
            Welcome, {user?.name.split(" ")[0] || "back"}
          </h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-slate-500">
            Your sales workspace, ready for the conversations that move things forward.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-slate-400">
          <Clock3 size={14} />
          <span>Live workspace overview</span>
        </div>
      </div>

      <section className="grid gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(300px,0.86fr)]">
        <div className="hero-panel relative min-h-[252px] overflow-hidden rounded-[26px] bg-[#18342d] p-7 text-white sm:p-9">
          <div className="hero-orb absolute -right-16 -top-28 h-80 w-80 rounded-full border border-white/[0.08]" />
          <div className="hero-orb absolute -right-2 -top-12 h-52 w-52 rounded-full border border-white/[0.08]" />
          <div className="relative z-[1] max-w-[560px]">
            <div className="mb-7 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.07] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-100/80">
              <Sparkles size={12} />
              Sales workspace
            </div>
            <h2 className="max-w-[520px] text-[27px] font-semibold leading-[1.13] tracking-[-0.04em] sm:text-[33px]">
              Make every customer conversation count.
            </h2>
            <p className="mt-3 max-w-[470px] text-[13px] leading-6 text-emerald-50/65">
              Manage companies, contacts, notes, and meeting reminders from one place.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                to="/companies"
                className="inline-flex items-center gap-2 rounded-xl bg-[#b8ed79] px-4 py-2.5 text-xs font-semibold text-[#17251f] transition hover:bg-[#c9f79a]"
              >
                Explore companies <ArrowRight size={14} />
              </Link>
              <Link
                to="/tasks"
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-xs font-semibold text-white transition hover:bg-white/20"
              >
                Schedule meeting / task <ArrowRight size={14} />
              </Link>
              {user?.role === "lead" && (
                <Link
                  to="/lead-overview"
                  className="inline-flex items-center gap-2 rounded-xl border border-[#b8ed79]/40 bg-white/10 px-4 py-2.5 text-xs font-semibold text-[#b8ed79] transition hover:bg-white/20"
                >
                  Sales lead overview <ArrowRight size={14} />
                </Link>
              )}
            </div>
          </div>
          <div className="hero-decoration absolute bottom-7 right-8 hidden h-[116px] w-[116px] items-center justify-center rounded-[30px] border border-white/[0.12] bg-white/[0.04] lg:flex">
            <div className="flex h-[76px] w-[76px] items-center justify-center rounded-[24px] border border-white/[0.12] bg-[#b8ed79] text-[#18342d] shadow-xl shadow-black/10">
              <Activity size={34} strokeWidth={1.8} />
            </div>
          </div>
        </div>

        <HealthCard
          isHealthy={isHealthy}
          isPending={health.isPending}
          isError={health.isError}
          errorMessage={health.error instanceof Error ? health.error.message : undefined}
          lastChecked={lastChecked}
          onRefresh={() => void health.refetch()}
          isFetching={health.isFetching}
        />
      </section>

      <section aria-label="Workspace metrics" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {metrics.map(({ label, value, note, Icon, to }) => (
          <Link
            key={label}
            to={to}
            className="metric-card group rounded-2xl border border-slate-200/80 bg-white p-5 transition hover:border-emerald-200"
          >
            <div className="flex items-start justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500">{label}</p>
                <p
                  className={`mt-4 font-semibold tracking-[-0.04em] text-slate-800 ${
                    value === "Coming soon" ? "text-lg text-slate-500" : "text-[30px]"
                  }`}
                >
                  {value}
                </p>
              </div>
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                <Icon size={17} strokeWidth={1.8} />
              </div>
            </div>
            <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
              <span className="text-[11px] text-slate-400">{note}</span>
              <ArrowUpRight
                className="text-slate-300 transition group-hover:text-emerald-700"
                size={14}
              />
            </div>
          </Link>
        ))}
      </section>

      <section className="grid gap-5 lg:grid-cols-[1.2fr_0.8fr]">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-slate-800">
                Workspace modules
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Your CRM foundations are ready to grow.
              </p>
            </div>
            <span className="rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10px] font-medium text-slate-500">
              {workspaceModules.length} areas
            </span>
          </div>
          <div className="mt-5 divide-y divide-slate-100">
            {workspaceModules.map(({ label, description, Icon, to }) => (
              <Link
                key={label}
                to={to}
                className="group flex items-center gap-3 py-3.5 first:pt-1 last:pb-1"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-50 text-slate-500 transition group-hover:bg-emerald-50 group-hover:text-emerald-700">
                  <Icon size={16} strokeWidth={1.8} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-semibold text-slate-700">{label}</span>
                  <span className="mt-1 block truncate text-[11px] text-slate-400">
                    {description}
                  </span>
                </span>
                <ArrowRight
                  className="text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-emerald-700"
                  size={15}
                />
              </Link>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-6 sm:p-7">
          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-50 text-amber-600">
              <Database size={16} />
            </span>
            <h2 className="text-sm font-semibold tracking-tight text-slate-800">Getting started</h2>
          </div>
          <p className="mt-4 text-[13px] leading-6 text-slate-500">
            Manage companies, contacts, deals, pipeline stages, interactive timelines, and
            meeting/task reminders from one connected workspace.
          </p>
          <div className="mt-5 flex items-center gap-2 rounded-xl bg-slate-50 px-3.5 py-3 text-[11px] leading-5 text-slate-500">
            <Check className="shrink-0 text-emerald-600" size={15} />
            API connection check is active
          </div>
        </div>
      </section>
    </div>
  );
}

interface HealthCardProps {
  isHealthy: boolean;
  isPending: boolean;
  isError: boolean;
  errorMessage?: string;
  lastChecked: string | null;
  onRefresh: () => void;
  isFetching: boolean;
}

function HealthCard({
  isHealthy,
  isPending,
  isError,
  errorMessage,
  lastChecked,
  onRefresh,
  isFetching,
}: HealthCardProps) {
  const title = isPending
    ? "Checking connection"
    : isHealthy
      ? "Backend connected"
      : "Backend unavailable";
  const description = isPending
    ? "Checking the API health endpoint."
    : isHealthy
      ? "The API is responding and ready for requests."
      : isError
        ? errorMessage || "Could not reach the API. Check that the backend is running."
        : "The health endpoint returned an unexpected status.";

  return (
    <div className="health-card flex min-h-[252px] flex-col rounded-[26px] border border-slate-200/80 bg-white p-6 sm:p-7">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.16em] text-slate-400">
          <Activity size={14} className="text-emerald-600" />
          API health
        </div>
        <button
          aria-label="Refresh API status"
          onClick={onRefresh}
          className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
        >
          <RefreshCw size={14} className={isFetching ? "animate-spin" : ""} />
        </button>
      </div>

      <div className="mt-7 flex items-center gap-3">
        <span
          className={`flex h-11 w-11 items-center justify-center rounded-2xl ${
            isPending
              ? "bg-slate-100 text-slate-500"
              : isHealthy
                ? "bg-emerald-50 text-emerald-700"
                : "bg-rose-50 text-rose-600"
          }`}
        >
          {isPending ? (
            <LoaderCircle className="animate-spin" size={20} />
          ) : isHealthy ? (
            <Check size={20} />
          ) : (
            <CircleAlert size={20} />
          )}
        </span>
        <div>
          <p className="text-[15px] font-semibold tracking-[-0.02em] text-slate-800">{title}</p>
          <p className="mt-1 text-[11px] text-slate-400">
            {lastChecked ? `Last checked at ${lastChecked}` : "Waiting for first response"}
          </p>
        </div>
      </div>

      <p className="mt-4 min-h-10 text-xs leading-5 text-slate-500">{description}</p>

      <div className="mt-auto flex items-center justify-between border-t border-slate-100 pt-4">
        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-semibold ${
            isPending
              ? "bg-slate-100 text-slate-500"
              : isHealthy
                ? "bg-emerald-50 text-emerald-700"
                : "bg-rose-50 text-rose-600"
          }`}
        >
          <span
            className={`h-1.5 w-1.5 rounded-full ${
              isPending ? "bg-slate-400" : isHealthy ? "bg-emerald-500" : "bg-rose-500"
            }`}
          />
          {isPending ? "Checking" : isHealthy ? "Operational" : "Offline"}
        </span>
        <span className="text-[10px] text-slate-400">GET /api/health</span>
      </div>
    </div>
  );
}
