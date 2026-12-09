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

/** `{ items, meta, unreadCount }` (NC-A2) — `signal` để `useQuery` hủy yêu cầu cũ khi đổi bộ lọc */
export async function fetchNotifications(
  query: NotificationQuery = {},
  options: { signal?: AbortSignal } = {},
): Promise<NotificationPage> {
  const qs = new URLSearchParams();
  if (query.status && query.status !== "all") qs.set("status", query.status);
  if (query.type) qs.set("type", query.type);
  if (query.courseId) qs.set("courseId", query.courseId);
  if (query.before) qs.set("before", query.before);
  else if (query.page && query.page > 1) qs.set("page", String(query.page));
  if (query.limit) qs.set("limit", String(query.limit));
  const suffix = qs.toString() ? `?${qs}` : "";
  return unwrap(
    await apiFetch<{ data: NotificationPage }>(`/notifications${suffix}`, {
      skipAuthRedirect: true,
      signal: options.signal,
    }),
  );
}

export async function fetchNotificationSummary(options: { signal?: AbortSignal } = {}): Promise<NotificationSummary> {
  return unwrap(
    await apiFetch<{ data: NotificationSummary }>("/notifications/summary", {
      skipAuthRedirect: true,
      signal: options.signal,
    }),
  );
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
