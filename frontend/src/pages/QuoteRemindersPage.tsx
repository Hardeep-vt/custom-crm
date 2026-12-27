import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router";

import {
  fetchQuoteReminderHistory,
  fetchQuoteReminders,
  runQuoteReminders,
  saveQuoteReminders,
  type QuoteReminderSettings,
  type ReminderConfiguration,
  type ReminderHistoryEntry,
} from "../api/quoteReminders";
import { useAuth } from "../auth/AuthProvider";

const panel = "rounded-2xl border border-slate-200/90 bg-white p-4 sm:p-5";
const field =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm focus-visible:outline-emerald-700";
const button =
  "inline-flex min-h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50";
const primary =
  "inline-flex min-h-10 items-center rounded-xl bg-[#18342d] px-4 text-sm font-semibold text-white hover:bg-[#24483e] disabled:opacity-50";
const settingsKey = ["quote-reminders", "settings"];
const historyKey = ["quote-reminders", "history"];
const pageSize = 25;

const statusLabels: Record<ReminderHistoryEntry["email_status"], string> = {
  disabled: "Email off",
  not_configured: "Provider unavailable",
  queued: "Queued",
  sending: "Delivery pending confirmation",
  sent: "Accepted by email provider",
  failed: "Failed",
  uncertain: "Delivery unconfirmed",
  cancelled: "Cancelled",
};

export function QuoteRemindersPage() {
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
        Automatic reminders
      </h1>
      {user?.role === "lead" ? (
        <ReminderSettings />
      ) : (
        <p className={panel + " text-sm text-slate-600"}>
          Only team leads can configure quote reminders.
        </p>
      )}
    </div>
  );
}

function ReminderSettings() {
  const config = useQuery({
    queryKey: settingsKey,
    queryFn: ({ signal }) => fetchQuoteReminders(signal),
  });
  return (
    <>
      {config.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading reminder settings…
        </p>
      )}
      {config.error && (
        <p role="alert" className="text-sm text-rose-700">
          {config.error.message}
        </p>
      )}
      {config.data && <ReminderForm initial={config.data} />}
      <ReminderHistory />
    </>
  );
}

function ReminderForm({ initial }: { initial: ReminderConfiguration }) {
  const [settings, setSettings] = useState(initial.settings);
  const [expiryDays, setExpiryDays] = useState(initial.settings.expiry_days.join(", "));
  const [responseDays, setResponseDays] = useState(initial.settings.response_days.join(", "));
  const [validation, setValidation] = useState("");
  const queryClient = useQueryClient();
  const save = useMutation({
    mutationFn: saveQuoteReminders,
    onSuccess: (result) => {
      setSettings(result.settings);
      setExpiryDays(result.settings.expiry_days.join(", "));
      setResponseDays(result.settings.response_days.join(", "));
      queryClient.setQueryData(settingsKey, result);
    },
  });
  function change(patch: Partial<QuoteReminderSettings>) {
    setSettings((previous) => ({ ...previous, ...patch }));
    save.reset();
  }
  function parseDays(input: string) {
    const pieces = input.split(",").map((value) => value.trim());
    const numbers = pieces.map(Number);
    return pieces.every((value) => /^\d+$/.test(value)) &&
      numbers.every((value) => value >= 1 && value <= 365) &&
      new Set(numbers).size === pieces.length &&
      pieces.length <= 12
      ? numbers
      : null;
  }

  return (
    <form
      className={panel + " space-y-4"}
      onSubmit={(event) => {
        event.preventDefault();
        const expiry = parseDays(expiryDays);
        const response = parseDays(responseDays);
        if (!expiry || !response) {
          setValidation("Use up to 12 distinct whole numbers from 1–365 in each interval list.");
          return;
        }
        setValidation("");
        save.mutate({ ...settings, expiry_days: expiry, response_days: response });
      }}
    >
      <fieldset disabled={save.isPending} className="space-y-4">
        <label className="flex items-center gap-2 font-semibold text-slate-800">
          <input
            type="checkbox"
            className="size-4 accent-emerald-700"
            checked={settings.enabled}
            onChange={(event) => change({ enabled: event.target.checked })}
          />
          Enable automatic quote reminders
        </label>
        <div className="grid gap-4 lg:grid-cols-2">
          {(
            [
              [
                "expiry",
                "Before quote expiry",
                expiryDays,
                setExpiryDays,
                "Calendar days before expiry",
              ],
              [
                "response",
                "Awaiting customer response",
                responseDays,
                setResponseDays,
                "Calendar days after marking sent",
              ],
            ] as const
          ).map(([kind, label, days, setDays, hint]) => (
            <fieldset key={kind} className="space-y-3 rounded-xl border border-slate-200 p-4">
              <legend className="px-1 text-sm font-semibold">{label}</legend>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-emerald-700"
                  checked={settings[`${kind}_enabled`]}
                  onChange={(event) => change({ [`${kind}_enabled`]: event.target.checked })}
                />{" "}
                Enable this reminder
              </label>
              <label className="block space-y-1 text-sm font-medium">
                {hint}
                <input
                  className={field}
                  value={days}
                  placeholder="3, 7"
                  onChange={(event) => {
                    setDays(event.target.value);
                    setValidation("");
                    save.reset();
                  }}
                />
              </label>
              <p className="text-xs text-slate-600">
                Separate intervals with commas. Days are counted in UTC.
              </p>
              <label className="block space-y-1 text-sm font-medium">
                Email subject
                <input
                  className={field}
                  required
                  maxLength={160}
                  value={settings[`${kind}_template`].subject}
                  onChange={(event) =>
                    change({
                      [`${kind}_template`]: {
                        ...settings[`${kind}_template`],
                        subject: event.target.value,
                      },
                    })
                  }
                />
              </label>
              <label className="block space-y-1 text-sm font-medium">
                Email message
                <textarea
                  className={field}
                  required
                  rows={4}
                  maxLength={3000}
                  value={settings[`${kind}_template`].body}
                  onChange={(event) =>
                    change({
                      [`${kind}_template`]: {
                        ...settings[`${kind}_template`],
                        body: event.target.value,
                      },
                    })
                  }
                />
              </label>
            </fieldset>
          ))}
        </div>
        <p className="break-words text-sm text-slate-600">
          Template fields:{" "}
          <code>{"{quote_title}, {quote_number}, {expiry_date}, {owner_name}"}</code>
        </p>
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            className="size-4 accent-emerald-700"
            checked={settings.email_enabled}
            onChange={(event) => change({ email_enabled: event.target.checked })}
          />{" "}
          Also email the quote owner
        </label>
        <p className="text-sm text-slate-600">
          {initial.email_provider_configured
            ? "SMTP is configured. The history shows delivery status."
            : "SMTP is not configured. Eligible reminders appear in the CRM; no email is sent."}
        </p>
      </fieldset>
      <button className={primary} disabled={save.isPending}>
        Save settings
      </button>
      {save.isSuccess && (
        <p role="status" className="text-sm text-emerald-800">
          Reminder settings saved.
        </p>
      )}
      {(validation || save.error) && (
        <p role="alert" className="text-sm text-rose-700">
          {validation || save.error?.message}
        </p>
      )}
    </form>
  );
}

function ReminderHistory() {
  const [offset, setOffset] = useState(0);
  const queryClient = useQueryClient();
  const history = useQuery({
    queryKey: [...historyKey, offset],
    refetchInterval: 60_000,
    queryFn: ({ signal }) => fetchQuoteReminderHistory(offset, pageSize, signal),
  });
  const run = useMutation({
    mutationFn: runQuoteReminders,
    onSuccess: async () => {
      setOffset(0);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: historyKey }),
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
      ]);
    },
  });
  return (
    <section className={panel + " space-y-3"}>
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">Reminder history</h2>
        <button
          type="button"
          className={button}
          disabled={run.isPending}
          onClick={() => run.mutate()}
        >
          {run.isPending ? "Checking…" : "Run saved settings now"}
        </button>
      </header>
      {run.data && (
        <p role="status" className="text-sm text-slate-600">
          CRM reminders created: {run.data.quote_reminder_created}.
          {run.data.quote_reminder_email_sent > 0 &&
            ` Accepted by email provider: ${run.data.quote_reminder_email_sent}.`}
        </p>
      )}
      {(history.error || run.error) && (
        <p role="alert" className="text-sm text-rose-700">
          {(run.error ?? history.error)?.message}
        </p>
      )}
      {history.isPending && (
        <p role="status" className="text-sm text-slate-600">
          Loading history…
        </p>
      )}
      {history.data?.length === 0 && (
        <p className="text-sm text-slate-600">No reminders on this page.</p>
      )}
      <ul className="divide-y divide-slate-100">
        {history.data?.map((entry) => (
          <li key={entry.id} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
            <div className="min-w-0">
              <Link
                to={`/quotes/drafts/${entry.quote_id}`}
                className="wrap-break-word font-semibold text-emerald-800 hover:underline"
              >
                {entry.subject}
              </Link>
              <p className="text-xs text-slate-600">
                {entry.kind === "expiry" ? "Expiry" : "Awaiting response"} · {entry.quote_number} ·
                Due {entry.scheduled_for}
              </p>
            </div>
            <div className="text-xs text-slate-600">
              <p>{statusLabels[entry.email_status]}</p>
              <time dateTime={entry.created_at}>{new Date(entry.created_at).toLocaleString()}</time>
            </div>
          </li>
        ))}
      </ul>
      {(offset > 0 || history.data?.length === pageSize) && (
        <div className="flex gap-2">
          <button
            type="button"
            className={button}
            onClick={() => setOffset((value) => value - pageSize)}
            disabled={offset === 0}
          >
            Previous
          </button>
          <button
            type="button"
            className={button}
            onClick={() => setOffset((value) => value + pageSize)}
            disabled={history.data?.length !== pageSize}
          >
            Next
          </button>
        </div>
      )}
    </section>
  );
}
