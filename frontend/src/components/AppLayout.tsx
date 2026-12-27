import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  BriefcaseBusiness,
  Building2,
  ChevronDown,
  CircleHelp,
  ContactRound,
  FileText,
  LayoutDashboard,
  ListChecks,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  PanelsTopLeft,
  Search,
  ShieldCheck,
  UsersRound,
} from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router";

import { useAuth, type CurrentUser } from "../auth/AuthProvider";
import { request, type Task } from "../pages/TasksPage";
import { NotificationBell } from "./NotificationBell";
import { ReminderBanner } from "./TaskSummary";

const navigation = [
  { to: "/dashboard", label: "Dashboard", Icon: LayoutDashboard },
  { to: "/companies", label: "Companies", Icon: Building2 },
  { to: "/contacts", label: "Contacts", Icon: ContactRound },
  { to: "/deals", label: "Deals", Icon: BriefcaseBusiness },
  { to: "/quotes", label: "Quotes", Icon: FileText },
  { to: "/pipeline", label: "Pipeline", Icon: PanelsTopLeft },
  { to: "/tasks", label: "Tasks", Icon: ListChecks },
  { to: "/team", label: "Team", Icon: UsersRound, leadOnly: true },
];

export function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const navItems = [
    ...navigation.filter((item) => !item.leadOnly || user?.role === "lead"),
    ...(user?.role === "lead"
      ? [{ to: "/lead-overview", label: "Lead overview", Icon: ShieldCheck }]
      : []),
  ];
  const currentPage =
    navItems.find((item) => location.pathname.startsWith(item.to))?.label ?? "Dashboard";
  const [quickSearch, setQuickSearch] = useState("");
  const [sidebarExpanded, setSidebarExpanded] = useState(false);
  const sidebarToggleLabel = sidebarExpanded ? "Collapse sidebar" : "Expand sidebar";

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
    <div className="flex min-h-screen bg-[#f5f7f6] text-slate-900">
      <aside
        id="crm-sidebar"
        className={`sidebar-shell h-dvh w-14 shrink-0 self-start bg-[#12201d] text-white lg:sticky lg:top-0 ${sidebarExpanded ? "lg:w-[252px]" : "lg:w-16"}`}
      >
        <div
          className={`flex h-full flex-col overflow-y-auto bg-[#12201d] ${sidebarExpanded ? "absolute inset-y-0 left-0 w-[252px] shadow-lg lg:static lg:w-full lg:shadow-none" : ""}`}
        >
          <button
            type="button"
            onClick={() => setSidebarExpanded((expanded) => !expanded)}
            aria-label={sidebarToggleLabel}
            aria-expanded={sidebarExpanded}
            aria-controls="crm-sidebar"
            title={sidebarToggleLabel}
            className={`mx-2 mt-4 flex min-h-11 shrink-0 cursor-pointer items-center gap-3 rounded-xl text-left hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-[#b8ed79] lg:mt-6 ${sidebarExpanded ? "px-3 py-1" : "justify-center"}`}
          >
            {sidebarExpanded ? (
              <>
                <span className="brand-mark flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#b8ed79] text-[#12201d]">
                  <Activity size={21} strokeWidth={2.6} aria-hidden="true" />
                </span>
                <span>
                  <span className="block text-[15px] font-semibold tracking-[-0.03em]">Custom CRM</span>
                  <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.2em] text-emerald-100/50">
                    Sales workspace
                  </span>
                </span>
                <PanelLeftClose size={17} className="ml-auto shrink-0 text-slate-300" aria-hidden="true" />
              </>
            ) : (
              <PanelLeftOpen size={21} className="text-[#b8ed79]" aria-hidden="true" />
            )}
          </button>

          <div className={`pb-2 pt-5 ${sidebarExpanded ? "px-4" : "px-2"}`}>
            {sidebarExpanded && (
              <p className="px-3 pb-2 text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400/70">
                Workspace
              </p>
            )}
            <nav aria-label="Main navigation" className="flex flex-col gap-1">
              {navItems.map(({ to, label, Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to !== "/quotes"}
                  aria-label={sidebarExpanded ? undefined : label}
                  title={sidebarExpanded ? undefined : label}
                  className={({ isActive }) =>
                    `nav-link group flex h-11 shrink-0 items-center gap-3 rounded-xl text-[13px] font-medium transition ${
                      sidebarExpanded ? "px-3" : "justify-center"
                    } ${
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
                        aria-hidden="true"
                        className={
                          isActive ? "text-[#b8ed79]" : "text-slate-400 group-hover:text-white"
                        }
                      />
                      {sidebarExpanded && <span>{label}</span>}
                      {sidebarExpanded && label === "Tasks" && (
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

          {sidebarExpanded && (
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
          )}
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
            {user && <ProfileMenu user={user} onLogout={logout} />}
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

function ProfileMenu({ user, onLogout }: { user: CurrentUser; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const role = user.role === "lead" ? "Team Lead" : "Sales Rep";
  const initials = user.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("");

  useEffect(() => {
    if (!open) return;

    function closeOnOutsidePress(event: PointerEvent) {
      if (event.target instanceof Node && !containerRef.current?.contains(event.target)) {
        setOpen(false);
      }
    }

    document.addEventListener("pointerdown", closeOnOutsidePress);
    return () => document.removeEventListener("pointerdown", closeOnOutsidePress);
  }, [open]);

  return (
    <div
      ref={containerRef}
      className="relative shrink-0 border-l border-slate-200 pl-2 sm:pl-3"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
          setOpen(false);
        }
      }}
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={`Profile for ${user.name}`}
        aria-expanded={open}
        aria-controls="account-profile"
        onClick={() => setOpen((current) => !current)}
        className="flex cursor-pointer items-center gap-2.5 rounded-xl p-1 text-left transition hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-emerald-700"
      >
        <span aria-hidden="true" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#e6f4d9] text-xs font-bold uppercase text-[#24533a]">
          {initials}
        </span>
        <span className="hidden min-w-0 sm:block">
          <span className="block max-w-36 truncate text-xs font-semibold text-slate-700">{user.name}</span>
          <span className="mt-0.5 block text-[10px] text-slate-500">{role}</span>
        </span>
        <ChevronDown size={14} aria-hidden="true" className={`shrink-0 text-slate-500 ${open ? "rotate-180" : ""}`} />
      </button>

      <div
        id="account-profile"
        hidden={!open}
        role="group"
        aria-labelledby="account-profile-title"
        className="absolute right-0 top-full z-50 mt-2 w-60 rounded-2xl border border-slate-200 bg-white shadow-lg"
      >
        <div className="border-b border-slate-100 px-4 py-3">
          <p id="account-profile-title" className="text-xs font-medium text-slate-500">Profile</p>
          <p className="mt-2 wrap-break-word text-sm font-semibold text-slate-800">{user.name}</p>
          <p className="mt-1 wrap-break-word text-xs text-slate-600">{user.email}</p>
          <p className="mt-1 text-xs text-slate-500">{role}</p>
        </div>
        <div className="p-1.5">
          <button
            type="button"
            onClick={onLogout}
            className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-2 text-left text-sm font-medium text-slate-700 transition hover:bg-rose-50 hover:text-rose-700 focus-visible:outline-2 focus-visible:outline-emerald-700"
          >
            <LogOut size={15} aria-hidden="true" />
            Logout
          </button>
        </div>
      </div>
    </div>
  );
}
