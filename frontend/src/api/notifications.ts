import { apiFetch } from "./client";

export interface NotificationItem {
  id: string;
  user_id: string;
  kind: string;
  title: string;
  body: string | null;
  link_url: string | null;
  is_read: boolean;
  read_at: string | null;
  company_id: string | null;
  contact_id: string | null;
  deal_id: string | null;
  task_id: string | null;
  created_at: string;
}

export interface NotificationList {
  items: NotificationItem[];
  unread_count: number;
}

export interface ReminderJobRun {
  task_deadline_created: number;
  task_overdue_created: number;
  email_followup_created: number;
  total_created: number;
}

async function readResponse<T>(response: Response, fallback: string): Promise<T> {
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as
      | { detail?: string | Array<{ msg?: string }> }
      | null;
    const detail = body?.detail;
    const message = Array.isArray(detail)
      ? detail.map((item) => item.msg).filter(Boolean).join(". ")
      : detail;
    throw new Error(message || `${fallback} (HTTP ${response.status})`);
  }
  return (await response.json()) as T;
}

export async function fetchNotifications(signal?: AbortSignal): Promise<NotificationList> {
  return readResponse(
    await apiFetch("/api/notifications", { signal }),
    "Could not load notifications",
  );
}

export async function markNotificationRead(notificationId: string): Promise<NotificationItem> {
  return readResponse(
    await apiFetch(`/api/notifications/${notificationId}/read`, { method: "PATCH" }),
    "Could not update notification",
  );
}

export async function markAllNotificationsRead(): Promise<{ marked_read: number }> {
  return readResponse(
    await apiFetch("/api/notifications/read-all", { method: "POST" }),
    "Could not mark notifications read",
  );
}

export async function runReminderJobs(): Promise<ReminderJobRun> {
  return readResponse(
    await apiFetch("/api/jobs/run-reminders", { method: "POST" }),
    "Could not run reminder jobs",
  );
}

export async function snoozeContactFollowup(
  contactId: string,
  days: number,
): Promise<{ followup_snoozed_until: string | null }> {
  return readResponse(
    await apiFetch(`/api/contacts/${contactId}/snooze-followup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ days }),
    }),
    "Could not update follow-up snooze",
  );
}
