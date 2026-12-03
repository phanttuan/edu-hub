"use client";

import { useCallback, useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import { fetchDashboard, type Dashboard } from "@/lib/api/dashboard-api";
import { getIntlLocale, translate, useI18n } from "@/lib/i18n";
import { formatDate, formatTimeAndDate } from "@/lib/format-date";
import { formatScore } from "@/lib/format-number";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * NC-C4: hai hook dưới đây dùng TanStack Query (thay vòng useEffect + useState tự viết):
 * quay lại trang thấy ngay dữ liệu lần trước trong lúc tải bản mới (staleTime 0 → luôn làm mới khi mở trang,
 * giống trước đây), hai nơi cùng mở chỉ gọi mạng một lần, đăng xuất là xóa sạch.
 * Hình dạng trả về giữ nguyên: { data, loading, error, reload }.
 */
export function useDashboard<T extends Dashboard>() {
  const query = useQuery({
    queryKey: queryKeys.dashboard.mine(),
    queryFn: () => fetchDashboard<T>(),
    staleTime: 0,
  });
  const { refetch } = query;
  const reload = useCallback(() => {
    void refetch();
  }, [refetch]);
  const error = query.error && !query.data ? (query.error as Error)?.message || translate("dashboard.loadFailed") : "";
  return {
    data: (query.data as T | undefined) ?? null,
    loading: query.isPending || (query.isFetching && !query.data),
    error,
    reload,
  };
}

/** Khóa ổn định cho mỗi hàm tải (không dựa vào `fn.name` — bị rút gọn khi build) */
const loaderIds = new WeakMap<() => Promise<unknown>, string>();
let nextLoaderId = 0;
function loaderKey(loader: () => Promise<unknown>): string {
  let id = loaderIds.get(loader);
  if (!id) {
    id = `loader-${++nextLoaderId}`;
    loaderIds.set(loader, id);
  }
  return id;
}

/** Trang tổng hợp nhiều khóa (việc cần làm, điểm của tôi, hàng chờ chấm): `loader` nên là hàm ổn định (khai báo ở module) */
export function usePageData<T>(loader: () => Promise<T>) {
  const query = useQuery({
    queryKey: queryKeys.dashboard.page(loaderKey(loader)),
    queryFn: () => loader(),
    staleTime: 0,
  });
  const { refetch } = query;
  const reload = useCallback(() => {
    void refetch();
  }, [refetch]);
  return {
    data: query.data ?? null,
    loading: query.isPending || (query.isFetching && !query.data),
    error: query.error && !query.data ? (query.error ?? new Error(translate("dashboard.pageLoadFailed"))) : null,
    reload,
  };
}

export function useTodayLabel(): string {
  const { intlLocale } = useI18n();
  const [label, setLabel] = useState("");
  useEffect(() => {
    queueMicrotask(() => {
      const text = new Date().toLocaleDateString(intlLocale, {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      setLabel(text.charAt(0).toUpperCase() + text.slice(1));
    });
  }, [intlLocale]);
  return label;
}

const pad = (n: number) => String(n).padStart(2, "0");
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

export function dayDiff(at: Date, now: Date): number {
  return Math.round((startOfDay(at) - startOfDay(now)) / DAY_MS);
}

export function dueBadge(iso: string, now: Date): { label: string; urgent: boolean } {
  const at = new Date(iso);
  if (at.getTime() < now.getTime()) return { label: translate("dashboard.overdue"), urgent: true };
  const diff = dayDiff(at, now);
  if (diff === 0) return { label: translate("dashboard.today"), urgent: true };
  if (diff === 1) return { label: translate("dashboard.tomorrow"), urgent: true };
  return { label: translate("dashboard.daysLeft", { days: diff }), urgent: diff <= 3 };
}

/** "HH:mm, dd/MM/yyyy" — NC-C6: dùng chung lib/format-date.ts */
export function dateTimeLabel(iso: string): string {
  return formatTimeAndDate(iso, "");
}

/** "dd/MM/yyyy" — NC-C6: dùng chung lib/format-date.ts */
export function dateLabel(iso: string): string {
  return formatDate(iso, "");
}

export function eventTimeLabel(iso: string, now: Date): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const diff = dayDiff(at, now);
  if (diff === 0) return translate("dashboard.todayAt", { time });
  if (diff === 1) return translate("dashboard.tomorrowAt", { time });
  if (diff < 0) return translate("dashboard.ongoingSince", { date: `${pad(at.getDate())}/${pad(at.getMonth() + 1)}` });
  const weekday = at.toLocaleDateString(getIntlLocale(), { weekday: "long" });
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${pad(at.getDate())}/${pad(at.getMonth() + 1)}, ${time}`;
}

/** Điểm tối đa 2 chữ số thập phân — NC-C6: dùng chung lib/format-number.ts */
export function scoreLabel(value: string | number): string {
  return formatScore(value, String(value));
}
