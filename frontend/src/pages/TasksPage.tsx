import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";

import { apiFetch } from "../api/client";
import { fetchCompanies } from "../api/companies";
import { fetchContacts } from "../api/contacts";
import { fetchDeals } from "../api/deals";
import { useAuth } from "../auth/AuthProvider";

export interface Task {
  id: string;
  title: string;
  description: string | null;
  due_at: string;
  status: "open" | "done";
  assignee_id: string;
  created_by_id: string;
  completed_at: string | null;
  source: string;
  company_id: string | null;
  contact_id: string | null;
  deal_id?: string | null;
}

export async function request<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await apiFetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(
      typeof error?.detail === "string"
        ? error.detail
        : "Could not save. Check the fields and try again.",
    );
  }
  if (response.status === 204) {
    return undefined as T;
  }
  return response.json() as Promise<T>;
}

export function TasksPage() {
  const { user } = useAuth();
  const client = useQueryClient();
  const [searchParams] = useSearchParams();
  const paramCompanyId = searchParams.get("company_id") || "";
  const paramContactId = searchParams.get("contact_id") || "";
  const paramDealId = searchParams.get("deal_id") || "";

  const tasks = useQuery({
    queryKey: ["tasks"],
    queryFn: () => request<Task[]>("/api/tasks"),
    refetchInterval: 60000,
  });
  const companies = useQuery({
    queryKey: ["task-companies"],
    queryFn: () => fetchCompanies({ limit: 100 }),
  });
  const contacts = useQuery({
    queryKey: ["task-contacts"],
    queryFn: () => fetchContacts({ limit: 100 }),
  });
  const deals = useQuery({
    queryKey: ["task-deals"],
    queryFn: () => fetchDeals({ limit: 100 }),
  });
  const users = useQuery({
    queryKey: ["users"],
    queryFn: () => request<{ id: string; name: string }[]>("/api/users"),
  });

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [due, setDue] = useState("");
  const [assignee, setAssignee] = useState(user?.id || "");
  const [company, setCompany] = useState(paramCompanyId);
  const [contact, setContact] = useState(paramContactId);
  const [deal, setDeal] = useState(paramDealId);
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState<Task | null>(null);

  useEffect(() => {
    if (!editing && paramCompanyId) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setCompany(paramCompanyId);
    }
    if (!editing && paramContactId) {
      setContact(paramContactId);
    }
    if (!editing && paramDealId) {
      setDeal(paramDealId);
    }
  }, [paramCompanyId, paramContactId, paramDealId, editing]);

  const invalidateTasks = async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: ["tasks"] }),
      client.invalidateQueries({ queryKey: ["timeline"] }),
    ]);
  };

  const mutation = useMutation({
    mutationFn: (value: Partial<Task>) =>
      request<Task>(
        editing ? `/api/tasks/${editing.id}` : "/api/tasks",
        editing ? "PUT" : "POST",
        value,
      ),
    onSuccess: async () => {
      setTitle("");
      setDescription("");
      setDue("");
      setEditing(null);
      await invalidateTasks();
    },
  });

  const complete = useMutation({
    mutationFn: (task: Task) =>
      request<Task>(`/api/tasks/${task.id}`, "PUT", {
        ...task,
        status: task.status === "done" ? "open" : "done",
      }),
    onSuccess: invalidateTasks,
  });

  const removeTask = useMutation({
    mutationFn: (taskId: string) => request<void>(`/api/tasks/${taskId}`, "DELETE"),
    onSuccess: invalidateTasks,
  });

  const now = new Date();
  const group = (task: Task) =>
    task.status === "done"
      ? "Done"
      : new Date(task.due_at) < now
        ? "Overdue"
        : new Date(task.due_at).toDateString() === now.toDateString()
          ? "Today"
          : "Upcoming";
  const reminders = (tasks.data || []).filter(
    (t) =>
      t.status === "open" &&
      t.assignee_id === user?.id &&
      new Date(t.due_at).getTime() - now.getTime() <= 86400000,
  );
  const input = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm";

  return (
    <div className="space-y-6">
      <div>
        <p className="mb-1 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">
          Follow-ups & reminders
        </p>
        <h1 className="text-2xl font-semibold text-[#14211f]">Tasks and meeting reminders</h1>
        <p className="mt-1 text-sm text-slate-500">
          Schedule a meeting or follow-up. Reminders appear here and in the top banner within 24
          hours of the due time and while overdue.
        </p>
      </div>

      {!!reminders.length && (
        <div role="status" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          You have {reminders.length} task(s) or meeting(s) due within 24 hours or overdue.
        </div>
      )}

      <form
        className="grid gap-4 rounded-2xl border border-slate-200 bg-white p-5 md:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault();
          mutation.mutate({
            title,
            description,
            due_at: new Date(due).toISOString(),
            status: editing?.status || "open",
            assignee_id: assignee || user?.id || undefined,
            company_id: company || null,
            contact_id: contact || null,
            deal_id: deal || null,
          });
        }}
      >
        <label className="space-y-1 text-xs font-semibold text-slate-700">
          Title
          <input
            className={input}
            required
            maxLength={200}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Meeting with a contact or follow-up call"
          />
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-700">
          Due date and time (your local time)
          <input
            className={input}
            type="datetime-local"
            required
            value={due}
            onChange={(e) => setDue(e.target.value)}
          />
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-700">
          Notes
          <textarea
            className={input}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Agenda, Zoom link, or prep notes…"
          />
        </label>
        {user?.role === "lead" && (
          <label className="space-y-1 text-xs font-semibold text-slate-700">
            Assign to
            <select
              className={input}
              value={assignee || user.id}
              onChange={(e) => setAssignee(e.target.value)}
            >
              {users.data?.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="space-y-1 text-xs font-semibold text-slate-700">
          Company
          <select className={input} value={company} onChange={(e) => setCompany(e.target.value)}>
            <option value="">None</option>
            {companies.data?.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-700">
          Contact
          <select className={input} value={contact} onChange={(e) => setContact(e.target.value)}>
            <option value="">None</option>
            {contacts.data?.items.map((c) => (
              <option key={c.id} value={c.id}>
                {c.first_name} {c.last_name}
              </option>
            ))}
          </select>
        </label>
        <label className="space-y-1 text-xs font-semibold text-slate-700">
          Deal
          <select className={input} value={deal} onChange={(e) => setDeal(e.target.value)}>
            <option value="">None</option>
            {deals.data?.items.map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} ({d.stage.name})
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-3 md:col-span-2">
          <button
            disabled={mutation.isPending}
            className="rounded-xl bg-[#18342d] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#24483e] disabled:opacity-50"
          >
            {editing ? "Save changes" : "Add task / meeting"}
          </button>
          {editing && (
            <button
              type="button"
              className="text-xs font-semibold text-slate-500"
              onClick={() => {
                setEditing(null);
                setTitle("");
                setDescription("");
                setDue("");
              }}
            >
              Cancel editing
            </button>
          )}
        </div>
        {mutation.isError && (
          <p role="alert" className="text-xs text-rose-700 md:col-span-2">
            {mutation.error.message}
          </p>
        )}
      </form>

      <label className="block max-w-xs space-y-1 text-xs font-semibold text-slate-700">
        Show tasks
        <select className={input} value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All available tasks</option>
          {user && <option value={user.id}>My tasks</option>}
          {user?.role === "lead" &&
            users.data?.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
        </select>
      </label>

      {tasks.isPending && <p className="text-sm text-slate-500">Loading tasks…</p>}
      {tasks.isError && (
        <p role="alert" className="text-sm text-rose-700">
          {tasks.error.message}
        </p>
      )}
      {complete.isError && (
        <p role="alert" className="text-sm text-rose-700">
          {complete.error.message}
        </p>
      )}

      {["Overdue", "Today", "Upcoming", "Done"].map((label) => {
        const groupItems = (tasks.data || []).filter(
          (t) => group(t) === label && (filter === "all" || t.assignee_id === filter),
        );
        return (
          <section key={label} className="rounded-2xl border border-slate-200 bg-white p-5">
            <h2 className="mb-3 text-sm font-semibold text-slate-800">
              {label} ({groupItems.length})
            </h2>
            {groupItems.length === 0 ? (
              <p className="text-xs text-slate-400">No tasks in {label.toLowerCase()}.</p>
            ) : (
              groupItems.map((t) => {
                const companyObj = companies.data?.items.find((c) => c.id === t.company_id);
                const contactObj = contacts.data?.items.find((c) => c.id === t.contact_id);
                const dealObj = deals.data?.items.find((d) => d.id === t.deal_id);
                return (
                  <article
                    key={t.id}
                    className="flex flex-col justify-between gap-3 border-t border-slate-100 py-3 sm:flex-row sm:items-start"
                  >
                    <div>
                      <h3 className="text-sm font-semibold text-slate-800">{t.title}</h3>
                      {t.description && (
                        <p className="mt-1 whitespace-pre-wrap text-xs text-slate-500">
                          {t.description}
                        </p>
                      )}
                      <p className="mt-1 text-xs text-slate-500">
                        {new Date(t.due_at).toLocaleString()} ·{" "}
                        {users.data?.find((u) => u.id === t.assignee_id)?.name}
                        {t.created_by_id !== t.assignee_id ? " · Assigned by lead" : ""}
                        {companyObj && (
                          <>
                            {" · "}
                            <Link
                              to={`/companies/${companyObj.id}`}
                              className="text-emerald-800 hover:underline"
                            >
                              {companyObj.name}
                            </Link>
                          </>
                        )}
                        {contactObj && (
                          <>
                            {" · "}
                            <Link
                              to={`/contacts/${contactObj.id}`}
                              className="text-emerald-800 hover:underline"
                            >
                              {contactObj.first_name} {contactObj.last_name}
                            </Link>
                          </>
                        )}
                        {dealObj && (
                          <>
                            {" · "}
                            <Link
                              to={`/deals/${dealObj.id}`}
                              className="text-emerald-800 hover:underline"
                            >
                              {dealObj.name}
                            </Link>
                          </>
                        )}
                      </p>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(t);
                          setTitle(t.title);
                          setDescription(t.description || "");
                          const date = new Date(t.due_at);
                          date.setMinutes(date.getMinutes() - date.getTimezoneOffset());
                          setDue(date.toISOString().slice(0, 16));
                          setAssignee(t.assignee_id);
                          setCompany(t.company_id || "");
                          setContact(t.contact_id || "");
                          setDeal(t.deal_id || "");
                          window.scrollTo({ top: 0, behavior: "smooth" });
                        }}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={complete.isPending}
                        onClick={() => complete.mutate(t)}
                        className="rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-800 hover:bg-emerald-100"
                      >
                        {t.status === "done" ? "Reopen" : "Complete"}
                      </button>
                      <button
                        type="button"
                        aria-label="Delete task"
                        onClick={() => {
                          if (window.confirm(`Delete "${t.title}"?`)) {
                            removeTask.mutate(t.id);
                          }
                        }}
                        className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-700"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </article>
                );
              })
            )}
          </section>
        );
      })}
    </div>
  );
}
