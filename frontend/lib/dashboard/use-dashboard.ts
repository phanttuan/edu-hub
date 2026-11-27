"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchDashboard, type Dashboard } from "@/lib/api/dashboard-api";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Tải dữ liệu trang tổng quan của người đang đăng nhập; `reload` để thử lại khi lỗi */
export function useDashboard<T extends Dashboard>() {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    fetchDashboard<T>()
      .then((result) => {
        if (!active) return;
        setData(result);
        setError("");
      })
      .catch((err) => {
        if (active) setError((err as Error)?.message || "Không tải được dữ liệu tổng quan.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  const reload = useCallback(() => {
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);

  return { data, loading, error, reload };
}

/**
 * Tải dữ liệu một trang tổng hợp (CS-55: Điểm số, Việc cần làm, Cần chấm).
 * Trả nguyên lỗi để trang phân biệt 403 (khối "Không có quyền") với lỗi thường (nút "Thử lại").
 */
export function usePageData<T>(loader: () => Promise<T>) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    loader()
      .then((result) => {
        if (!active) return;
        setData(result);
        setError(null);
      })
      .catch((err) => {
        if (active) setError(err ?? new Error("Không tải được dữ liệu."));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loader, attempt]);

  const reload = useCallback(() => {
    setLoading(true);
    setAttempt((n) => n + 1);
  }, []);

  return { data, loading, error, reload };
}

/** "Thứ Hai, 10 tháng 11, 2026" theo giờ máy người dùng; rỗng cho tới khi chạy ở trình duyệt (tránh lệch SSR) */
export function useTodayLabel(): string {
  const [label, setLabel] = useState("");
  useEffect(() => {
    queueMicrotask(() => {
      const text = new Date().toLocaleDateString("vi-VN", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
      setLabel(text.charAt(0).toUpperCase() + text.slice(1));
    });
  }, []);
  return label;
}

const pad = (n: number) => String(n).padStart(2, "0");
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Số ngày lịch từ hôm nay tới `at` (âm = đã qua) */
export function dayDiff(at: Date, now: Date): number {
  return Math.round((startOfDay(at) - startOfDay(now)) / DAY_MS);
}

/** Nhãn ngắn cho huy hiệu hạn chót: "Quá hạn", "Hôm nay", "Ngày mai", "Còn 3 ngày" */
export function dueBadge(iso: string, now: Date): { label: string; urgent: boolean } {
  const at = new Date(iso);
  if (at.getTime() < now.getTime()) return { label: "Quá hạn", urgent: true };
  const diff = dayDiff(at, now);
  if (diff === 0) return { label: "Hôm nay", urgent: true };
  if (diff === 1) return { label: "Ngày mai", urgent: true };
  return { label: `Còn ${diff} ngày`, urgent: diff <= 3 };
}

/** "23:59, 12/11/2026" */
export function dateTimeLabel(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return `${pad(at.getHours())}:${pad(at.getMinutes())}, ${pad(at.getDate())}/${pad(at.getMonth() + 1)}/${at.getFullYear()}`;
}

/** "12/11/2026" */
export function dateLabel(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return `${pad(at.getDate())}/${pad(at.getMonth() + 1)}/${at.getFullYear()}`;
}

/** Thời điểm của sự kiện theo cách đọc tự nhiên: "Hôm nay, 14:00", "Ngày mai, 08:30", "Thứ Năm 12/11, 09:00" */
export function eventTimeLabel(iso: string, now: Date): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  const time = `${pad(at.getHours())}:${pad(at.getMinutes())}`;
  const diff = dayDiff(at, now);
  if (diff === 0) return `Hôm nay, ${time}`;
  if (diff === 1) return `Ngày mai, ${time}`;
  if (diff < 0) return `Đang diễn ra · từ ${pad(at.getDate())}/${pad(at.getMonth() + 1)}`;
  const weekday = at.toLocaleDateString("vi-VN", { weekday: "long" });
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${pad(at.getDate())}/${pad(at.getMonth() + 1)}, ${time}`;
}

/** Điểm hiển thị gọn: "8.5" thay vì "8.50", "10" thay vì "10.00" */
export function scoreLabel(value: string | number): string {
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : String(value);
}
