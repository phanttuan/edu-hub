"use client";

import { useState } from "react";
import { Search } from "lucide-react";
import { CHOOSER_ITEMS, type ChooserItem } from "@/lib/lesson-types";
import type { LessonTypeKey } from "@/lib/types/learning-content";
import { useI18n } from "@/lib/i18n";

interface ActivityChooserProps {
  onSelect: (type: LessonTypeKey) => void;
  onSelectAssign?: () => void;
  onSelectQuiz?: () => void;
}

export default function ActivityChooser({ onSelect, onSelectAssign, onSelectQuiz }: ActivityChooserProps) {
  const { t } = useI18n();
  const [tab, setTab] = useState<"all" | "activity" | "resource">("all");
  const [query, setQuery] = useState("");
  const [infoKey, setInfoKey] = useState<string | null>(null);

  const tabs = [
    { id: "all" as const, label: t("courseShell.chooser.tabAll") },
    { id: "activity" as const, label: t("courseShell.chooser.tabActivity") },
    { id: "resource" as const, label: t("courseShell.chooser.tabResource") },
  ];

  const q = query.trim().toLowerCase();
  const items = CHOOSER_ITEMS.filter(
    (i) =>
      (tab === "all" || i.category === tab) &&
      (!q || i.label.toLowerCase().includes(q) || i.summary.toLowerCase().includes(q))
  );
  const info: ChooserItem | null = infoKey ? (CHOOSER_ITEMS.find((i) => i.key === infoKey) ?? null) : null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-white shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 pt-4">
        <div className="flex gap-1">
          {tabs.map((item) => (
            <button
              key={item.id}
              onClick={() => setTab(item.id)}
              className={`border-b-2 px-3 pb-3 text-[14px] font-semibold transition ${
                tab === item.id ? "border-brand text-brand" : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="relative mb-3 w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("courseShell.chooser.searchPlaceholder")}
            className="h-9 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm outline-none focus:border-brand"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 p-5 sm:grid-cols-3 lg:grid-cols-4">
        {items.map((item) => {
          const Icon = item.icon;
          const isAssign = item.key === "assign";
          const isQuiz = item.key === "quiz";
          const disabled = isAssign
            ? !onSelectAssign
            : isQuiz
              ? !onSelectQuiz
              : !item.type;

          const handleItemClick = () => {
            if (isAssign && onSelectAssign) {
              onSelectAssign();
            } else if (isQuiz && onSelectQuiz) {
              onSelectQuiz();
            } else if (item.type) {
              onSelect(item.type);
            }
          };

          return (
            <div
              key={item.key}
              className={`group relative flex flex-col items-center rounded-xl border p-4 text-center transition ${
                disabled
                  ? "cursor-not-allowed border-slate-100 bg-slate-50/60"
                  : "border-slate-200 hover:border-brand hover:shadow-md"
              }`}
            >
              {/* Cả thẻ là một nút thật (bàn phím: Tab + Enter / Space) — nút "Thông tin" nằm ngoài để không lồng nút */}
              <button
                type="button"
                disabled={disabled}
                onClick={handleItemClick}
                className="flex w-full flex-col items-center rounded-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20 disabled:cursor-not-allowed"
              >
                <span className={`grid h-14 w-14 place-items-center rounded-2xl ${item.iconClass} ${disabled ? "opacity-50" : ""}`}>
                  <Icon className="h-7 w-7" aria-hidden />
                </span>
                <span className={`mt-3 text-[14px] font-semibold ${disabled ? "text-slate-500" : "text-slate-800 group-hover:text-brand"}`}>
                  {item.label}
                </span>
                {disabled && (
                  <span className="mt-1 rounded-full bg-slate-200/80 px-2 py-0.5 text-[10.5px] font-semibold text-slate-600">
                    {t("courseShell.chooser.comingSoon")}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setInfoKey(infoKey === item.key ? null : item.key)}
                aria-expanded={infoKey === item.key}
                className="mt-2 text-[12.5px] font-medium text-slate-600 hover:text-brand"
              >
                {t("courseShell.chooser.infoBtn")}
              </button>
            </div>
          );
        })}
        {items.length === 0 && (
          <p className="col-span-full py-8 text-center text-sm text-slate-500">{t("courseShell.chooser.noResults")}</p>
        )}
      </div>

      {info && (
        <div className="mx-5 mb-5 flex items-start gap-3 rounded-xl border border-blue-100 bg-blue-50/60 p-4">
          <div className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${info.iconClass}`}>
            <info.icon className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <p className="font-semibold text-slate-900">{info.label}</p>
            <p className="mt-0.5 text-[13.5px] leading-relaxed text-slate-600">{info.summary}</p>
            {info.type ? (
              <button
                onClick={() => onSelect(info.type!)}
                className="mt-2.5 rounded-lg bg-brand px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-brand-hover"
              >
                {t("courseShell.chooser.addBtn")}
              </button>
            ) : info.key === "assign" && onSelectAssign ? (
              <button
                onClick={() => onSelectAssign()}
                className="mt-2.5 rounded-lg bg-brand px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-brand-hover"
              >
                {t("courseShell.chooser.createAssignBtn")}
              </button>
            ) : info.key === "quiz" && onSelectQuiz ? (
              <button
                onClick={() => onSelectQuiz()}
                className="mt-2.5 rounded-lg bg-brand px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-brand-hover"
              >
                {t("courseShell.chooser.createQuizBtn")}
              </button>
            ) : (
              <p className="mt-2 text-[12.5px] font-medium text-slate-500">{t("courseShell.chooser.inDevelopment")}</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
