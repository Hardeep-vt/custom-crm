import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";

import { useAuth } from "../auth/AuthProvider";
import { request, type Task } from "../pages/TasksPage";

export function TaskSummary({
  companyId,
  contactId,
  dealId,
}: {
  companyId?: string;
  contactId?: string;
  dealId?: string;
}) {
  const tasks = useQuery({
    queryKey: ["tasks"],
    queryFn: () => request<Task[]>("/api/tasks"),
    refetchInterval: 60000,
  });
  const params = new URLSearchParams();
  if (companyId) params.set("company_id", companyId);
  if (contactId) params.set("contact_id", contactId);
  if (dealId) params.set("deal_id", dealId);

  const filtered = tasks.data?.filter(
    (t) =>
      (!companyId || t.company_id === companyId) &&
      (!contactId || t.contact_id === contactId) &&
      (!dealId || t.deal_id === dealId),
  );

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <h2 className="text-sm font-semibold text-slate-800">Tasks & meeting reminders</h2>
        <Link
          className="rounded-xl bg-[#18342d] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#24483e]"
          to={`/tasks?${params}`}
        >
          Add a task or meeting reminder
        </Link>
      </div>
      {tasks.isError && (
        <p role="alert" className="text-xs text-rose-700">
          {tasks.error.message}
        </p>
      )}
      {filtered?.length ? (
        <div className="divide-y divide-slate-100">
          {filtered.map((t) => (
            <div key={t.id} className="py-3">
              <Link to="/tasks" className="text-sm font-medium text-slate-800 hover:underline">
                {t.title}
              </Link>
              <p className="mt-0.5 text-xs text-slate-500">
                {new Date(t.due_at).toLocaleString()} · {t.status}
              </p>
            </div>
          ))}
        </div>
      ) : (
        <p className="py-3 text-xs text-slate-500">No tasks or meeting reminders linked here yet.</p>
      )}
    </section>
  );
}

export function ReminderBanner() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60000);
    return () => window.clearInterval(timer);
  }, []);
  const { user } = useAuth();
  const tasks = useQuery({
    queryKey: ["tasks"],
    queryFn: () => request<Task[]>("/api/tasks"),
    refetchInterval: 60000,
  });
  const count =
    tasks.data?.filter(
      (t) =>
        t.assignee_id === user?.id &&
        t.status === "open" &&
        new Date(t.due_at).getTime() <= now + 86400000,
    ).length || 0;
  return count ? (
    <Link
      to="/tasks"
      className="mb-5 block rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900"
    >
      Reminders: {count} of your tasks or meetings are due within 24 hours or overdue. View tasks →
    </Link>
  ) : null;
}
