import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, LoaderCircle, Save, Search } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router";

import { fetchCompanies, fetchCompany } from "../api/companies";
import { fetchContact, saveContact, type Contact, type ContactDraft } from "../api/contacts";

export function ContactFormPage() {
  const { contactId } = useParams();
  const isEditing = Boolean(contactId);
  const contactQuery = useQuery({ queryKey: ["contact", contactId], queryFn: () => fetchContact(contactId!), enabled: isEditing });
  if (isEditing && contactQuery.isPending) return <p className="p-10 text-center text-sm text-slate-500">Loading contact…</p>;
  if (isEditing && contactQuery.isError) return <p role="alert" className="p-10 text-center text-sm text-rose-700">{contactQuery.error.message}</p>;
  return <ContactEditor key={contactId ?? "new"} contact={contactQuery.data} />;
}

function ContactEditor({ contact }: { contact?: Contact }) {
  const location = useLocation();
  const initialCompanyId = new URLSearchParams(location.search).get("company_id") ?? "";
  const [firstName, setFirstName] = useState(contact?.first_name ?? "");
  const [lastName, setLastName] = useState(contact?.last_name ?? "");
  const [email, setEmail] = useState(contact?.email ?? "");
  const [phone, setPhone] = useState(contact?.phone ?? "");
  const [position, setPosition] = useState(contact?.position ?? "");
  const [role, setRole] = useState<ContactDraft["role"]>(contact?.role ?? null);
  const [companyId, setCompanyId] = useState(contact?.company_id ?? initialCompanyId);
  const [companyLabel, setCompanyLabel] = useState(contact?.company?.name ?? "");
  const [companySearch, setCompanySearch] = useState("");
  const [showCompanyOptions, setShowCompanyOptions] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const initialCompanyQuery = useQuery({ queryKey: ["company", initialCompanyId], queryFn: () => fetchCompany(initialCompanyId), enabled: Boolean(initialCompanyId) && !contact });
  const companyOptions = useQuery({ queryKey: ["company-picker", companySearch], queryFn: ({ signal }) => fetchCompanies({ q: companySearch.trim() || undefined, limit: 8 }, signal), enabled: showCompanyOptions });
  const mutation = useMutation({
    mutationFn: (draft: ContactDraft) => saveContact(draft, contact?.id),
    onSuccess: async (saved) => { await queryClient.invalidateQueries({ queryKey: ["contacts"] }); navigate(`/contacts/${saved.id}`, { replace: true, state: { warnings: saved.warnings } }); },
    onError: (saveError: Error) => setError(saveError.message),
  });

  const selectedLabel = companyLabel || initialCompanyQuery.data?.name || "";
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    if (!firstName.trim() || !lastName.trim()) return setError("Enter the contact’s first and last name.");
    if (email.trim() && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email.trim())) return setError("Enter a valid email address.");
    mutation.mutate({ first_name: firstName.trim(), last_name: lastName.trim(), email: email.trim() || null, phone: phone.trim() || null, position: position.trim() || null, role, company_id: companyId || null });
  }

  return <div className="mx-auto max-w-3xl space-y-6">
    <Link to={contact ? `/contacts/${contact.id}` : "/contacts"} className="inline-flex items-center gap-2 text-xs font-semibold text-slate-500 hover:text-emerald-800"><ArrowLeft size={15} />Back to contacts</Link>
    <header><p className="mb-2 text-[10px] font-bold uppercase tracking-[0.2em] text-emerald-700">Contact</p><h1 className="text-[30px] font-semibold tracking-[-0.045em] text-[#14211f]">{contact ? "Edit contact" : "Add contact"}</h1><p className="mt-2 text-sm text-slate-500">Connect a person to a company and keep their details together.</p></header>
    <form noValidate onSubmit={submit} className="space-y-6 rounded-2xl border border-slate-200/80 bg-white p-5 sm:p-8">
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="space-y-2 text-xs font-semibold text-slate-700">First name<input autoFocus required maxLength={120} value={firstName} onChange={(event) => setFirstName(event.target.value)} className={inputClass} /></label>
        <label className="space-y-2 text-xs font-semibold text-slate-700">Last name<input required maxLength={120} value={lastName} onChange={(event) => setLastName(event.target.value)} className={inputClass} /></label>
        <label className="space-y-2 text-xs font-semibold text-slate-700">Position<input maxLength={160} value={position} onChange={(event) => setPosition(event.target.value)} placeholder="VP Sales" className={inputClass} /></label>
        <label className="space-y-2 text-xs font-semibold text-slate-700">Buying role<select value={role ?? ""} onChange={(event) => setRole((event.target.value || null) as ContactDraft["role"])} className={inputClass}><option value="">Select role</option><option>Decision maker</option><option>Influencer</option><option>User</option><option>Other</option></select></label>
        <label className="space-y-2 text-xs font-semibold text-slate-700">Email<input type="email" maxLength={320} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="name@company.com" className={inputClass} /></label>
        <label className="space-y-2 text-xs font-semibold text-slate-700">Phone<input type="tel" maxLength={64} value={phone} onChange={(event) => setPhone(event.target.value)} className={inputClass} /></label>
        <div className="relative space-y-2 text-xs font-semibold text-slate-700 sm:col-span-2"><label htmlFor="contact-company">Company</label><div className="relative"><Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" /><input id="contact-company" value={showCompanyOptions ? companySearch : selectedLabel} onFocus={() => { setShowCompanyOptions(true); setCompanySearch(""); }} onChange={(event) => { setCompanySearch(event.target.value); setCompanyId(""); setCompanyLabel(""); }} placeholder="Search companies…" autoComplete="off" className={`${inputClass} pl-9`} /></div>
          {showCompanyOptions && <div className="absolute z-20 mt-1 max-h-56 w-full overflow-y-auto rounded-xl border border-slate-200 bg-white py-1 shadow-lg"><button type="button" onClick={() => { setCompanyId(""); setCompanyLabel(""); setCompanySearch(""); setShowCompanyOptions(false); }} className="block w-full px-3 py-2 text-left text-sm font-normal text-slate-500 hover:bg-emerald-50">No company</button>{companyOptions.isPending ? <p className="px-3 py-2 text-xs font-normal text-slate-500">Searching…</p> : companyOptions.data?.items.length ? companyOptions.data.items.map((company) => <button key={company.id} type="button" onClick={() => { setCompanyId(company.id); setCompanyLabel(company.name); setCompanySearch(""); setShowCompanyOptions(false); }} className="block w-full px-3 py-2 text-left text-sm font-normal text-slate-700 hover:bg-emerald-50">{company.name}</button>) : <p className="px-3 py-2 text-xs font-normal text-slate-500">No matching companies</p>}</div>}
          <p className="text-xs font-normal text-slate-500">Selected: {companyId ? selectedLabel : "No company"}</p>
        </div>
      </div>
      {error && <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>}
      <div className="flex justify-end gap-3 border-t border-slate-100 pt-5"><Link to={contact ? `/contacts/${contact.id}` : "/contacts"} className="inline-flex h-11 items-center rounded-xl border border-slate-200 px-5 text-sm font-semibold text-slate-600">Cancel</Link><button disabled={mutation.isPending} className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#18342d] px-5 text-sm font-semibold text-white disabled:opacity-60">{mutation.isPending ? <LoaderCircle size={16} className="animate-spin" /> : <Save size={16} />}Save contact</button></div>
    </form>
  </div>;
}

const inputClass = "block h-11 w-full rounded-xl border border-slate-200 bg-white px-3.5 text-sm font-normal text-slate-800 outline-none focus:border-emerald-600 focus:ring-4 focus:ring-emerald-600/10";
