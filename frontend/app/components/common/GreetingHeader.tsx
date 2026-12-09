"use client";

import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import { formatLongDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";

export default function GreetingHeader({
  name,
  subtitle,
  dateLabel,
}: {
  name: string;
  subtitle: string;
  dateLabel?: string;
}) {
  const { locale, t } = useI18n();
  const [today, setToday] = useState("");
  useEffect(() => {
    if (dateLabel) return;
    queueMicrotask(() => setToday(formatLongDate(new Date())));
  }, [dateLabel, locale]);

  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-[24px] font-extrabold tracking-tight sm:text-[28px]">
          {name ? t("greeting.helloName", { name }) : t("greeting.hello")} <span aria-hidden>👋</span>
        </h1>
        <p className="mt-1 text-pretty text-[14px] text-slate-600">{subtitle}</p>
      </div>
      <div className="flex w-full items-center gap-3 rounded-xl border border-slate-200/70 bg-white px-4 py-3 sm:w-auto">
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-brand-soft text-brand">
          <CalendarDays className="h-5 w-5" />
        </span>
        <span>
          <span className="block text-[12px] text-slate-500">{t("common.today")}</span>
          <span className="block min-h-[21px] text-[14px] font-bold text-slate-900">{dateLabel || today}</span>
        </span>
      </div>
    </div>
  );
}
