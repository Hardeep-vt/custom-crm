import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BriefcaseBusiness,
  Building2,
  CircleHelp,
  ContactRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  PanelsTopLeft,
  Search,
  ShieldCheck,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";

import { useAuth } from "../auth/AuthProvider";
import { request, type Task } from "../pages/TasksPage";
import { NotificationBell } from "./NotificationBell";
import { ReminderBanner } from "./TaskSummary";

const navigation = [
  { to: "/dashboard", label: "Dashboard", Icon: LayoutDashboard },
  { to: "/companies", label: "Companies", Icon: Building2 },
  { to: "/contacts", label: "Contacts", Icon: ContactRound },
  { to: "/deals", label: "Deals", Icon: BriefcaseBusiness },
  { to: "/pipeline", label: "Pipeline", Icon: PanelsTopLeft },
  { to: "/tasks", label: "Tasks", Icon: ListChecks },
];

export function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const navItems =
    user?.role === "lead"
      ? [...navigation, { to: "/lead-overview", label: "Lead overview", Icon: ShieldCheck }]
      : navigation;
  const currentPage =
    navItems.find((item) => location.pathname.startsWith(item.to))?.label ?? "Dashboard";
  const [quickSearch, setQuickSearch] = useState("");

  const tasksQuery = useQuery({
    queryKey: ["tasks"],
    queryFn: () => request<Task[]>("/api/tasks"),
    refetchInterval: 60_000,
  });

  const openTaskCount =
    tasksQuery.data?.filter((t) => t.status === "open" && t.assignee_id === user?.id).length ?? 0;

  function handleQuickSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const q = quickSearch.trim();
    navigate(q ? `/companies?q=${encodeURIComponent(q)}` : "/companies");
  }

  return (
    <div className="min-h-screen bg-[#f5f7f6] text-slate-900 lg:flex">
      <aside className="sidebar-shell flex w-full flex-col bg-[#12201d] text-white lg:sticky lg:top-0 lg:h-screen lg:w-[252px] lg:shrink-0">
        <div className="flex items-center gap-3 px-5 py-5 lg:px-6 lg:py-7">
          <div className="brand-mark flex h-10 w-10 items-center justify-center rounded-2xl bg-[#b8ed79] text-[#12201d]">
            <Activity size={21} strokeWidth={2.6} />
          </div>
          <div>
            <p className="text-[15px] font-semibold tracking-[-0.03em]">Custom CRM</p>
            <p className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-100/50">
              Sales workspace
            </p>
          </div>
        </div>

        <div className="px-4 pb-2 pt-1 lg:px-4 lg:pt-5">
          <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400/70">
            Workspace
          </p>
          <nav aria-label="Main navigation" className="flex gap-1 overflow-x-auto lg:flex-col">
            {navItems.map(({ to, label, Icon }) => (
              <NavLink
                key={to}
                to={to}
                end
                className={({ isActive }) =>
                  `nav-link group flex shrink-0 items-center gap-3 rounded-xl px-3 py-2.5 text-[13px] font-medium transition ${
                    isActive
                      ? "bg-white/10 text-white shadow-inner shadow-white/[0.02]"
                      : "text-slate-300/75 hover:bg-white/[0.06] hover:text-white"
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      size={17}
                      strokeWidth={isActive ? 2.2 : 1.8}
                      className={
                        isActive ? "text-[#b8ed79]" : "text-slate-400 group-hover:text-white"
                      }
                    />
                    <span>{label}</span>
                    {label === "Tasks" && (
                      <span className="ml-auto hidden rounded-full bg-white/10 px-2 py-0.5 text-[10px] text-white/80 lg:inline-flex">
                        {openTaskCount}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
        </div>

        <div className="mt-auto hidden px-4 pb-5 lg:block">
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-4">
            <div className="mb-3 flex items-center gap-2 text-[11px] font-semibold text-white/80">
              <span className="h-1.5 w-1.5 rounded-full bg-[#b8ed79]" />
              Your workspace
            </div>
            <p className="text-xs leading-5 text-slate-400">
              A focused space for better customer conversations.
            </p>
            <div className="mt-4 h-1 overflow-hidden rounded-full bg-white/10">
              <div className="h-full w-1/2 rounded-full bg-[#b8ed79]" />
            </div>
            <p className="mt-2 text-[10px] text-slate-500">Sales team | v1</p>
          </div>
          <p className="px-2 pt-5 text-[10px] text-slate-500">CUSTOM CRM | PRIVATE WORKSPACE</p>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="topbar sticky top-0 z-10 flex h-[72px] items-center justify-between border-b border-slate-200/80 bg-[#f8faf9]/90 px-5 backdrop-blur-xl sm:px-8 lg:px-10">
          <div className="flex items-center gap-3 text-[13px]">
            <span className="hidden text-slate-400 sm:inline">Workspace</span>
            <span className="hidden text-slate-300 sm:inline">/</span>
            <span className="font-semibold text-slate-700">{currentPage}</span>
          </div>
          <div className="flex items-center gap-3">
            <form
              onSubmit={handleQuickSearch}
              className="search-box hidden h-10 w-[230px] items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-slate-500 md:flex xl:w-[270px]"
            >
              <Search size={15} className="shrink-0 text-slate-400" />
              <input
                type="search"
                value={quickSearch}
                onChange={(e) => setQuickSearch(e.target.value)}
                placeholder="Search companies…"
                aria-label="Quick search companies"
                className="w-full bg-transparent text-xs text-slate-700 outline-none placeholder:text-slate-400"
              />
            </form>
            <div className="hidden h-9 items-center gap-2 rounded-xl border border-slate-200/80 bg-white/75 px-3 text-[11px] font-medium text-slate-500 sm:flex">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
              Sales workspace
            </div>
            <NotificationBell />
            <CircleHelp
              className="hidden text-slate-400 sm:block"
              size={18}
              strokeWidth={1.8}
              aria-label="Help"
            />
            <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3 sm:pl-4">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e6f4d9] text-xs font-bold uppercase text-[#24533a]">
                {user?.name
                  .split(/\s+/)
                  .map((part) => part[0])
                  .slice(0, 2)
                  .join("")}
              </span>
              <div className="hidden min-w-0 sm:block">
                <p className="max-w-36 truncate text-xs font-semibold text-slate-700">
                  {user?.name}
                </p>
                <p className="mt-0.5 text-[10px] capitalize text-slate-400">
                  {user?.role === "lead" ? "Team lead" : "Sales rep"}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={logout}
              className="flex h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-600 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
              aria-label="Log out"
            >
              <LogOut size={14} />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </header>

        <main className="w-full flex-1 px-5 py-7 sm:px-8 sm:py-9 lg:px-10 lg:py-10">
          <div className="mx-auto w-full max-w-[1240px]">
            <ReminderBanner />
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
