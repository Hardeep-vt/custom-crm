import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Building2, CalendarDays, UserRound } from "lucide-react";
import { Link, useNavigate, useParams } from "react-router";

import { fetchDeal, fetchDealStageHistory } from "../api/deals";
import { useAuth } from "../auth/AuthProvider";

const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 2,
});

export function DealDetailsPage() {
  const { dealId = "" } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();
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
        {canEdit && (
          <button
            type="button"
            onClick={() => navigate("/deals", { state: { editDeal: record } })}
            className="rounded-xl bg-[#18342d] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#24483e]"
          >
            Edit deal
          </button>
        )}
      </header>

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <InfoCard icon={<Building2 size={17} />} label="Company" value={record.company.name} />
        <InfoCard
          icon={<UserRound size={17} />}
          label="Primary contact"
          value={record.primary_contact ? `${record.primary_contact.first_name} ${record.primary_contact.last_name}` : "Not set"}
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

function InfoCard({
  icon,
  label,
  value,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl border border-slate-200/80 bg-white p-4">
      <p className="flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">{icon}{label}</p>
      <p className="mt-2 text-sm font-semibold capitalize text-slate-800">{value}</p>
    </div>
  );
}
