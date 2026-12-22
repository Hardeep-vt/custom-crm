import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleDollarSign } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import { fetchDeals, fetchPipelines, moveDeal } from "../api/deals";
import { useAuth } from "../auth/AuthProvider";

const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function PipelineBoardPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [selectedPipelineId, setSelectedPipelineId] = useState("");
  const [draggedDealId, setDraggedDealId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null);
  const pipelines = useQuery({ queryKey: ["pipelines"], queryFn: ({ signal }) => fetchPipelines(signal) });
  const pipeline = pipelines.data?.find((item) => item.id === selectedPipelineId) ?? pipelines.data?.[0];
  const deals = useQuery({ queryKey: ["deals", "pipeline-board", pipeline?.id], queryFn: ({ signal }) => fetchDeals({ pipeline_id: pipeline?.id, limit: 100 }, signal), enabled: Boolean(pipeline?.id) });
  const moveMutation = useMutation({
    mutationFn: ({ dealId, stageId }: { dealId: string; stageId: string }) => moveDeal(dealId, stageId),
    onSuccess: async () => {
      setNotice({ text: "Deal moved successfully." });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["deals"] }),
        queryClient.invalidateQueries({ queryKey: ["deal"] }),
        queryClient.invalidateQueries({ queryKey: ["deal-stage-history"] }),
        queryClient.invalidateQueries({ queryKey: ["timeline"] }),
      ]);
    },
    onError: (error) => setNotice({ text: error.message || "Could not move deal. Please try again.", error: true }),
  });
  const stages = [...(pipeline?.stages ?? [])].sort((a, b) => a.sort_order - b.sort_order);
  const draggedDeal = deals.data?.items.find((deal) => deal.id === draggedDealId);

  return <div className="space-y-6">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">Sales workspace</p><h1 className="text-[30px] font-semibold tracking-[-0.045em] text-[#14211f] sm:text-[36px]">Pipeline</h1><p className="mt-2 text-sm leading-6 text-slate-500">Drag deals between stages to update the sales pipeline.</p><Link to="/deals" className="mt-2 inline-block text-xs font-semibold text-emerald-800 hover:underline">View deals list →</Link></div><label className="space-y-1 text-xs font-semibold text-slate-600">Select pipeline<select className="block h-11 min-w-64 rounded-xl border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700" value={pipeline?.id ?? ""} onChange={(e) => setSelectedPipelineId(e.target.value)}>{(pipelines.data ?? []).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></header>
    {notice && <p role={notice.error ? "alert" : "status"} className={`rounded-xl p-3 text-sm ${notice.error ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-800"}`}>{notice.text}<button className="ml-3 underline" onClick={() => setNotice(null)}>Dismiss</button></p>}
    {pipelines.isPending && <p className="rounded-2xl border bg-white p-8 text-sm text-slate-500">Loading pipelines…</p>}{pipelines.isError && <p role="alert" className="rounded-2xl bg-rose-50 p-5 text-sm text-rose-700">{pipelines.error.message}</p>}{pipelines.data?.length === 0 && <p className="rounded-2xl border border-dashed bg-white p-10 text-center text-sm text-slate-500">No pipelines are available yet.</p>}
    {pipeline && (deals.isPending ? <p className="rounded-2xl border bg-white p-8 text-sm text-slate-500">Loading deals…</p> : deals.isError ? <p role="alert" className="rounded-2xl bg-rose-50 p-5 text-sm text-rose-700">{deals.error.message}</p> : <div className="flex gap-4 overflow-x-auto pb-4">
      {stages.map((stage) => { const stageDeals = deals.data?.items.filter((deal) => deal.stage_id === stage.id) ?? []; const total = stageDeals.reduce((sum, deal) => sum + Number(deal.amount ?? 0), 0); return <section key={stage.id} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); if (draggedDeal && draggedDeal.stage_id !== stage.id) moveMutation.mutate({ dealId: draggedDeal.id, stageId: stage.id }); setDraggedDealId(null); }} className={`w-[290px] shrink-0 rounded-2xl border p-3 transition-colors ${draggedDealId ? "border-emerald-300 bg-emerald-50/50" : "border-slate-200/80 bg-slate-50/80"}`}>
        <header className="mb-3 px-1 py-1"><div className="flex items-center justify-between gap-2"><h2 className="text-sm font-semibold text-slate-800">{stage.name}</h2><span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-500">{stageDeals.length}</span></div><p className="mt-1 text-xs text-slate-500">{usd.format(total)} total</p></header>
        <div className="min-h-24 space-y-3">{stageDeals.length ? stageDeals.map((deal) => { const canMove = user?.role === "lead" || user?.id === deal.owner_id; return <article key={deal.id} draggable={canMove && !moveMutation.isPending} onDragStart={(event) => { setDraggedDealId(deal.id); event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", deal.id); }} onDragEnd={() => setDraggedDealId(null)} className={`rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm ${canMove ? "cursor-grab active:cursor-grabbing" : ""} ${draggedDealId === deal.id ? "opacity-40" : ""}`}><Link to={`/deals/${deal.id}`} className="text-sm font-semibold text-slate-800 hover:text-emerald-800 hover:underline">{deal.name}</Link><p className="mt-2 text-xs text-slate-500">{deal.company.name}</p><p className="mt-1 text-xs text-slate-500">Owner: {deal.owner.name}</p><p className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700"><CircleDollarSign size={14} className="text-emerald-700" />{deal.amount == null ? "Amount not set" : usd.format(Number(deal.amount))}</p><p className="mt-2 text-xs text-slate-500">Closes: {deal.expected_close_date ?? "Not set"} · {deal.priority} priority</p>{canMove && <p className="mt-3 border-t border-slate-100 pt-2 text-[10px] text-slate-400">Drag to move</p>}</article>; }) : <p className="rounded-xl border border-dashed border-slate-200 bg-white/70 px-3 py-6 text-center text-xs text-slate-400">No deals in this stage</p>}</div>
      </section>; })}
    </div>)}
  </div>;
}
