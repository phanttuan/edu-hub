"use client";

import { useCallback, useEffect, useState } from "react";
import { fetchDashboard, type Dashboard } from "@/lib/api/dashboard-api";
import { getIntlLocale, translate, useI18n } from "@/lib/i18n";

const DAY_MS = 24 * 60 * 60 * 1000;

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
        if (active) setError((err as Error)?.message || translate("dashboard.loadFailed"));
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
        if (active) setError(err ?? new Error(translate("dashboard.pageLoadFailed")));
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

export function dateTimeLabel(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return `${pad(at.getHours())}:${pad(at.getMinutes())}, ${pad(at.getDate())}/${pad(at.getMonth() + 1)}/${at.getFullYear()}`;
}

export function dateLabel(iso: string): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return "";
  return `${pad(at.getDate())}/${pad(at.getMonth() + 1)}/${at.getFullYear()}`;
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

export function scoreLabel(value: string | number): string {
  const n = Number(value);
  return Number.isFinite(n) ? String(Math.round(n * 100) / 100) : String(value);
}
