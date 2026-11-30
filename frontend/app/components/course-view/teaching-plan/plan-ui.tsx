import { useI18n, type TranslateFn } from "@/lib/i18n";
import type { LessonTypeKey } from "@/lib/types/learning-content";
import type { TeachingPlanItem } from "@/lib/types/teaching-plan";

/** Lớp dùng chung của các ô / nút trong trang kế hoạch giảng dạy (màu theo token thiết kế) */
export const planControl =
  "mt-1.5 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-brand focus:ring-2 focus:ring-brand/20 disabled:bg-slate-50";
export const planButton =
  "inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-[13px] font-semibold text-slate-600 transition hover:bg-brand-soft hover:text-brand focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/40 disabled:cursor-not-allowed disabled:opacity-40";

export const LESSON_TYPE_KEYS: LessonTypeKey[] = ["PAGE", "FILE", "FOLDER", "URL", "LABEL"];

export function planKinds(t: TranslateFn): Record<TeachingPlanItem["kind"], string> {
  return {
    LESSON: t("teachingPlan.kindLesson"),
    ASSIGNMENT: t("teachingPlan.kindAssignment"),
    QUIZ: t("teachingPlan.kindQuiz"),
  };
}

/** Dấu * cho trường bắt buộc */
export function RequiredMark() {
  const { t } = useI18n();
  return (
    <span className="ml-1 text-danger" title={t("teachingPlan.requiredTitle")}>
      *
    </span>
  );
}
