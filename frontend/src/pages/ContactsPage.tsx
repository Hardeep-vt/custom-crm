import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, Plus, Search, UsersRound } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";

import { fetchContacts } from "../api/contacts";
import { useAuth } from "../auth/AuthProvider";

const PAGE_SIZE = 25;

export function ContactsPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [search, setSearch] = useState("");
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(0);
  const filters = useMemo(() => ({ q: search.trim() || undefined, owner_id: mine ? user?.id : undefined, offset: page * PAGE_SIZE, limit: PAGE_SIZE }), [search, mine, user?.id, page]);
  const query = useQuery({ queryKey: ["contacts", filters], queryFn: ({ signal }) => fetchContacts(filters, signal) });
  const pageCount = query.data ? Math.max(1, Math.ceil(query.data.total / PAGE_SIZE)) : 1;

  return <div className="space-y-7">
    <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end"><div><p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">Sales workspace</p><h1 className="text-[30px] font-semibold tracking-[-0.045em] text-[#14211f] sm:text-[36px]">Contacts</h1><p className="mt-2 text-sm text-slate-500">Keep track of the people behind your company relationships.</p></div><Link to="/contacts/new" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e]"><Plus size={16} /> Add contact</Link></header>
    <section className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
      <label className="relative block w-full sm:max-w-md"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(0); }} placeholder="Search contacts" aria-label="Search contacts" className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-600" /></label>
      <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600"><input type="checkbox" checked={mine} onChange={(event) => { setMine(event.target.checked); setPage(0); }} className="h-4 w-4 accent-emerald-700" />My contacts</label>
    </section>
    <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
      {query.isPending ? <p className="p-10 text-center text-sm text-slate-500">Loading contacts…</p> : query.isError ? <div role="alert" className="p-10 text-center text-sm text-rose-700">{query.error.message}</div> : query.data.items.length ? <>
        <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left"><thead className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400"><tr><th className="px-5 py-3.5">Name</th><th className="px-4 py-3.5">Position</th><th className="px-4 py-3.5">Company</th><th className="px-4 py-3.5">Email</th><th className="px-5 py-3.5">Phone</th></tr></thead><tbody className="divide-y divide-slate-100">{query.data.items.map((contact) => <tr key={contact.id} role="link" tabIndex={0} onClick={() => navigate(`/contacts/${contact.id}`)} onKeyDown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); navigate(`/contacts/${contact.id}`); } }} className="cursor-pointer hover:bg-emerald-50/30 focus-visible:outline-2 focus-visible:outline-emerald-700"><td className="px-5 py-4 text-sm font-semibold text-slate-800">{contact.first_name} {contact.last_name}</td><td className="px-4 py-4 text-sm text-slate-600">{contact.position || "—"}</td><td className="px-4 py-4 text-sm text-slate-600">{contact.company?.name || "—"}</td><td className="px-4 py-4 text-sm text-slate-600">{contact.email || "—"}</td><td className="px-5 py-4 text-sm text-slate-600">{contact.phone || "—"}</td></tr>)}</tbody></table></div>
        <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"><p className="text-xs text-slate-500">{query.data.offset + 1}–{Math.min(query.data.offset + query.data.items.length, query.data.total)} of {query.data.total} contacts</p><div className="flex items-center gap-2"><button disabled={page === 0} onClick={() => setPage((value) => value - 1)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs disabled:opacity-40"><ChevronLeft size={14} />Previous</button><span className="text-xs text-slate-500">Page {page + 1} of {pageCount}</span><button disabled={page + 1 >= pageCount} onClick={() => setPage((value) => value + 1)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs disabled:opacity-40">Next<ChevronRight size={14} /></button></div></div>
      </> : <div className="flex min-h-64 flex-col items-center justify-center px-6 text-center"><UsersRound size={24} className="text-emerald-700" /><h2 className="mt-4 text-sm font-semibold text-slate-800">No contacts found</h2><p className="mt-1 text-xs text-slate-500">Add a contact or adjust your search.</p></div>}
    </section>
  </div>;
}
