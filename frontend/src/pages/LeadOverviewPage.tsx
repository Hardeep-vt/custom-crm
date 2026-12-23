import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  BriefcaseBusiness,
  Building2,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { fetchLeadOverview } from "../api/lead";
import { runReminderJobs } from "../api/notifications";
import { useAuth } from "../auth/AuthProvider";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function LeadOverviewPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [jobResult, setJobResult] = useState<string | null>(null);

  const overviewQuery = useQuery({
    queryKey: ["lead-overview"],
    queryFn: ({ signal }) => fetchLeadOverview(signal),
    enabled: user?.role === "lead",
  });

  const runJobsMutation = useMutation({
    mutationFn: runReminderJobs,
    onSuccess: async (res) => {
      setJobResult(
        `Checked reminders: ${res.task_deadline_created} due-24h, ` +
          `${res.task_overdue_created} overdue, ${res.email_followup_created} 10-day email alerts.`,
      );
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  if (user?.role !== "lead") {
    return (
      <div className="rounded-2xl border border-amber-200 bg-amber-50 p-8 text-center">
        <p className="text-sm font-semibold text-amber-900">
          Sales Lead access required
        </p>
        <p className="mt-1 text-xs text-amber-800">
          This team overview is available only to accounts with the Sales Lead role.
        </p>
      </div>
    );
  }

  if (overviewQuery.isPending) {
    return <p className="p-10 text-center text-sm text-slate-500">Loading team overview…</p>;
  }
  if (overviewQuery.isError || !overviewQuery.data) {
    return (
      <p role="alert" className="rounded-2xl bg-rose-50 p-6 text-sm text-rose-700">
        {overviewQuery.error?.message ?? "Could not load sales lead overview"}
      </p>
    );
  }

  const data = overviewQuery.data;
  const maxStageAmount = Math.max(
    1,
    ...data.stages.map((s) => Number(s.total_amount ?? 0)),
  );

  return (
    <div className="space-y-7">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="mb-2 inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">
            <ShieldCheck size={13} /> Sales lead view
          </p>
          <h1 className="text-[30px] font-semibold tracking-[-0.045em] text-[#14211f] sm:text-[36px]">
            Team Overview
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Monitor team pipeline health, rep workload, overdue follow-ups, and trigger reminder
            checks across the workspace.
          </p>
        </div>
        <button
          type="button"
          disabled={runJobsMutation.isPending}
          onClick={() => runJobsMutation.mutate()}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#18342d] px-4 text-xs font-semibold text-white transition hover:bg-[#24483e] disabled:opacity-50"
        >
          <RefreshCw size={14} className={runJobsMutation.isPending ? "animate-spin" : ""} />
          Run reminder jobs now
        </button>
      </header>

      {jobResult && (
        <p
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900"
        >
          <span>{jobResult}</span>
          <button type="button" onClick={() => setJobResult(null)} className="underline">
            Dismiss
          </button>
        </p>
      )}

      {runJobsMutation.isError && (
        <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs text-rose-700">
          {runJobsMutation.error.message}
        </p>
      )}

      {/* Team KPIs */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Open pipeline"
          value={usd.format(Number(data.open_pipeline_amount))}
          sub={`${data.open_deals_count} active deal(s)`}
          icon={<TrendingUp size={17} />}
        />
        <KpiCard
          label="Closed won"
          value={usd.format(Number(data.won_amount))}
          sub={`${data.won_deals_count} won · ${data.lost_deals_count} lost`}
          icon={<CheckCircle2 size={17} />}
          tone="emerald"
        />
        <KpiCard
          label="Overdue tasks"
          value={String(data.overdue_tasks_count)}
          sub={`${data.open_tasks_count} total open across team`}
          icon={<AlertTriangle size={17} />}
          tone={data.overdue_tasks_count > 0 ? "rose" : "slate"}
        />
        <KpiCard
          label="Team footprint"
          value={`${data.total_companies} co.`}
          sub={`${data.total_contacts} contacts · ${data.activities_last_7d} activities (7d)`}
          icon={<Building2 size={17} />}
        />
      </section>

      {/* Pipeline by Stage */}
      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-800">Pipeline by stage</h2>
            <p className="mt-1 text-xs text-slate-500">
              Deal counts and USD volume across every pipeline stage.
            </p>
          </div>
          <Link to="/pipeline" className="text-xs font-semibold text-emerald-800 hover:underline">
            Open Kanban board →
          </Link>
        </div>
        {data.stages.length === 0 ? (
          <p className="mt-4 text-xs text-slate-500">No pipeline stages configured yet.</p>
        ) : (
          <div className="mt-5 space-y-3">
            {data.stages.map((stage) => {
              const amount = Number(stage.total_amount ?? 0);
              const pct = Math.min(100, Math.round((amount / maxStageAmount) * 100));
              return (
                <div key={stage.stage_name} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-slate-700">
                      {stage.stage_name}{" "}
                      <span className="font-normal text-slate-400">
                        ({stage.deals_count} {stage.deals_count === 1 ? "deal" : "deals"})
                      </span>
                    </span>
                    <span className="font-semibold text-slate-800">{usd.format(amount)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${
                        stage.is_won
                          ? "bg-emerald-600"
                          : stage.is_lost
                            ? "bg-rose-400"
                            : "bg-[#18342d]"
                      }`}
                      style={{ width: `${stage.deals_count > 0 ? Math.max(4, pct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Rep workload & performance table */}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-800">Rep breakdown</h2>
          <p className="mt-1 text-xs text-slate-500">
            Accounts, open pipeline, closed won revenue, tasks, and recent activity per teammate.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[780px] text-left">
            <thead className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
              <tr>
                <th className="px-5 py-3">Teammate</th>
                <th className="px-4 py-3">Companies</th>
                <th className="px-4 py-3">Open deals</th>
                <th className="px-4 py-3">Open pipeline</th>
                <th className="px-4 py-3">Won</th>
                <th className="px-4 py-3">Tasks (Overdue)</th>
                <th className="px-5 py-3 text-right">Activities (7d)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {data.reps.map((rep) => (
                <tr key={rep.user_id} className="hover:bg-emerald-50/20">
                  <td className="px-5 py-3.5">
                    <p className="font-semibold text-slate-800">{rep.name}</p>
                    <p className="text-[11px] capitalize text-slate-400">
                      {rep.role} · {rep.team}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 text-slate-700">{rep.companies_count}</td>
                  <td className="px-4 py-3.5 text-slate-700">{rep.open_deals_count}</td>
                  <td className="px-4 py-3.5 font-semibold text-slate-800">
                    {usd.format(Number(rep.open_pipeline_amount))}
                  </td>
                  <td className="px-4 py-3.5 text-emerald-800">
                    {rep.won_deals_count} ({usd.format(Number(rep.won_amount))})
                  </td>
                  <td className="px-4 py-3.5">
                    <span className="text-slate-700">{rep.open_tasks_count}</span>
                    {rep.overdue_tasks_count > 0 && (
                      <span className="ml-1.5 rounded-full bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-700">
                        {rep.overdue_tasks_count} overdue
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3.5 text-right font-medium text-slate-700">
                    {rep.activities_last_7d}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Attention lists */}
      <section className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-800">Overdue tasks across team</h2>
            <Link to="/tasks" className="text-xs font-semibold text-emerald-800 hover:underline">
              All tasks →
            </Link>
          </div>
          {data.overdue_tasks.length ? (
            <div className="mt-4 divide-y divide-slate-100">
              {data.overdue_tasks.map((task) => (
                <div key={task.id} className="py-3 first:pt-1 last:pb-1">
                  <p className="text-sm font-semibold text-slate-800">{task.title}</p>
                  <p className="mt-0.5 text-xs text-rose-700">
                    Assigned to {task.assignee_name} · Due{" "}
                    {new Date(task.due_at).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-xl bg-slate-50 px-4 py-5 text-xs text-slate-500">
              No overdue tasks across the sales team right now.
            </p>
          )}
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-800">Recent open deals</h2>
            <Link to="/deals" className="text-xs font-semibold text-emerald-800 hover:underline">
              All deals →
            </Link>
          </div>
          {data.recent_open_deals.length ? (
            <div className="mt-4 divide-y divide-slate-100">
              {data.recent_open_deals.map((deal) => (
                <Link
                  key={deal.id}
                  to={`/deals/${deal.id}`}
                  className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1 hover:bg-emerald-50/30"
                >
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 truncate text-sm font-semibold text-slate-800">
                      <BriefcaseBusiness size={14} className="shrink-0 text-emerald-700" />
                      {deal.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {deal.company_name} · {deal.stage_name} · {deal.owner_name}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs font-semibold text-slate-700">
                    {deal.amount == null ? "—" : usd.format(Number(deal.amount))}
                  </span>
                </Link>
              ))}
            </div>
          ) : (
            <p className="mt-4 rounded-xl bg-slate-50 px-4 py-5 text-xs text-slate-500">
              No active open deals yet.
            </p>
          )}
        </div>
      </section>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  icon,
  tone = "slate",
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
  tone?: "slate" | "emerald" | "rose";
}) {
  const badge =
    tone === "emerald"
      ? "bg-emerald-50 text-emerald-700"
      : tone === "rose"
        ? "bg-rose-50 text-rose-700"
        : "bg-slate-100 text-slate-600";
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-5">
      <div className="flex items-start justify-between">
        <div>
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-3 text-2xl font-semibold tracking-tight text-slate-800">{value}</p>
        </div>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${badge}`}>
          {icon}
        </span>
      </div>
      <p className="mt-3 text-[11px] text-slate-400">{sub}</p>
    </div>
  );
}
