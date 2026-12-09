"use client";

import { Award, Download, FileSpreadsheet, Loader2, Search, Settings } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { GradebookExportFormat } from "@/lib/types/gradebook";
import type { CategoryFilter } from "./gradebook-logic";

/** Thanh công cụ Sổ điểm: tìm học viên, lọc nhóm, chỉ bài chờ chấm, cấu hình, xuất CSV / Excel */
export function GradebookToolbar({
  search,
  onSearch,
  categoryFilter,
  onCategoryFilter,
  showCategoryFilter,
  assignmentCount,
  quizCount,
  pendingOnly,
  onPendingOnly,
  pendingCount,
  canEdit,
  onOpenConfig,
  exporting,
  onExport,
}: {
  search: string;
  onSearch: (v: string) => void;
  categoryFilter: CategoryFilter;
  onCategoryFilter: (v: CategoryFilter) => void;
  showCategoryFilter: boolean;
  assignmentCount: number;
  quizCount: number;
  pendingOnly: boolean;
  onPendingOnly: (v: boolean) => void;
  pendingCount: number;
  canEdit: boolean;
  onOpenConfig: () => void;
  exporting: GradebookExportFormat | null;
  onExport: (format: GradebookExportFormat) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="flex items-center gap-2 text-[18px] font-bold text-slate-900">
          <Award className="h-5 w-5 text-brand" aria-hidden />
          {t("gradebook.heading")}
        </h3>

        <div className="relative min-w-[230px] sm:min-w-[260px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => onSearch(e.target.value)}
            placeholder={t("gradebook.searchPlaceholder")}
            aria-label={t("gradebook.searchPlaceholder")}
            className="h-9 w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 text-[13px] text-slate-800 outline-none transition focus:border-brand focus:ring-2 focus:ring-brand-soft"
          />
        </div>

        {showCategoryFilter && (
          <select
            value={categoryFilter}
            onChange={(e) => onCategoryFilter(e.target.value as CategoryFilter)}
            aria-label={t("gradebook.filterCategoryAria")}
            className="h-9 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700 outline-none focus:border-brand"
          >
            <option value="ALL">{t("gradebook.filterAllItems")}</option>
            <option value="ASSIGNMENT">{t("gradebook.filterAssignmentsOnly", { count: assignmentCount })}</option>
            <option value="QUIZ">{t("gradebook.filterQuizzesOnly", { count: quizCount })}</option>
          </select>
        )}

        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-medium text-slate-700">
          <input type="checkbox" checked={pendingOnly} onChange={(e) => onPendingOnly(e.target.checked)} className="h-4 w-4 accent-brand" />
          {t("gradebook.pendingOnlyFilter", { count: pendingCount })}
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onOpenConfig}
          disabled={!canEdit}
          title={!canEdit ? t("gradebook.configArchivedTitle") : t("gradebook.configBtnTitle")}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand bg-white px-3 text-[13px] font-semibold text-brand transition hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-50"
        >
          <Settings className="h-4 w-4" aria-hidden />
          {t("gradebook.configBtn")}
        </button>

        <div className="inline-flex overflow-hidden rounded-lg border border-brand">
          {(
            [
              ["csv", Download, t("gradebook.exportCsv")],
              ["xlsx", FileSpreadsheet, t("gradebook.exportExcel")],
            ] as const
          ).map(([format, Icon, label], i) => (
            <button
              key={format}
              type="button"
              onClick={() => onExport(format)}
              disabled={exporting !== null}
              aria-busy={exporting === format || undefined}
              className={`inline-flex h-9 items-center gap-1.5 bg-brand px-3.5 text-[13px] font-semibold text-white transition hover:bg-brand-hover disabled:opacity-60 ${
                i > 0 ? "border-l border-white/30" : ""
              }`}
            >
              {exporting === format ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Icon className="h-4 w-4" aria-hidden />}
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
