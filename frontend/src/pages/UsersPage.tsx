import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate } from "react-router";

import { useAuth } from "../auth/AuthProvider";
import { createUser, fetchUsers, type UserDraft } from "../api/users";

const inputClass = "mt-2 h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10";

export function UsersPage() {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<UserDraft>({
    name: "",
    email: "",
    password: "",
    role: "rep",
    team: "sales",
  });
  const [success, setSuccess] = useState<string | null>(null);

  const usersQuery = useQuery({
    queryKey: ["users"],
    queryFn: ({ signal }) => fetchUsers(signal),
    enabled: user?.role === "lead",
  });

  const createMutation = useMutation({
    mutationFn: createUser,
    onSuccess: async (createdUser) => {
      setSuccess(`${createdUser.name} was added to the team.`);
      setForm({ name: "", email: "", password: "", role: "rep", team: "sales" });
      await queryClient.invalidateQueries({ queryKey: ["users"] });
    },
  });

  if (user?.role !== "lead") return <Navigate to="/dashboard" replace />;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSuccess(null);
    createMutation.mutate({ ...form, name: form.name.trim(), email: form.email.trim().toLowerCase() });
  }

  return (
    <div className="mx-auto max-w-5xl space-y-7">
      <header>
        <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">Workspace access</p>
        <h1 className="text-[30px] font-semibold tracking-[-0.045em] text-[#14211f]">Team accounts</h1>
        <p className="mt-2 text-sm text-slate-500">Create accounts and choose each teammate’s role and team.</p>
      </header>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-7">
        <h2 className="text-base font-semibold text-slate-800">Add a user</h2>
        <form onSubmit={handleSubmit} className="mt-5 grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-700">Name
            <input required maxLength={120} autoComplete="name" className={inputClass} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          <label className="text-xs font-semibold text-slate-700">Email
            <input required type="email" maxLength={320} autoComplete="email" className={inputClass} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
          </label>
          <label className="text-xs font-semibold text-slate-700">Temporary password
            <input required type="password" minLength={8} maxLength={128} autoComplete="new-password" className={inputClass} value={form.password} onChange={(event) => setForm({ ...form, password: event.target.value })} />
            <span className="mt-1 block font-normal text-slate-500">At least 8 characters. Share it securely with the user.</span>
          </label>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-700">Role
              <select className={inputClass} value={form.role} onChange={(event) => setForm({ ...form, role: event.target.value as UserDraft["role"] })}>
                <option value="rep">Sales rep</option>
                <option value="lead">Lead</option>
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-700">Team
              <select className={inputClass} value={form.team} onChange={(event) => setForm({ ...form, team: event.target.value as UserDraft["team"] })}>
                <option value="sales">Sales</option>
                <option value="presentation">Presentation</option>
              </select>
            </label>
          </div>
          {createMutation.isError && <p role="alert" className="text-sm text-rose-700 sm:col-span-2">{createMutation.error.message}</p>}
          {success && <p role="status" className="text-sm text-emerald-800 sm:col-span-2">{success}</p>}
          <div className="sm:col-span-2">
            <button type="submit" disabled={createMutation.isPending} className="h-11 rounded-xl bg-[#18342d] px-5 text-sm font-semibold text-white transition hover:bg-[#24483e] disabled:cursor-not-allowed disabled:opacity-60">
              {createMutation.isPending ? "Creating account…" : "Create account"}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-7">
        <h2 className="text-base font-semibold text-slate-800">Active users</h2>
        {usersQuery.isPending ? <p className="mt-4 text-sm text-slate-500">Loading team…</p> : usersQuery.isError ? <p role="alert" className="mt-4 text-sm text-rose-700">{usersQuery.error.message}</p> : usersQuery.data.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead><tr className="border-b border-slate-100 text-xs text-slate-500"><th className="py-3 pr-4 font-medium">Name</th><th className="py-3 pr-4 font-medium">Email</th><th className="py-3 pr-4 font-medium">Role</th><th className="py-3 font-medium">Team</th></tr></thead>
              <tbody>{usersQuery.data.map((item) => <tr key={item.id} className="border-b border-slate-50 last:border-0"><td className="py-3 pr-4 font-medium text-slate-800">{item.name}</td><td className="py-3 pr-4 text-slate-600">{item.email}</td><td className="py-3 pr-4 capitalize text-slate-600">{item.role}</td><td className="py-3 capitalize text-slate-600">{item.team}</td></tr>)}</tbody>
            </table>
          </div>
        ) : <p className="mt-4 text-sm text-slate-500">No active users found.</p>}
      </section>
    </div>
  );
}
