import { apiFetch } from "./http-client";
import type {
  NotificationItem,
  NotificationPage,
  NotificationQuery,
  NotificationSummary,
} from "../types/notification";

function unwrap<T>(res: { data: T } | T): T {
  return res && typeof res === "object" && "data" in res ? res.data : (res as T);
}

export async function fetchNotifications(query: NotificationQuery = {}): Promise<NotificationPage> {
  const qs = new URLSearchParams();
  if (query.status && query.status !== "all") qs.set("status", query.status);
  if (query.type) qs.set("type", query.type);
  if (query.courseId) qs.set("courseId", query.courseId);
  if (query.before) qs.set("before", query.before);
  if (query.limit) qs.set("limit", String(query.limit));
  const suffix = qs.toString() ? `?${qs}` : "";
  return unwrap(await apiFetch<{ data: NotificationPage }>(`/notifications${suffix}`, { skipAuthRedirect: true }));
}

export async function fetchNotificationSummary(): Promise<NotificationSummary> {
  return unwrap(await apiFetch<{ data: NotificationSummary }>("/notifications/summary", { skipAuthRedirect: true }));
}

export async function setNotificationRead(id: string, read: boolean): Promise<NotificationItem> {
  return unwrap(
    await apiFetch<{ data: NotificationItem }>(`/notifications/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ read }),
      skipAuthRedirect: true,
    }),
  );
}

export async function markAllNotificationsRead(): Promise<{ updated: number }> {
  return unwrap(
    await apiFetch<{ data: { updated: number } }>("/notifications/read-all", {
      method: "PATCH",
      skipAuthRedirect: true,
    }),
  );
}

export async function deleteNotification(id: string): Promise<void> {
  await apiFetch(`/notifications/${id}`, { method: "DELETE", skipAuthRedirect: true });
}
