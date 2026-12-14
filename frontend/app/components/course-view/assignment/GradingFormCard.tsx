"use client";

import { useId, useState } from "react";
import { AlertCircle, Award, History, Loader2, MessageSquareText, RotateCcw, Save, SaveAll } from "lucide-react";
import type { SubmissionDto } from "@/lib/types/submission";
import { uploadContentAttachment, uploadContentImage } from "@/lib/api/learning-content-api";
import { formatDateTime, formatScore } from "@/lib/assignment-utils";
import RichContent from "@/components/content/RichContent";
import RichTextEditor from "@/components/editor/LazyRichTextEditor";
import { useI18n } from "@/lib/i18n";
import { Card } from "./assignment-ui";

export type GradingSaveMode = "save" | "next";

/** NC-C3: thẻ "Điểm & nhận xét" của trang chấm (quản trị viên chỉ xem) */
export default function GradingFormCard({
  courseId,
  submission,
  maxScore,
  readOnly,
  hasHistory,
  score,
  feedback,
  dirty,
  formError,
  saving,
  showSaveNext,
  onScoreChange,
  onFeedbackChange,
  onSave,
  onUngrade,
  onOpenHistory,
}: {
  courseId: string;
  submission: SubmissionDto;
  maxScore: number;
  readOnly: boolean;
  hasHistory: boolean;
  score: string;
  feedback: string;
  dirty: boolean;
  formError: string;
  saving: null | GradingSaveMode | "ungrade";
  showSaveNext: boolean;
  onScoreChange: (value: string) => void;
  onFeedbackChange: (html: string) => void;
  onSave: (mode: GradingSaveMode) => void;
  onUngrade: () => void;
  onOpenHistory: () => void;
}) {
  const { t } = useI18n();
  const ids = useId();
  const [uploading, setUploading] = useState(false);
  const graded = submission.status === "GRADED";

  return (
    <Card
      title={t("gradingView.gradeAndFeedbackCard")}
      icon={Award}
      aside={
        hasHistory && (
          <button
            type="button"
            onClick={onOpenHistory}
            className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-[12.5px] font-semibold text-brand transition hover:bg-brand-soft"
          >
            <History className="h-3.5 w-3.5" aria-hidden /> {t("gradingView.gradeHistoryBtn")}
          </button>
        )
      }
    >
      {readOnly ? (
        <div className="space-y-3 px-5 py-4">
          <p className="rounded-lg border border-blue-200 bg-brand-soft px-3 py-2 text-[12.5px] text-slate-700">{t("gradingView.adminReadOnlyNote")}</p>
          <div>
            <p className="text-[13px] font-semibold text-slate-700">{t("gradingView.scoreLabel")}</p>
            <p className="mt-1 text-[20px] font-bold text-slate-900">
              {graded && score !== "" ? score : t("gradingView.ungradedLabel")}
              <span className="ml-1 text-[15px] font-semibold text-muted">/ {formatScore(maxScore)}</span>
            </p>
          </div>
          {feedback && (
            <div>
              <p className="text-[13px] font-semibold text-slate-700">{t("gradingView.feedbackLabel")}</p>
              <RichContent html={feedback} className="rich-feedback mt-1 !text-[13.5px] text-slate-700" />
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4 px-5 py-4">
          <div>
            <label htmlFor={`${ids}-score`} className="text-[13px] font-semibold text-slate-700">
              {t("gradingView.scoreLabel")} <span className="text-danger" aria-hidden>*</span>
            </label>
            <div className="mt-1.5 flex items-center gap-2">
              <input
                id={`${ids}-score`}
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                max={maxScore}
                required
                value={score}
                onChange={(e) => onScoreChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    onSave("save");
                  }
                }}
                placeholder="0"
                aria-invalid={Boolean(formError) || undefined}
                aria-describedby={formError ? `${ids}-error` : undefined}
                className="h-11 w-32 rounded-lg border border-slate-300 px-3 text-[18px] font-bold text-slate-900 outline-none focus:border-brand focus:ring-4 focus:ring-brand-soft"
              />
              <span className="text-[15px] font-semibold text-muted">/ {formatScore(maxScore)}</span>
              <div className="ml-auto flex gap-1">
                {[1, 0.75, 0.5].map((ratio) => (
                  <button
                    key={ratio}
                    type="button"
                    onClick={() => onScoreChange(formatScore(maxScore * ratio))}
                    className="rounded-md border border-line px-2 py-1 text-[11.5px] font-semibold text-slate-600 hover:border-brand hover:text-brand"
                    title={t("gradingView.quickScoreTitle", { pct: Math.round(ratio * 100) })}
                  >
                    {formatScore(maxScore * ratio)}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div role="group" aria-labelledby={`${ids}-feedback`}>
            <p id={`${ids}-feedback`} className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-700">
              <MessageSquareText className="h-4 w-4 text-slate-400" aria-hidden /> {t("gradingView.feedbackLabel")}
            </p>
            <div className="mt-1.5">
              <RichTextEditor
                ariaLabel={t("gradingView.feedbackLabel")}
                value={feedback}
                onChange={onFeedbackChange}
                onUploadStateChange={setUploading}
                onUploadImage={(file, options) => uploadContentImage(courseId, file, options)}
                onUploadAttachment={(f) => uploadContentAttachment(courseId, f)}
                placeholder={t("gradingView.feedbackPlaceholder")}
                minHeight={260}
                compact
              />
            </div>
          </div>

          {formError && (
            <p
              id={`${ids}-error`}
              role="alert"
              className="flex items-center gap-1.5 rounded-lg border border-red-200 bg-danger-soft px-3 py-2 text-[12.5px] font-medium text-danger"
            >
              <AlertCircle className="h-4 w-4 shrink-0" aria-hidden /> {formError}
            </p>
          )}

          <div className="space-y-2 border-t border-slate-100 pt-4">
            <button
              type="button"
              disabled={!!saving || uploading}
              onClick={() => onSave("save")}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              {saving === "save" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}
              {graded ? t("gradingView.saveChangesBtn") : t("gradingView.saveGradeBtn")}
            </button>
            {showSaveNext && (
              <button
                type="button"
                disabled={!!saving || uploading}
                onClick={() => onSave("next")}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-brand/40 bg-brand-soft px-4 py-2.5 text-[14px] font-semibold text-brand hover:bg-blue-100 disabled:opacity-60"
              >
                {saving === "next" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <SaveAll className="h-4 w-4" aria-hidden />}
                {t("gradingView.saveAndNextBtn")}
              </button>
            )}
            {graded && (
              <button
                type="button"
                disabled={!!saving}
                onClick={onUngrade}
                className="flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2 text-[13px] font-semibold text-danger hover:bg-danger-soft disabled:opacity-60"
              >
                {saving === "ungrade" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <RotateCcw className="h-4 w-4" aria-hidden />}
                {t("gradingView.ungradeAllowResubmitBtn")}
              </button>
            )}
          </div>
          {submission.gradedAt && !dirty && (
            <p className="text-center text-[12px] text-slate-500">{t("gradingView.lastGradedAt", { date: formatDateTime(submission.gradedAt) })}</p>
          )}
        </div>
      )}
    </Card>
  );
}
