import { useState, type FormEvent } from "react";
import { Activity, ArrowRight, LoaderCircle } from "lucide-react";
import { useLocation, useNavigate } from "react-router";

import { useAuth } from "../auth/AuthProvider";

export function LoginPage() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const destination = (location.state as { from?: string } | null)?.from || "/dashboard";

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setIsSubmitting(true);
    try {
      await login(email.trim(), password);
      navigate(destination, { replace: true });
    } catch (loginError) {
      setError(loginError instanceof Error ? loginError.message : "Could not sign in. Try again.");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#f5f7f6] px-5 py-10">
      <div className="pointer-events-none absolute -left-32 -top-32 h-96 w-96 rounded-full bg-emerald-100/70 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-44 -right-24 h-[28rem] w-[28rem] rounded-full bg-lime-100/60 blur-3xl" />

      <section className="relative grid w-full max-w-[960px] overflow-hidden rounded-[30px] border border-white/80 bg-white shadow-[0_24px_80px_-32px_rgba(15,35,29,0.24)] lg:grid-cols-[1.05fr_0.95fr]">
        <div className="hidden min-h-[590px] flex-col justify-between bg-[#18342d] p-10 text-white lg:flex xl:p-12">
          <div className="flex items-center gap-3">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#b8ed79] text-[#12201d]">
              <Activity size={22} strokeWidth={2.5} />
            </span>
            <span>
              <span className="block text-sm font-semibold tracking-tight">Custom CRM</span>
              <span className="mt-0.5 block text-[10px] font-semibold uppercase tracking-[0.18em] text-emerald-100/55">
                Sales workspace
              </span>
            </span>
          </div>
          <div className="max-w-sm">
            <span className="mb-5 inline-flex rounded-full border border-white/10 bg-white/[0.07] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-emerald-100/80">
              Welcome back
            </span>
            <h1 className="text-[34px] font-semibold leading-[1.1] tracking-[-0.045em]">
              Good conversations start with a clear view.
            </h1>
            <p className="mt-4 text-sm leading-6 text-emerald-50/65">
              Sign in to pick up where your team left off and keep every next step in sight.
            </p>
          </div>
          <p className="text-[10px] font-medium uppercase tracking-[0.16em] text-white/35">
            Custom CRM · Private workspace
          </p>
        </div>

        <div className="flex min-h-[590px] flex-col justify-center px-6 py-10 sm:px-12 lg:px-10 xl:px-14">
          <div className="mb-10 flex items-center gap-3 lg:hidden">
            <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#b8ed79] text-[#12201d]">
              <Activity size={20} strokeWidth={2.5} />
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight text-slate-800">Custom CRM</p>
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                Sales workspace
              </p>
            </div>
          </div>

          <div>
            <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">Your workspace</p>
            <h2 className="mt-2 text-[30px] font-semibold tracking-[-0.045em] text-[#14211f]">Sign in</h2>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              Use your work email and password to continue.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="mt-8 space-y-5">
            <div>
              <label htmlFor="email" className="mb-2 block text-xs font-semibold text-slate-700">
                Email address
              </label>
              <input
                id="email"
                name="email"
                type="email"
                autoComplete="username"
                required
                autoFocus
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                className="h-12 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-300 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10"
              />
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <label htmlFor="password" className="text-xs font-semibold text-slate-700">
                  Password
                </label>
              </div>
              <input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="Enter your password"
                className="h-12 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-300 focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10"
              />
            </div>

            {error && (
              <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-3 text-sm text-rose-700">
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white transition hover:bg-[#24483e] disabled:cursor-wait disabled:opacity-70"
            >
              {isSubmitting ? (
                <>
                  <LoaderCircle size={16} className="animate-spin" /> Signing in…
                </>
              ) : (
                <>Sign in <ArrowRight size={16} /></>
              )}
            </button>
          </form>

          <p className="mt-8 text-center text-[11px] leading-5 text-slate-400">
            Need an account? Ask your team lead to create one.
          </p>
        </div>
      </section>
    </main>
  );
}