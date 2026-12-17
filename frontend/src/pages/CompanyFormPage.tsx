import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, LoaderCircle, Save } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router";

import { apiFetch } from "../api/client";
import { fetchCompany, saveCompany, type Company, type CompanyDraft } from "../api/companies";
import { useAuth } from "../auth/AuthProvider";

interface CompanyUser {
  id: string;
  name: string;
}

interface CompanyFormState {
  name: string;
  owner_id: string;
  industry: string;
  city: string;
  employee_count: string;
  annual_revenue: string;
  timezone: string;
  website: string;
  linkedin_url: string;
  expected_team_size: string;
  customer_since: string;
}

const emptyForm: CompanyFormState = {
  name: "", owner_id: "", industry: "", city: "", employee_count: "", annual_revenue: "",
  timezone: "", website: "", linkedin_url: "", expected_team_size: "", customer_since: "",
};

const industries = ["Technology", "Financial Services", "Healthcare", "Manufacturing", "Education", "Retail", "Professional Services", "Telecommunications", "Media", "Government"];
const commonTimezones = ["Asia/Kolkata", "America/New_York", "America/Los_Angeles", "America/Chicago", "America/Toronto", "Europe/London", "Europe/Paris", "Europe/Berlin", "Asia/Dubai", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney", "Pacific/Auckland", "UTC"];
const supportedTimezones = (Intl as typeof Intl & { supportedValuesOf?: (key: "timeZone") => string[] }).supportedValuesOf?.("timeZone") ?? commonTimezones;

function fromCompany(company: Company): CompanyFormState {
  return {
    name: company.name,
    owner_id: company.owner_id,
    industry: company.industry ?? "",
    city: company.city ?? "",
    employee_count: company.employee_count == null ? "" : String(company.employee_count),
    annual_revenue: company.annual_revenue == null ? "" : String(company.annual_revenue),
    timezone: company.timezone ?? "",
    website: company.website ?? "",
    linkedin_url: company.linkedin_url ?? "",
    expected_team_size: company.expected_team_size == null ? "" : String(company.expected_team_size),
    customer_since: company.customer_since ?? "",
  };
}

function optionalNumber(value: string): number | null {
  return value.trim() === "" ? null : Number(value);
}

function validateCompanyForm(form: CompanyFormState): string | null {
  if (!form.name.trim()) return "Enter a company name to continue.";

  for (const [label, value] of [["Employee count", form.employee_count], ["Expected team size", form.expected_team_size]]) {
    if (value.trim() && (!/^\d+$/.test(value.trim()) || !Number.isSafeInteger(Number(value)))) {
      return `${label} must be a whole number of zero or more.`;
    }
  }

  if (form.annual_revenue.trim()) {
    const revenue = Number(form.annual_revenue);
    if (!Number.isFinite(revenue) || revenue < 0 || !/^\d+(?:\.\d{1,2})?$/.test(form.annual_revenue.trim())) {
      return "Annual revenue must be zero or more, with up to two decimal places.";
    }
  }

  for (const [label, value] of [["Website", form.website], ["LinkedIn page", form.linkedin_url]]) {
    if (!value.trim()) continue;
    try {
      const url = new URL(value);
      if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error();
    } catch {
      return `${label} must be a valid web address starting with https:// or http://.`;
    }
  }

  return null;
}

export function CompanyFormPage() {
  const { companyId } = useParams();
  const isEditing = Boolean(companyId);
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [form, setForm] = useState<CompanyFormState>(emptyForm);
  const [error, setError] = useState<string | null>(null);

  const companyQuery = useQuery({
    queryKey: ["company", companyId],
    queryFn: () => fetchCompany(companyId!),
    enabled: isEditing,
  });
  const usersQuery = useQuery({
    queryKey: ["users", "company-owner-options"],
    queryFn: async ({ signal }) => {
      const response = await apiFetch("/api/users", { signal });
      if (!response.ok) throw new Error("Could not load active users");
      return (await response.json()) as CompanyUser[];
    },
    enabled: user?.role === "lead",
  });

  useEffect(() => {
    if (companyQuery.data) setForm(fromCompany(companyQuery.data));
  }, [companyQuery.data]);

  const saveMutation = useMutation({
    mutationFn: (draft: CompanyDraft) => saveCompany(draft, companyId),
    onSuccess: async (company) => {
      await queryClient.invalidateQueries({ queryKey: ["companies"] });
      await queryClient.invalidateQueries({ queryKey: ["company", company.id] });
      navigate(`/companies/${company.id}`, { replace: true });
    },
    onError: (saveError: Error) => setError(saveError.message),
  });

  function update<K extends keyof CompanyFormState>(key: K, value: CompanyFormState[K]) {
    setError(null);
    setForm((current) => ({ ...current, [key]: value }));
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const validationError = validateCompanyForm(form);
    if (validationError) {
      setError(validationError);
      return;
    }
    const draft: CompanyDraft = {
      name: form.name.trim(),
      ...(user?.role === "lead" && form.owner_id ? { owner_id: form.owner_id } : {}),
      industry: form.industry.trim() || null,
      city: form.city.trim() || null,
      employee_count: optionalNumber(form.employee_count),
      annual_revenue: optionalNumber(form.annual_revenue),
      timezone: form.timezone || null,
      website: form.website.trim() || null,
      linkedin_url: form.linkedin_url.trim() || null,
      expected_team_size: optionalNumber(form.expected_team_size),
      customer_since: form.customer_since || null,
    };
    saveMutation.mutate(draft);
  }

  if (isEditing && companyQuery.isPending) return <p className="p-10 text-center text-sm text-slate-500">Loading company…</p>;
  if (isEditing && companyQuery.isError) return <p role="alert" className="p-10 text-center text-sm text-rose-700">{companyQuery.error.message}</p>;
  if (isEditing && companyQuery.data && user && user.role !== "lead" && companyQuery.data.owner_id !== user.id) {
    return <p role="alert" className="p-10 text-center text-sm text-rose-700">You do not have permission to edit this company.</p>;
  }

  const cancelHref = companyId ? `/companies/${companyId}` : "/companies";
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to={cancelHref} className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-emerald-800"><ArrowLeft size={15} /> Back</Link>
      <header>
        <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">Company account</p>
        <h1 className="text-[30px] font-semibold tracking-[-0.045em] text-[#14211f]">{isEditing ? "Edit company" : "Add company"}</h1>
        <p className="mt-2 text-sm text-slate-500">Revenue is recorded in US dollars (USD).</p>
      </header>

      <form noValidate onSubmit={handleSubmit} className="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-8">
        <section className="grid gap-5 sm:grid-cols-2">
          <Field label="Company name" required><input required maxLength={200} value={form.name} onChange={(event) => update("name", event.target.value)} placeholder="Acme Corporation" className={inputClass} /></Field>
          {user?.role === "lead" && <Field label="Owner"><select value={form.owner_id || user.id} onChange={(event) => update("owner_id", event.target.value)} className={inputClass}><option value={user.id}>Me ({user.name})</option>{(usersQuery.data ?? []).filter((owner) => owner.id !== user.id).map((owner) => <option key={owner.id} value={owner.id}>{owner.name}</option>)}</select>{usersQuery.isError && <span className="text-xs text-rose-700">Could not load user list.</span>}</Field>}
          <Field label="Industry"><input list="company-industries" maxLength={120} value={form.industry} onChange={(event) => update("industry", event.target.value)} placeholder="Choose or enter an industry" className={inputClass} /><datalist id="company-industries">{industries.map((industry) => <option key={industry} value={industry} />)}</datalist></Field>
          <Field label="City"><input maxLength={120} value={form.city} onChange={(event) => update("city", event.target.value)} placeholder="City" className={inputClass} /></Field>
          <Field label="Employee count"><input type="number" min="0" step="1" value={form.employee_count} onChange={(event) => update("employee_count", event.target.value)} placeholder="Current company headcount" className={inputClass} /></Field>
          <Field label="Expected team size"><input type="number" min="0" step="1" value={form.expected_team_size} onChange={(event) => update("expected_team_size", event.target.value)} placeholder="Potential seats for your product" className={inputClass} /></Field>
          <Field label="Annual revenue (USD)"><div className="relative"><span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-slate-400">$</span><input type="number" min="0" step="0.01" value={form.annual_revenue} onChange={(event) => update("annual_revenue", event.target.value)} placeholder="0.00" className={`${inputClass} pl-8`} /></div></Field>
          <Field label="Company timezone"><select value={form.timezone} onChange={(event) => update("timezone", event.target.value)} className={inputClass}><option value="">Select timezone</option>{[...new Set([...supportedTimezones, ...commonTimezones, ...(form.timezone ? [form.timezone] : [])])].sort().map((zone) => <option key={zone} value={zone}>{zone}</option>)}</select></Field>
          <Field label="Website"><input type="url" maxLength={2048} value={form.website} onChange={(event) => update("website", event.target.value)} placeholder="https://example.com" className={inputClass} /></Field>
          <Field label="LinkedIn page"><input type="url" maxLength={2048} value={form.linkedin_url} onChange={(event) => update("linkedin_url", event.target.value)} placeholder="https://www.linkedin.com/company/example" className={inputClass} /></Field>
          <Field label="Customer since"><input type="date" value={form.customer_since} onChange={(event) => update("customer_since", event.target.value)} className={inputClass} /></Field>
        </section>

        {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
        <div className="flex flex-col-reverse justify-end gap-3 border-t border-slate-100 pt-5 sm:flex-row">
          <Link to={cancelHref} className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200 px-5 text-sm font-semibold text-slate-600 hover:bg-slate-50">Cancel</Link>
          <button type="submit" disabled={saveMutation.isPending} className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#18342d] px-5 text-sm font-semibold text-white hover:bg-[#24483e] disabled:cursor-wait disabled:opacity-60">
            {saveMutation.isPending ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}
            {saveMutation.isPending ? "Saving…" : "Save company"}
          </button>
        </div>
      </form>
    </div>
  );
}

const inputClass = "h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm text-slate-800 outline-none transition focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10";

function Field({ label, required, children }: { label: string; required?: boolean; children: ReactNode }) {
  return <label className="block space-y-2"><span className="block text-xs font-semibold text-slate-700">{label}{required && <span className="ml-1 text-rose-600">*</span>}</span>{children}</label>;
}
