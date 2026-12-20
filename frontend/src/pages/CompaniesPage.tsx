import { useQuery } from "@tanstack/react-query";
import { Building2, ChevronLeft, ChevronRight, Plus, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";

import { apiFetch } from "../api/client";
import { fetchCompanies } from "../api/companies";
import { useAuth } from "../auth/AuthProvider";

interface CompanyUser {
  id: string;
  name: string;
}

const PAGE_SIZE = 25;
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

export function CompaniesPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { user } = useAuth();
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [industryFilter, setIndustryFilter] = useState("");
  const [cityFilter, setCityFilter] = useState("");
  const [myCompaniesOnly, setMyCompaniesOnly] = useState(false);
  const [page, setPage] = useState(0);

  const usersQuery = useQuery({
    queryKey: ["users", "company-owner-options"],
    queryFn: async ({ signal }) => {
      const response = await apiFetch("/api/users", { signal });
      if (!response.ok) throw new Error("Could not load owners");
      return (await response.json()) as CompanyUser[];
    },
  });

  const filters = useMemo(
    () => ({
      q: search.trim() || undefined,
      owner_id: myCompaniesOnly ? user?.id : ownerFilter || undefined,
      industry: industryFilter.trim() || undefined,
      city: cityFilter.trim() || undefined,
      offset: page * PAGE_SIZE,
      limit: PAGE_SIZE,
    }),
    [search, myCompaniesOnly, user?.id, ownerFilter, industryFilter, cityFilter, page],
  );
  const companiesQuery = useQuery({
    queryKey: ["companies", filters],
    queryFn: ({ signal }) => fetchCompanies(filters, signal),
  });
  const companies = companiesQuery.data;
  const pageCount = companies ? Math.max(1, Math.ceil(companies.total / PAGE_SIZE)) : 1;

  function resetPage(action: () => void) {
    action();
    setPage(0);
  }

  return (
    <div className="space-y-7">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">Sales workspace</p>
          <h1 className="text-[30px] font-semibold tracking-[-0.045em] text-[#14211f] sm:text-[36px]">Companies</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500">Keep company accounts, ownership, and shared context in one place.</p>
        </div>
        <Link to="/companies/new" className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white transition hover:bg-[#24483e]">
          <Plus size={16} /> Add company
        </Link>
      </header>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-4 sm:p-5">
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(240px,1.4fr)_minmax(150px,0.8fr)_minmax(140px,0.7fr)_minmax(140px,0.7fr)_auto]">
          <label className="relative block">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={search} onChange={(event) => resetPage(() => setSearch(event.target.value))} placeholder="Search companies" aria-label="Search companies" className="h-10 w-full rounded-xl border border-slate-200 pl-9 pr-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10" />
          </label>
          <select value={ownerFilter} disabled={myCompaniesOnly} onChange={(event) => resetPage(() => setOwnerFilter(event.target.value))} aria-label="Filter by owner" className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-600 outline-none focus:border-emerald-600 disabled:bg-slate-50">
            <option value="">All owners</option>
            {(usersQuery.data ?? []).map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}
          </select>
          <input value={industryFilter} onChange={(event) => resetPage(() => setIndustryFilter(event.target.value))} placeholder="Industry" aria-label="Filter by industry" className="h-10 rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-emerald-600" />
          <input value={cityFilter} onChange={(event) => resetPage(() => setCityFilter(event.target.value))} placeholder="City" aria-label="Filter by city" className="h-10 rounded-xl border border-slate-200 px-3 text-sm outline-none focus:border-emerald-600" />
          <label className="inline-flex min-h-10 items-center gap-2 whitespace-nowrap px-1 text-xs font-medium text-slate-600">
            <input type="checkbox" checked={myCompaniesOnly} onChange={(event) => resetPage(() => setMyCompaniesOnly(event.target.checked))} className="h-4 w-4 accent-emerald-700" />
            My companies
          </label>
        </div>
      </section>

      <section className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white">
        {companiesQuery.isPending ? (
          <div className="p-10 text-center text-sm text-slate-500">Loading companies…</div>
        ) : companiesQuery.isError ? (
          <div className="p-10 text-center">
            <p className="text-sm text-rose-700">{companiesQuery.error.message}</p>
            <button onClick={() => void companiesQuery.refetch()} className="mt-3 text-sm font-semibold text-emerald-800">Try again</button>
          </div>
        ) : companies?.items.length ? (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-left">
                <thead className="border-b border-slate-100 bg-slate-50/70 text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">
                  <tr><th className="px-5 py-3.5">Company</th><th className="px-4 py-3.5">Owner</th><th className="px-4 py-3.5">Industry</th><th className="px-4 py-3.5">City</th><th className="px-4 py-3.5 text-right">Employees</th><th className="px-5 py-3.5 text-right">Annual revenue (USD)</th></tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {companies.items.map((company) => (
                    <tr
                      key={company.id}
                      role="link"
                      tabIndex={0}
                      onClick={() => navigate(`/companies/${company.id}`)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                          event.preventDefault();
                          navigate(`/companies/${company.id}`);
                        }
                      }}
                      className="cursor-pointer transition hover:bg-emerald-50/30 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-emerald-700"
                    >
                      <td className="px-5 py-4"><span className="font-semibold text-slate-800">{company.name}</span><p className="mt-1 text-[11px] text-slate-400">{company.website || "No website"}</p></td>
                      <td className="px-4 py-4 text-sm text-slate-600">{company.owner.name}</td>
                      <td className="px-4 py-4 text-sm text-slate-600">{company.industry || "—"}</td>
                      <td className="px-4 py-4 text-sm text-slate-600">{company.city || "—"}</td>
                      <td className="px-4 py-4 text-right text-sm text-slate-600">{company.employee_count?.toLocaleString() ?? "—"}</td>
                      <td className="px-5 py-4 text-right text-sm font-medium text-slate-700">{company.annual_revenue == null ? "—" : usd.format(Number(company.annual_revenue))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex flex-col gap-3 border-t border-slate-100 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-slate-500">{companies.total === 0 ? 0 : companies.offset + 1}–{Math.min(companies.offset + companies.items.length, companies.total)} of {companies.total} companies</p>
              <div className="flex items-center gap-2">
                <button disabled={page === 0} onClick={() => setPage((current) => current - 1)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 disabled:cursor-not-allowed disabled:opacity-40"><ChevronLeft size={14} /> Previous</button>
                <span className="px-1 text-xs text-slate-500">Page {page + 1} of {pageCount}</span>
                <button disabled={page + 1 >= pageCount} onClick={() => setPage((current) => current + 1)} className="inline-flex h-8 items-center gap-1 rounded-lg border border-slate-200 px-2.5 text-xs font-medium text-slate-600 disabled:cursor-not-allowed disabled:opacity-40">Next <ChevronRight size={14} /></button>
              </div>
            </div>
          </>
        ) : (
          <div className="flex min-h-64 flex-col items-center justify-center px-6 py-12 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-700"><Building2 size={21} /></span>
            <h2 className="mt-4 text-sm font-semibold text-slate-800">No companies found</h2>
            <p className="mt-1 max-w-sm text-xs leading-5 text-slate-500">Add a company or adjust your search and filters.</p>
            <Link to="/companies/new" className="mt-4 text-xs font-semibold text-emerald-800">Add your first company</Link>
          </div>
        )}
      </section>
    </div>
  );
}
