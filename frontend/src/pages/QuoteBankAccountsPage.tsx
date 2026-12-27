import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import {
  listBankAccounts,
  saveBankAccount,
  setBankAccountActive,
  setDefaultBankAccount,
  type BankAccount,
  type BankAccountInput,
} from "../api/quoteBankAccounts";
import { useAuth } from "../auth/AuthProvider";

const queryKey = ["quote-bank-accounts"];
const panel = "rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const field =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 focus-visible:outline-emerald-700";
const button =
  "inline-flex min-h-9 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";

export function QuoteBankAccountsPage() {
  const { user } = useAuth();
  return (
    <div className="space-y-4">
      <Link
        to="/quotes"
        className="inline-flex items-center gap-2 text-sm font-semibold text-emerald-800"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Back to Quotes
      </Link>
      <h1 className="text-[28px] font-semibold tracking-tight text-[#14211f] sm:text-[32px]">
        Company bank accounts
      </h1>
      {user?.role === "lead" ? (
        <BankAccountsManager />
      ) : (
        <p className={panel + " text-sm text-slate-600"}>
          Only team leads can manage bank accounts. You can choose an active account when creating a
          quote.
        </p>
      )}
    </div>
  );
}

function BankAccountsManager() {
  const [editing, setEditing] = useState<BankAccount | "new" | null>(null);
  const [notice, setNotice] = useState("");
  const queryClient = useQueryClient();
  const accounts = useQuery({ queryKey, queryFn: ({ signal }) => listBankAccounts(signal) });
  const refresh = () => queryClient.invalidateQueries({ queryKey });
  const action = useMutation({
    mutationFn: ({ account, useDefault }: { account: BankAccount; useDefault: boolean }) =>
      useDefault
        ? setDefaultBankAccount(account.id)
        : setBankAccountActive(account.id, !account.active),
    onSuccess: async (account, { useDefault }) => {
      if (editing && editing !== "new" && editing.id === account.id) setEditing(null);
      setNotice(
        useDefault
          ? `Default ${account.currency} account updated.`
          : account.active
            ? "Bank account activated."
            : "Bank account deactivated.",
      );
      await refresh();
    },
  });
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-xl text-sm text-slate-600">
          Manage the accounts your company uses to receive quote payments. Each currency can have
          one default.
        </p>
        <button type="button" className={primary} onClick={() => setEditing("new")}>
          <Plus size={16} aria-hidden="true" /> Add bank account
        </button>
      </div>
      {editing && (
        <AccountEditor
          key={editing === "new" ? "new" : editing.id}
          initial={editing === "new" ? undefined : editing}
          onClose={() => setEditing(null)}
          onSaved={async () => {
            setEditing(null);
            setNotice("Bank account saved.");
            await refresh();
          }}
        />
      )}
      {notice && (
        <p role="status" className="text-sm text-emerald-800">
          {notice}
        </p>
      )}
      {(accounts.error || action.error) && (
        <p role="alert" className="text-sm text-rose-700">
          {(accounts.error ?? action.error)?.message}
        </p>
      )}
      {accounts.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading bank accounts…
        </p>
      )}
      {accounts.data?.length === 0 && (
        <p className={panel + " text-sm text-slate-600"}>No bank accounts yet.</p>
      )}
      {accounts.data?.map((account) => (
        <article
          key={account.id}
          className={panel + " flex flex-wrap items-center justify-between gap-3"}
        >
          <div className="min-w-0">
            <h2 className="wrap-break-word font-semibold text-slate-800">
              {account.bank} · •••• {account.account_last_four}
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              {account.holder} · {account.currency} · {account.active ? "Active" : "Inactive"}
              {account.is_default ? " · Default" : ""}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={button}
              aria-label={`Edit ${account.bank} ending in ${account.account_last_four}`}
              onClick={() => setEditing(account)}
            >
              Edit
            </button>
            {account.active && !account.is_default && (
              <button
                type="button"
                className={button}
                disabled={action.isPending}
                onClick={() => {
                  setNotice("");
                  action.mutate({ account, useDefault: true });
                }}
              >
                Set default
              </button>
            )}
            <button
              type="button"
              className={button}
              disabled={action.isPending}
              onClick={() => {
                setNotice("");
                action.mutate({ account, useDefault: false });
              }}
            >
              {account.active ? "Deactivate" : "Activate"}
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}

const fields = [
  ["holder", "Account holder name", 160, true],
  ["bank", "Bank name", 160, true],
  ["ifsc", "IFSC code (optional)", 11, false],
  ["swift", "SWIFT code (optional)", 11, false],
  ["branch", "Branch details (optional)", 200, false],
  ["currency", "Currency code", 3, true],
] as const;

function AccountEditor({
  initial,
  onClose,
  onSaved,
}: {
  initial?: BankAccount;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const [values, setValues] = useState<BankAccountInput>(() =>
    initial
      ? {
          holder: initial.holder,
          bank: initial.bank,
          account_number: null,
          ifsc: initial.ifsc,
          swift: initial.swift,
          branch: initial.branch,
          currency: initial.currency,
        }
      : {
          holder: "",
          bank: "",
          account_number: null,
          ifsc: "",
          swift: "",
          branch: "",
          currency: "USD",
        },
  );
  const save = useMutation({
    mutationFn: () => saveBankAccount(values, initial?.id),
    onSuccess: onSaved,
  });
  return (
    <form
      className={panel + " space-y-4"}
      onSubmit={(event) => {
        event.preventDefault();
        if (!save.isPending) save.mutate();
      }}
    >
      <h2 className="font-semibold">{initial ? "Edit bank account" : "Add bank account"}</h2>
      <fieldset disabled={save.isPending} className="grid gap-3 sm:grid-cols-2">
        {fields.map(([key, label, length, required]) => (
          <label key={key} className="block space-y-1 text-sm font-medium">
            {label}
            <input
              className={field}
              maxLength={length}
              required={required}
              value={values[key]}
              pattern={key === "currency" ? "[A-Z]{3}" : undefined}
              onChange={(event) =>
                setValues((current) => ({
                  ...current,
                  [key]:
                    key === "currency" || key === "ifsc" || key === "swift"
                      ? event.target.value.toUpperCase()
                      : event.target.value,
                }))
              }
            />
          </label>
        ))}
        <label className="block space-y-1 text-sm font-medium sm:col-span-2">
          {initial ? "Replace account number (optional)" : "Account number"}
          <input
            className={field}
            type="password"
            autoComplete="new-password"
            required={!initial}
            maxLength={70}
            placeholder={
              initial ? `Current number ends in ${initial.account_last_four}` : undefined
            }
            value={values.account_number ?? ""}
            onChange={(event) =>
              setValues((current) => ({ ...current, account_number: event.target.value || null }))
            }
          />
        </label>
      </fieldset>
      {save.error && (
        <p role="alert" className="text-sm text-rose-700">
          {save.error.message}
        </p>
      )}
      <div className="flex gap-2">
        <button className={primary} disabled={save.isPending}>
          {save.isPending ? "Saving…" : "Save account"}
        </button>
        <button type="button" className={button} disabled={save.isPending} onClick={onClose}>
          Cancel
        </button>
      </div>
    </form>
  );
}
