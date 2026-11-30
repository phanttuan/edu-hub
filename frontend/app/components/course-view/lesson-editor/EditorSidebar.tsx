"use client";

import { AlertCircle, Eye, EyeOff, FilePen, Lightbulb, Save } from "lucide-react";
import type { ChooserItem } from "@/lib/lesson-types";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { getTypeTips, type EditorActivityType, type SaveMode } from "./editor-shared";

export interface SidebarAction {
  label: string;
  mode: SaveMode;
  onClick: () => void;
  /** Nút phụ "Công bố" (biểu tượng mắt) thay cho "Lưu nháp" */
  publish?: boolean;
}

/** Khung bên phải trình soạn thảo: loại hoạt động, gợi ý soạn, nút lưu nhanh */
export default function EditorSidebar({
  typeInfo,
  type,
  note,
  primary,
  secondary,
  disabled = false,
  saving,
  submitError,
  draftNote,
}: {
  typeInfo?: ChooserItem;
  type?: EditorActivityType;
  /** Giải thích ngắn trạng thái lưu (đề đã công bố, học liệu đang ẩn…) */
  note: string;
  primary: SidebarAction;
  secondary?: SidebarAction;
  disabled?: boolean;
  saving: SaveMode | null;
  submitError: string;
  /** Ghi chú cuối (học liệu: "bản nháp chỉ giáo viên thấy") */
  draftNote?: string;
}) {
  const { t } = useI18n();
  return (
    <aside className="space-y-4 xl:sticky xl:top-20" aria-label={t("lessonEditor.sideSaveHeading")}>
      {typeInfo && (
        <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
          <div className="flex items-center gap-3">
            <div className={`grid h-12 w-12 shrink-0 place-items-center rounded-xl ${typeInfo.iconClass}`}>
              <typeInfo.icon className="h-6 w-6" aria-hidden />
            </div>
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">
                {typeInfo.category === "activity" ? t("lessonEditor.categoryActivity") : t("lessonEditor.categoryResource")}
              </p>
              <p className="text-[16px] font-bold text-slate-900">{typeInfo.label}</p>
            </div>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-slate-600">{typeInfo.summary}</p>
        </section>
      )}

      {type && (
        <section className="rounded-2xl border border-amber-200/80 bg-warning-soft/60 p-5">
          <p className="flex items-center gap-2 text-[13.5px] font-bold text-amber-900">
            <Lightbulb className="h-4 w-4" aria-hidden /> {t("lessonEditor.tipsHeading")}
          </p>
          <ul className="mt-2.5 space-y-2">
            {getTypeTips(t, type).map((tip) => (
              <li key={tip} className="flex gap-2 text-[12.5px] leading-relaxed text-amber-900/90">
                <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden />
                {tip}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2.5 rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
        <p className="text-[13.5px] font-bold text-slate-800">{t("lessonEditor.sideSaveHeading")}</p>
        <p className="text-[12.5px] text-slate-600">{note}</p>
        <Button
          className="w-full rounded-xl"
          size="lg"
          icon={Save}
          disabled={!!saving || disabled}
          loading={saving === primary.mode}
          onClick={primary.onClick}
        >
          {primary.label}
        </Button>
        {secondary && (
          <Button
            variant="secondary"
            className="w-full rounded-xl"
            size="lg"
            icon={secondary.publish ? Eye : FilePen}
            disabled={!!saving || disabled}
            loading={saving === secondary.mode}
            onClick={secondary.onClick}
          >
            {secondary.label}
          </Button>
        )}
        {draftNote && (
          <p className="flex items-start gap-1.5 text-[12px] leading-relaxed text-slate-600">
            <EyeOff className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
            {draftNote}
          </p>
        )}
        {submitError && (
          <p className="flex items-start gap-1.5 rounded-lg bg-danger-soft px-3 py-2 text-[12.5px] font-medium text-red-700">
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {submitError}
          </p>
        )}
      </section>
    </aside>
  );
}
