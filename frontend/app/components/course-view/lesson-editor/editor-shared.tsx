"use client";

import type { ReactNode } from "react";
import { AlertCircle, CheckSquare, ClipboardList, Eye, PencilLine } from "lucide-react";
import type { LessonTypeKey } from "@/lib/types/learning-content";
import type { AnswerReviewMode, QuestionTypeKey } from "@/lib/types/quiz";
import type { ChooserItem } from "@/lib/lesson-types";
import RichContent from "@/components/content/RichContent";
import { cn } from "@/components/ui";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";

/** Loại hoạt động trình soạn thảo xử lý: học liệu (theo LessonTypeKey) + bài tập + đề kiểm tra */
export type EditorActivityType = LessonTypeKey | "ASSIGNMENT" | "QUIZ";

/** Lưu theo chế độ: "course" = lưu & hiển thị (công bố), "draft" = lưu nháp */
export type SaveMode = "course" | "draft";

export type FieldErrors = Record<string, string>;

export const ASSIGNMENT_ITEM: ChooserItem = {
  key: "assign",
  type: null,
  category: "activity",
  get label() {
    return translate("lessonEditor.assignLabel");
  },
  get summary() {
    return translate("lessonEditor.assignSummary");
  },
  icon: ClipboardList,
  iconClass: "bg-pink-50 text-pink-600",
};

export const QUIZ_ITEM: ChooserItem = {
  key: "quiz",
  type: null,
  category: "activity",
  get label() {
    return translate("lessonEditor.quizLabel");
  },
  get summary() {
    return translate("lessonEditor.quizSummary");
  },
  icon: CheckSquare,
  iconClass: "bg-pink-50 text-pink-600",
};

export const ANSWER_REVIEW_MODES: AnswerReviewMode[] = ["NEVER", "AFTER_LAST_ATTEMPT", "AFTER_CLOSE"];

/** Câu hỏi đã chọn vào đề (ảnh chụp từ ngân hàng câu hỏi) */
export interface ChosenQuizQuestion {
  skill?: string;
  quizQuestionId?: string;
  questionId: string;
  content: string;
  questionType: QuestionTypeKey;
  choices: Array<{ content: string; isCorrect: boolean }>;
  maxScore: string;
}

/** ISO → giá trị ô `datetime-local` theo giờ máy */
export function toDatetimeLocalValue(iso?: string | null): string {
  const date = iso ? new Date(iso) : new Date();
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function defaultOpenAtLocal(): string {
  return toDatetimeLocalValue(new Date().toISOString());
}

/** Mặc định hạn nộp: 23:59 sau 7 ngày */
export function defaultDueAtLocal(): string {
  const due = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
  due.setHours(23, 59, 0, 0);
  return toDatetimeLocalValue(due.toISOString());
}

/** Làm tròn điểm tới 2 chữ số thập phân */
export const roundScore = (value: number) => Math.round(value * 100) / 100;

const TIP_KEYS: Record<EditorActivityType, string[]> = {
  PAGE: ["page1", "page2", "page3", "page4"],
  FILE: ["file1", "file2", "file3"],
  FOLDER: ["folder1", "folder2", "folder3"],
  URL: ["url1", "url2", "url3"],
  LABEL: ["label1", "label2", "label3"],
  ASSIGNMENT: ["assign1", "assign2", "assign3", "assign4", "assign5", "assign6"],
  QUIZ: ["quiz1", "quiz2", "quiz3", "quiz4", "quiz5"],
};

/** Gợi ý soạn nội dung theo loại hoạt động (khung bên phải) */
export function getTypeTips(t: TranslateFn, type: EditorActivityType): string[] {
  return (TIP_KEYS[type] ?? []).map((key) => t(`lessonEditor.tips.${key}` as Parameters<TranslateFn>[0]));
}

export const inputClass =
  "h-10 w-full rounded-lg border border-slate-300 px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/15 disabled:bg-slate-50 disabled:text-slate-500";

export const selectClass =
  "h-10 w-full max-w-sm rounded-lg border border-slate-300 bg-white px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/15 disabled:bg-slate-50";

/** Ô ngày giờ có viền đỏ khi lỗi */
export const dateInputClass = (hasError: boolean) =>
  cn(
    "mt-1.5 h-10 w-full rounded-lg border px-3 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/15 disabled:bg-slate-50 disabled:text-slate-500",
    hasError ? "border-red-400" : "border-slate-300",
  );

/** Nút chuyển Soạn thảo / Xem trước của ô nội dung */
export function ModeSwitch({ preview, onChange }: { preview: boolean; onChange: (preview: boolean) => void }) {
  const { t } = useI18n();
  return (
    <div className="mb-2 flex justify-end">
      <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5 text-[12.5px] font-semibold" role="group">
        {[
          { value: false, label: t("lessonEditor.modeEdit"), icon: PencilLine },
          { value: true, label: t("lessonEditor.modePreview"), icon: Eye },
        ].map((o) => (
          <button
            key={String(o.value)}
            type="button"
            aria-pressed={preview === o.value}
            onClick={() => onChange(o.value)}
            className={cn(
              "flex items-center gap-1.5 rounded-md px-3 py-1.5 transition",
              preview === o.value ? "bg-white text-brand shadow-xs" : "text-slate-600 hover:text-slate-800",
            )}
          >
            <o.icon className="h-3.5 w-3.5" aria-hidden />
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

export function PreviewBox({ html, minHeight }: { html: string; minHeight: number }) {
  const { t } = useI18n();
  return (
    <div className="rounded-xl border border-slate-300 bg-white px-6 py-5" style={{ minHeight }}>
      {html ? <RichContent html={html} /> : <p className="text-sm italic text-slate-500">{t("lessonEditor.emptyPreview")}</p>}
    </div>
  );
}

/** Dòng báo lỗi khi lưu (cuối form) */
export function SubmitError({ message }: { message: string }) {
  if (!message) return null;
  return (
    <p
      role="alert"
      className="mb-1 flex w-full items-center gap-1.5 rounded-lg border border-red-200 bg-danger-soft px-3 py-2 text-[13px] font-medium text-red-700"
    >
      <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {message}
    </p>
  );
}

/** Dải thông báo đầu form (đề đã công bố / đã đóng…) */
export function FormBanner({ tone, children }: { tone: "info" | "warning"; children: ReactNode }) {
  const Icon = tone === "info" ? Eye : AlertCircle;
  return (
    <div
      className={cn(
        "flex items-start gap-3 border-b px-6 py-3.5 text-[13.5px]",
        tone === "info" ? "border-sky-200 bg-sky-50 text-sky-900" : "border-amber-200 bg-warning-soft text-amber-900",
      )}
    >
      <Icon className={cn("mt-0.5 h-4.5 w-4.5 shrink-0", tone === "info" ? "text-sky-600" : "text-amber-600")} aria-hidden />
      <span>{children}</span>
    </div>
  );
}
