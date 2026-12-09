"use client";

import type { ReactNode } from "react";
import { EyeOff, FileQuestion, FolderOpen, Layers, Pencil, Plus, Sparkles, Trash2 } from "lucide-react";
import { cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { QuestionSetDto } from "@/lib/types/quiz";
import type { FilterKey } from "./question-bank-utils";

/** Thanh bên: tất cả, các bộ câu hỏi (đổi tên / xóa), chưa phân bộ, đã ẩn, câu AI chờ duyệt */
export default function QuestionBankSidebar({
  sets,
  selectedKey,
  onSelect,
  totalCount,
  unfiledCount,
  hiddenCount,
  draftCount,
  onCreateSet,
  onRenameSet,
  onDeleteSet,
}: {
  sets: QuestionSetDto[];
  selectedKey: FilterKey;
  onSelect: (key: FilterKey) => void;
  totalCount: number;
  unfiledCount: number;
  hiddenCount: number;
  draftCount: number;
  onCreateSet: () => void;
  onRenameSet: (set: QuestionSetDto) => void;
  onDeleteSet: (set: QuestionSetDto) => void;
}) {
  const { t } = useI18n();
  return (
    <aside
      aria-label={t("questionBank.setsHeading")}
      className="h-fit rounded-2xl border border-line bg-white p-4 shadow-xs lg:sticky lg:top-[88px] lg:max-h-[calc(100vh-104px)] lg:overflow-y-auto"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-[15px] font-bold text-slate-900">{t("questionBank.setsHeading")}</h2>
        <button
          type="button"
          onClick={onCreateSet}
          title={t("questionBank.createSetTitle")}
          aria-label={t("questionBank.createSetTitle")}
          className="grid h-8 w-8 place-items-center rounded-lg border border-line text-slate-500 hover:bg-slate-50 hover:text-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
        >
          <Plus className="h-4 w-4" aria-hidden />
        </button>
      </div>

      <div className="space-y-1">
        <FilterButton
          active={selectedKey === "all"}
          icon={<Layers className="h-4 w-4" aria-hidden />}
          label={t("questionBank.filterAll")}
          count={totalCount}
          onClick={() => onSelect("all")}
        />
        {sets.map((set) => {
          const active = selectedKey === set.id;
          return (
            <div
              key={set.id}
              className={cn("group flex items-center rounded-lg transition", active ? "bg-brand-soft text-brand" : "text-slate-600 hover:bg-slate-50")}
            >
              <button
                type="button"
                onClick={() => onSelect(set.id)}
                aria-current={active ? "true" : undefined}
                className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left text-[13.5px] font-medium"
              >
                <FolderOpen className="h-4 w-4 shrink-0" aria-hidden />
                <span className="min-w-0 flex-1 truncate" title={set.name}>
                  {set.name}
                </span>
                <CountBadge active={active} count={set.questionCount} />
              </button>
              {/* Màn rộng: nút sửa / xóa chỉ chiếm chỗ khi rê chuột hoặc Tab tới bộ → tên bộ không bị cắt sớm, số đếm thẳng cột với các mục lọc khác */}
              <div className="flex shrink-0 items-center pr-1 sm:hidden sm:group-focus-within:flex sm:group-hover:flex">
                <button
                  type="button"
                  onClick={() => onRenameSet(set)}
                  title={t("questionBank.renameSetTitle")}
                  aria-label={`${t("questionBank.renameSetTitle")}: ${set.name}`}
                  className="grid h-7 w-7 place-items-center rounded text-slate-400 hover:bg-white hover:text-slate-700"
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteSet(set)}
                  title={t("questionBank.deleteSetTitle")}
                  aria-label={`${t("questionBank.deleteSetTitle")}: ${set.name}`}
                  className="grid h-7 w-7 place-items-center rounded text-slate-400 hover:bg-danger-soft hover:text-danger"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            </div>
          );
        })}
        <FilterButton
          active={selectedKey === "unfiled"}
          icon={<FileQuestion className="h-4 w-4" aria-hidden />}
          label={t("questionBank.filterUnfiled")}
          count={unfiledCount}
          onClick={() => onSelect("unfiled")}
        />
        <FilterButton
          active={selectedKey === "hidden"}
          icon={<EyeOff className="h-4 w-4" aria-hidden />}
          label={t("questionBank.filterHidden")}
          count={hiddenCount}
          onClick={() => onSelect("hidden")}
        />
        <div className="my-2 border-t border-slate-100" />
        <FilterButton
          active={selectedKey === "ai-pending"}
          icon={<Sparkles className="h-4 w-4" aria-hidden />}
          label={t("questionBank.filterAiPending")}
          count={draftCount}
          onClick={() => onSelect("ai-pending")}
        />
      </div>

      <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2.5 text-[12px] leading-relaxed text-muted">{t("questionBank.sidebarNote")}</p>
    </aside>
  );
}

function CountBadge({ active, count }: { active: boolean; count: number }) {
  return (
    <span className={cn("shrink-0 rounded-full px-1.5 py-0.5 text-[11px] font-bold", active ? "bg-white/80 text-brand" : "bg-slate-100 text-muted")}>
      {count}
    </span>
  );
}

function FilterButton({
  active,
  icon,
  label,
  count,
  onClick,
}: {
  active: boolean;
  icon: ReactNode;
  label: string;
  count: number;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "true" : undefined}
      className={cn(
        "flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-[13.5px] font-medium transition",
        active ? "bg-brand-soft text-brand" : "text-slate-600 hover:bg-slate-50",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      <CountBadge active={active} count={count} />
    </button>
  );
}
