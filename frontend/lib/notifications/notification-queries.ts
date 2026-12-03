"use client";

import { useEffect } from "react";
import { useInfiniteQuery, useQuery, type InfiniteData } from "@tanstack/react-query";
import { fetchNotifications, fetchNotificationSummary } from "../api/notification-api";
import { getQueryClient } from "../query/client";
import { queryKeys } from "../query/keys";
import type { NotificationItem, NotificationPage, NotificationType } from "../types/notification";
import { onNotificationEvent, startNotifications, type NotificationEvent } from "./notification-store";

/**
 * NC-C4: danh sách thông báo (trang Thông báo, tab "Chưa đọc" của chuông) và thẻ tổng hợp đi qua TanStack Query.
 * Kho realtime (`notification-store`) vẫn là nguồn sự kiện: mỗi sự kiện được áp thẳng vào bộ đệm truy vấn
 * (thêm / sửa / gỡ dòng) thay vì tải lại, còn `resync` (nối lại, thao tác ở tab khác) thì xóa đệm để tải lại.
 */

export interface NotificationListParams {
  status: "all" | "unread";
  type: NotificationType | null;
  courseId: string | null;
  limit: number;
}

type ListData = InfiniteData<NotificationPage, string | null> | NotificationPage;

const isInfinite = (data: ListData): data is InfiniteData<NotificationPage, string | null> => "pages" in data;

function matches(item: NotificationItem, params: Partial<NotificationListParams> | undefined) {
  if (!params) return true;
  return (
    (params.status !== "unread" || !item.isRead) &&
    (!params.type || item.type === params.type) &&
    (!params.courseId || item.course?.id === params.courseId)
  );
}

function mapItems(data: ListData, fn: (items: NotificationItem[], pageIndex: number) => NotificationItem[]): ListData {
  if (isInfinite(data)) return { ...data, pages: data.pages.map((page, i) => ({ ...page, items: fn(page.items, i) })) };
  return { ...data, items: fn(data.items, 0) };
}

const hasItem = (data: ListData, id: string) =>
  isInfinite(data) ? data.pages.some((p) => p.items.some((n) => n.id === id)) : data.items.some((n) => n.id === id);

function applyEvent(event: Exclude<NotificationEvent, { kind: "resync" }>) {
  const client = getQueryClient();
  for (const [key, data] of client.getQueriesData<ListData>({ queryKey: queryKeys.notification.lists() })) {
    if (!data) continue;
    const params = key[2] as Partial<NotificationListParams> | undefined;
    let next: ListData = data;
    switch (event.kind) {
      case "new":
        if (matches(event.item, params) && !hasItem(data, event.item.id)) {
          next = mapItems(data, (items, i) => (i === 0 ? [event.item, ...items] : items));
        }
        break;
      case "update":
        next = mapItems(data, (items) => items.map((n) => (n.id === event.item.id ? event.item : n)));
        break;
      case "remove":
        next = mapItems(data, (items) => items.filter((n) => n.id !== event.id));
        break;
      case "all-read": {
        const now = new Date().toISOString();
        next = mapItems(data, (items) => items.map((n) => (n.isRead ? n : { ...n, isRead: true, readAt: now })));
        break;
      }
    }
    if (next !== data) client.setQueryData(key, next);
  }
}

let syncing = false;
let summaryTimer: number | null = null;

/** Đăng ký (một lần cho cả ứng dụng) việc áp sự kiện realtime vào bộ đệm truy vấn thông báo */
function ensureQuerySync() {
  if (syncing || typeof window === "undefined") return;
  syncing = true;
  onNotificationEvent((event) => {
    const client = getQueryClient();
    if (event.kind === "resync") {
      void client.invalidateQueries({ queryKey: queryKeys.notification.lists() });
    } else {
      applyEvent(event);
    }
    // Gộp nhiều thay đổi liên tiếp thành một lần tải lại thẻ tổng hợp
    if (summaryTimer) window.clearTimeout(summaryTimer);
    summaryTimer = window.setTimeout(() => {
      void client.invalidateQueries({ queryKey: queryKeys.notification.summary() });
    }, 400);
  });
}

function useNotificationRealtime() {
  useEffect(() => {
    startNotifications();
    ensureQuerySync();
  }, []);
}

/** Danh sách thông báo theo bộ lọc, "Tải thêm" bằng con trỏ `before` = `meta.nextCursor` */
export function useNotificationList(params: NotificationListParams) {
  useNotificationRealtime();
  return useInfiniteQuery({
    queryKey: queryKeys.notification.list({ ...params }),
    queryFn: ({ pageParam, signal }) =>
      fetchNotifications(
        {
          status: params.status,
          type: params.type ?? undefined,
          courseId: params.courseId ?? undefined,
          before: pageParam ?? undefined,
          limit: params.limit,
        },
        { signal },
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.meta.nextCursor,
    // Thông báo cần tươi: mỗi lần mở trang đều kiểm tra lại (realtime lo phần còn lại)
    staleTime: 0,
  });
}

/** Một trang thông báo (không lật trang) — tab "Chưa đọc" của chuông */
export function useNotificationPage(params: NotificationListParams, enabled: boolean) {
  useNotificationRealtime();
  return useQuery({
    queryKey: queryKeys.notification.list({ ...params, view: "page" }),
    queryFn: ({ signal }) =>
      fetchNotifications(
        {
          status: params.status,
          type: params.type ?? undefined,
          courseId: params.courseId ?? undefined,
          limit: params.limit,
        },
        { signal },
      ),
    enabled,
    staleTime: 0,
  });
}

/** Thẻ tổng hợp (tổng, chưa đọc, theo loại, theo khóa học) */
export function useNotificationSummary() {
  useNotificationRealtime();
  return useQuery({
    queryKey: queryKeys.notification.summary(),
    queryFn: ({ signal }) => fetchNotificationSummary({ signal }),
    staleTime: 0,
  });
}
