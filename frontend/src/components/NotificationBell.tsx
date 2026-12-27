import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CheckCheck, Clock, RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";

import {
  fetchNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  runReminderJobs,
  snoozeContactFollowup,
  type NotificationItem,
} from "../api/notifications";
import { useAuth } from "../auth/AuthProvider";

const KIND_LABELS: Record<string, { label: string; badgeClass: string }> = {
  task_deadline: { label: "Due in 24h", badgeClass: "bg-amber-50 text-amber-800" },
  task_overdue: { label: "Overdue", badgeClass: "bg-rose-50 text-rose-700" },
  task_assigned: { label: "Task assigned", badgeClass: "bg-emerald-50 text-emerald-800" },
  email_followup_10d: { label: "10d follow-up", badgeClass: "bg-indigo-50 text-indigo-800" },
  presentation_alert: { label: "Presentation", badgeClass: "bg-violet-50 text-violet-800" },
  deal_comment: { label: "Deal comment", badgeClass: "bg-sky-50 text-sky-800" },
  quote_expiry_reminder: { label: "Quote expiry", badgeClass: "bg-amber-50 text-amber-800" },
  quote_response_reminder: { label: "Quote response", badgeClass: "bg-indigo-50 text-indigo-800" },
  reassignment: { label: "Reassigned", badgeClass: "bg-teal-50 text-teal-800" },
};

export function NotificationBell() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const notificationsQuery = useQuery({
    queryKey: ["notifications"],
    queryFn: ({ signal }) => fetchNotifications(signal),
    refetchInterval: 60_000,
    enabled: Boolean(user),
  });

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    if (open) {
      document.addEventListener("mousedown", handleOutside);
    }
    return () => document.removeEventListener("mousedown", handleOutside);
  }, [open]);

  const readOne = useMutation({
    mutationFn: (id: string) => markNotificationRead(id),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const readAll = useMutation({
    mutationFn: markAllNotificationsRead,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const runReminders = useMutation({
    mutationFn: runReminderJobs,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const snoozeMutation = useMutation({
    mutationFn: ({ contactId, notificationId }: { contactId: string; notificationId: string }) =>
      Promise.all([
        snoozeContactFollowup(contactId, 7),
        markNotificationRead(notificationId),
      ]),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["notifications"] }),
        queryClient.invalidateQueries({ queryKey: ["contact"] }),
      ]);
    },
  });

  const unreadCount = notificationsQuery.data?.unread_count ?? 0;
  const items = notificationsQuery.data?.items ?? [];

  function openItem(item: NotificationItem) {
    if (!item.is_read) {
      readOne.mutate(item.id);
    }
    setOpen(false);
    if (item.link_url) {
      navigate(item.link_url);
    }
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={`Notifications (${unreadCount} unread)`}
        onClick={() => setOpen((prev) => !prev)}
        className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-emerald-800"
      >
        <Bell size={17} strokeWidth={1.9} />
        {unreadCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-[#f8faf9]">
            {unreadCount > 99 ? "99+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="In-app notifications"
          className="absolute right-0 top-11 z-50 w-[340px] max-w-[90vw] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div>
              <p className="text-xs font-semibold text-slate-800">
                Notifications {unreadCount > 0 ? `(${unreadCount})` : ""}
              </p>
              <p className="text-[10px] text-slate-400">Refreshes every 60s</p>
            </div>
            <div className="flex items-center gap-1.5">
              {user?.role === "lead" && (
                <button
                  type="button"
                  title="Run reminder checks now"
                  disabled={runReminders.isPending}
                  onClick={() => runReminders.mutate()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50 disabled:opacity-50"
                >
                  <RefreshCw size={11} className={runReminders.isPending ? "animate-spin" : ""} />
                  Check
                </button>
              )}
              {unreadCount > 0 && (
                <button
                  type="button"
                  disabled={readAll.isPending}
                  onClick={() => readAll.mutate()}
                  className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-800 hover:bg-emerald-100"
                >
                  <CheckCheck size={12} /> Mark all read
                </button>
              )}
            </div>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {notificationsQuery.isPending ? (
              <p className="p-6 text-center text-xs text-slate-500">Loading notifications…</p>
            ) : items.length === 0 ? (
              <p className="p-6 text-center text-xs text-slate-500">
                You&apos;re all caught up — no notifications yet.
              </p>
            ) : (
              items.map((item) => {
                const meta = KIND_LABELS[item.kind] ?? {
                  label: "Alert",
                  badgeClass: "bg-slate-100 text-slate-700",
                };
                return (
                  <div
                    key={item.id}
                    className={`p-3.5 transition ${
                      item.is_read ? "bg-white" : "bg-emerald-50/40"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openItem(item)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-center gap-1.5">
                          {!item.is_read && (
                            <span className="h-2 w-2 rounded-full bg-emerald-600" />
                          )}
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ${meta.badgeClass}`}
                          >
                            {meta.label}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(item.created_at).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="mt-1.5 text-xs font-semibold text-slate-800 hover:underline">
                          {item.title}
                        </p>
                        {item.body && (
                          <p className="mt-0.5 line-clamp-2 text-[11px] leading-4 text-slate-500">
                            {item.body}
                          </p>
                        )}
                      </button>
                    </div>
                    {item.kind === "email_followup_10d" && item.contact_id && !item.is_read && (
                      <div className="mt-2 flex justify-end">
                        <button
                          type="button"
                          disabled={snoozeMutation.isPending}
                          onClick={() =>
                            snoozeMutation.mutate({
                              contactId: item.contact_id!,
                              notificationId: item.id,
                            })
                          }
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[10px] font-semibold text-slate-600 hover:bg-slate-50"
                        >
                          <Clock size={11} /> Snooze 7d
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
