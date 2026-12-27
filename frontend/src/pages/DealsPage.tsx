import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { BriefcaseBusiness, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router";

import { fetchCompanies } from "../api/companies";
import { archiveDeal, fetchDeals, fetchPipelines, saveDeal } from "../api/deals";
import type { Deal, DealDraft } from "../api/deals";
import { fetchContacts } from "../api/contacts";
import { apiFetch } from "../api/client";
import { useAuth } from "../auth/AuthProvider";

interface DealUser {
  id: string;
  name: string;
}

const inputClass =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-700 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10";
const usd = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  maximumFractionDigits: 0,
});

export function DealsPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const paramCompanyId = searchParams.get("company_id") ?? "";
  const paramContactId = searchParams.get("contact_id") ?? "";
  const initialDeal = (location.state as { editDeal?: Deal } | null)?.editDeal ?? null;
  const hasPrefill = Boolean(!initialDeal && (paramCompanyId || paramContactId));
  const [search, setSearch] = useState("");
  const [pipelineFilter, setPipelineFilter] = useState("");
  const [stageFilter, setStageFilter] = useState("");
  const [editing, setEditing] = useState<Deal | null>(initialDeal);
  const [formOpen, setFormOpen] = useState(initialDeal !== null || hasPrefill);
  const [name, setName] = useState(initialDeal?.name ?? "");
  const [pipelineId, setPipelineId] = useState(initialDeal?.pipeline_id ?? "");
  const [stageId, setStageId] = useState(initialDeal?.stage_id ?? "");
  const [companyId, setCompanyId] = useState(initialDeal?.company_id ?? paramCompanyId);
  const [contactId, setContactId] = useState(initialDeal?.primary_contact_id ?? paramContactId);
  const [ownerId, setOwnerId] = useState(initialDeal?.owner_id ?? user?.id ?? "");
  const [amount, setAmount] = useState(initialDeal?.amount == null ? "" : String(initialDeal.amount));
  const [expectedCloseDate, setExpectedCloseDate] = useState(initialDeal?.expected_close_date ?? "");
  const [priority, setPriority] = useState<DealDraft["priority"]>(initialDeal?.priority ?? "medium");

  const pipelines = useQuery({
    queryKey: ["pipelines"],
    queryFn: ({ signal }) => fetchPipelines(signal),
  });
  const deals = useQuery({
    queryKey: ["deals", search, pipelineFilter, stageFilter],
    queryFn: ({ signal }) =>
      fetchDeals(
        {
          q: search.trim() || undefined,
          pipeline_id: pipelineFilter || undefined,
          stage_id: stageFilter || undefined,
          limit: 100,
        },
        signal,
      ),
  });
  const companies = useQuery({
    queryKey: ["deal-companies"],
    queryFn: ({ signal }) => fetchCompanies({ limit: 100 }, signal),
  });
  const contacts = useQuery({
    queryKey: ["deal-contacts", companyId],
    queryFn: ({ signal }) => fetchContacts({ company_id: companyId, limit: 100 }, signal),
    enabled: Boolean(companyId),
  });
  const users = useQuery({
    queryKey: ["deal-users"],
    queryFn: async ({ signal }) => {
      const response = await apiFetch("/api/users", { signal });
      if (!response.ok) throw new Error("Could not load deal owners");
      return (await response.json()) as DealUser[];
    },
  });

  const selectedPipeline = pipelines.data?.find((pipeline) => pipeline.id === pipelineId);
  const availableContacts = contacts.data?.items ?? [];
  const stageOptions = useMemo(() => {
    const stages = pipelines.data?.find((pipeline) => pipeline.id === pipelineFilter)?.stages ?? [];
    return [...stages].sort((a, b) => a.sort_order - b.sort_order);
  }, [pipelines.data, pipelineFilter]);

  const saveMutation = useMutation({
    mutationFn: (draft: DealDraft) => saveDeal(draft, editing?.id),
    onSuccess: async () => {
      setEditing(null);
      setFormOpen(false);
      resetForm();
      if (paramCompanyId || paramContactId) {
        setSearchParams({}, { replace: true });
      }
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["deals"] }),
        queryClient.invalidateQueries({ queryKey: ["timeline"] }),
      ]);
    },
  });
  const archiveMutation = useMutation({
    mutationFn: archiveDeal,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["deals"] }),
        queryClient.invalidateQueries({ queryKey: ["timeline"] }),
      ]);
    },
  });

  function resetForm() {
    setName("");
    setPipelineId("");
    setStageId("");
    setCompanyId("");
    setContactId("");
    setOwnerId("");
    setAmount("");
    setExpectedCloseDate("");
    setPriority("medium");
  }

  function startEditing(deal?: Deal) {
    setEditing(deal ?? null);
    setFormOpen(true);
    setName(deal?.name ?? "");
    setPipelineId(deal?.pipeline_id ?? "");
    setStageId(deal?.stage_id ?? "");
    setCompanyId(deal?.company_id ?? "");
    setContactId(deal?.primary_contact_id ?? "");
    setOwnerId(deal?.owner_id ?? user?.id ?? "");
    setAmount(deal?.amount == null ? "" : String(deal.amount));
    setExpectedCloseDate(deal?.expected_close_date ?? "");
    setPriority(deal?.priority ?? "medium");
    saveMutation.reset();
    if (location.state) {
      navigate(location.pathname, { replace: true, state: null });
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!pipelineId || !stageId || !companyId) return;
    saveMutation.mutate({
      name,
      pipeline_id: pipelineId,
      stage_id: stageId,
      company_id: companyId,
      ...(user?.role === "lead" ? { owner_id: ownerId } : {}),
      primary_contact_id: contactId || null,
      expected_close_date: expectedCloseDate || null,
      priority,
      amount: amount === "" ? null : Number(amount),
    });
  }

  return (
    <div className="space-y-7">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">
            Sales workspace
          </p>
          <h1 className="text-[30px] font-semibold tracking-[-0.045em] text-[#14211f] sm:text-[36px]">
            Deals
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">
            Track opportunities, owners, value, and progress through each sales pipeline.
          </p>
        </div>
        <button
          type="button"
          onClick={() => startEditing()}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white transition hover:bg-[#24483e]"
        >
          <Plus size={16} /> Add deal
        </button>
      </header>

      {formOpen && (
        <form
          onSubmit={submit}
          className="grid gap-4 rounded-2xl border border-slate-200/80 bg-white p-5 sm:grid-cols-2 xl:grid-cols-3"
        >
          <div className="sm:col-span-2 xl:col-span-3">
            <h2 className="text-base font-semibold text-slate-800">
              {editing ? "Edit deal" : "Create a deal"}
            </h2>
          </div>
          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            Deal name
            <input className={inputClass} required maxLength={200} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Acme annual platform agreement" />
          </label>
          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            Pipeline
            <select className={inputClass} required value={pipelineId} onChange={(e) => { setPipelineId(e.target.value); setStageId(""); }}>
              <option value="">Select pipeline</option>
              {(pipelines.data ?? []).map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            Stage
            <select className={inputClass} required value={stageId} onChange={(e) => setStageId(e.target.value)} disabled={!pipelineId}>
              <option value="">Select stage</option>
              {selectedPipeline && [...selectedPipeline.stages].sort((a, b) => a.sort_order - b.sort_order).map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            Company
            <select className={inputClass} required value={companyId} onChange={(e) => { setCompanyId(e.target.value); setContactId(""); }}>
              <option value="">Select company</option>
              {(companies.data?.items ?? []).map((company) => <option key={company.id} value={company.id}>{company.name}</option>)}
            </select>
          </label>
          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            Primary contact
            <select className={inputClass} value={contactId} onChange={(e) => setContactId(e.target.value)}>
              <option value="">No primary contact</option>
              {availableContacts.map((contact) => <option key={contact.id} value={contact.id}>{contact.first_name} {contact.last_name}</option>)}
            </select>
          </label>
          {user?.role === "lead" && (
            <label className="space-y-1.5 text-xs font-semibold text-slate-700">
              Deal owner
              <select className={inputClass} required value={ownerId} onChange={(e) => setOwnerId(e.target.value)}>
                <option value="">Select owner</option>
                {(users.data ?? []).map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
              </select>
            </label>
          )}
          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            Amount (USD)
            <input className={inputClass} type="number" min="0" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0.00" />
          </label>
          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            Expected close date
            <input className={inputClass} type="date" value={expectedCloseDate} onChange={(e) => setExpectedCloseDate(e.target.value)} />
          </label>
          <label className="space-y-1.5 text-xs font-semibold text-slate-700">
            Priority
            <select className={inputClass} value={priority} onChange={(e) => setPriority(e.target.value as DealDraft["priority"])}>
              <option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option>
            </select>
          </label>
          <div className="flex items-center gap-3 sm:col-span-2 xl:col-span-3">
            <button disabled={saveMutation.isPending} className="rounded-xl bg-[#18342d] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#24483e] disabled:opacity-50">
              {saveMutation.isPending ? "Saving…" : editing ? "Save changes" : "Create deal"}
            </button>
            <button type="button" onClick={() => { setFormOpen(false); setEditing(null); resetForm(); saveMutation.reset(); }} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-semibold text-slate-600 hover:bg-slate-50">Cancel</button>
            {saveMutation.isError && <p role="alert" className="text-xs text-rose-700">{saveMutation.error.message}</p>}
          </div>
        </form>
      )}

      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(260px,1.5fr)_minmax(200px,1fr)_minmax(180px,0.8fr)]">
          <label className="relative block">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input className={`${inputClass} pl-9`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search deals or companies" aria-label="Search deals or companies" />
          </label>
          <select className={inputClass} value={pipelineFilter} onChange={(e) => { setPipelineFilter(e.target.value); setStageFilter(""); }} aria-label="Filter by pipeline">
            <option value="">All pipelines</option>
            {(pipelines.data ?? []).map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
          </select>
          <select className={inputClass} value={stageFilter} onChange={(e) => setStageFilter(e.target.value)} aria-label="Filter by stage" disabled={!pipelineFilter}>
            <option value="">All stages</option>
            {stageOptions.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
          </select>
        </div>
      </section>

      {(deals.isError || pipelines.isError) && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{deals.error?.message ?? pipelines.error?.message}</p>}
      {archiveMutation.isError && <p role="alert" className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700">{archiveMutation.error.message}</p>}
      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        {deals.isPending ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading deals…</div>
        ) : deals.data?.items.length ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[950px] text-left">
              <thead className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                <tr><th className="px-5 py-3.5">Deal</th><th className="px-4 py-3.5">Pipeline / stage</th><th className="px-4 py-3.5">Owner</th><th className="px-4 py-3.5">Expected close</th><th className="px-4 py-3.5">Priority</th><th className="px-4 py-3.5 text-right">Amount (USD)</th><th className="px-5 py-3.5 text-right">Actions</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {deals.data.items.map((deal) => (
                  <tr
                    key={deal.id}
                    onClick={() => navigate(`/deals/${deal.id}`)}
                    className="cursor-pointer transition hover:bg-emerald-50/30 focus-within:bg-emerald-50/30"
                  >
                    <td className="px-5 py-4">
                      <Link
                        to={`/deals/${deal.id}`}
                        onClick={(event) => event.stopPropagation()}
                        className="font-semibold text-slate-800 hover:text-emerald-800 hover:underline"
                      >
                        {deal.name}
                      </Link>
                      <p className="mt-1 text-[11px] text-slate-500">{deal.company.name}{deal.primary_contact ? ` · ${deal.primary_contact.first_name} ${deal.primary_contact.last_name}` : ""}</p>
                    </td>
                    <td className="px-4 py-4"><p className="text-sm font-medium text-slate-700">{deal.pipeline.name}</p><span className="mt-1 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-semibold text-emerald-800">{deal.stage.name}</span></td>
                    <td className="px-4 py-4 text-sm text-slate-600">{deal.owner.name}</td>
                    <td className="px-4 py-4 text-sm text-slate-600">{deal.expected_close_date ? new Date(`${deal.expected_close_date}T00:00:00`).toLocaleDateString() : "—"}</td>
                    <td className="px-4 py-4"><span className={`inline-flex rounded-full px-2.5 py-1 text-[10px] font-semibold capitalize ${deal.priority === "high" ? "bg-rose-50 text-rose-700" : deal.priority === "low" ? "bg-slate-100 text-slate-600" : "bg-amber-50 text-amber-800"}`}>{deal.priority}</span></td>
                    <td className="px-4 py-4 text-right text-sm font-semibold text-slate-700">{deal.amount == null ? "—" : usd.format(Number(deal.amount))}</td>
                    <td className="cursor-default px-5 py-4" onClick={(event) => event.stopPropagation()}><div className="flex justify-end gap-2">{(user?.role === "lead" || user?.id === deal.owner_id) && <button type="button" onClick={() => startEditing(deal)} className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50">Edit</button>}<button type="button" aria-label={`Archive ${deal.name}`} disabled={archiveMutation.isPending || (user?.role !== "lead" && user?.id !== deal.owner_id)} onClick={() => { if (window.confirm(`Archive "${deal.name}"?`)) archiveMutation.mutate(deal.id); }} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700 disabled:cursor-not-allowed disabled:opacity-35"><Trash2 size={14} /></button></div></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex min-h-64 flex-col items-center justify-center px-6 py-12 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"><BriefcaseBusiness size={21} /></span>
            <h2 className="mt-4 text-sm font-semibold text-slate-800">No deals found</h2>
            <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">Add an opportunity or change the pipeline and search filters.</p>
            <button type="button" onClick={() => startEditing()} className="mt-4 text-xs font-semibold text-emerald-800">Add your first deal</button>
          </div>
        )}
      </section>
      {deals.data && <p className="text-right text-xs text-slate-500">Showing {deals.data.items.length} of {deals.data.total} deals</p>}
    </div>
  );
}
