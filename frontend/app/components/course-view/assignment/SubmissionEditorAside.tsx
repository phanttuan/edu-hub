"use client";

import { CalendarClock, Lightbulb, Loader2, Save, Send } from "lucide-react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { SubmissionDto } from "@/lib/types/submission";
import { formatDateTime } from "@/lib/assignment-utils";
import { useI18n } from "@/lib/i18n";

/** Cột phải trang nộp bài: hạn nộp, lưu ý, nút nộp nhanh (tách từ SubmissionEditor — NC-C3) */
export default function SubmissionEditorAside({
  assignment,
  submission,
  saving,
  onSave,
}: {
  assignment: AssignmentDto;
  submission: SubmissionDto | null;
  saving: boolean;
  onSave: () => void;
}) {
  const { t } = useI18n();
  const isEdit = Boolean(submission);
  const tips = [
    t("submissionEditor.tipRichText"),
    t("submissionEditor.tipSingleZip"),
    t("submissionEditor.tipBlockedFiles"),
    t("submissionEditor.tipEditable"),
  ];
  return (
    <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
      <section className="rounded-2xl border border-line bg-white p-5 shadow-xs">
        <h2 className="flex items-center gap-2 text-[13.5px] font-bold text-slate-800">
          <CalendarClock className="h-4 w-4 text-brand" aria-hidden /> {t("submissionEditor.deadlineCard")}
        </h2>
        <dl className="mt-3 space-y-2 text-[13px]">
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{t("submissionEditor.dueLabel")}</dt>
            <dd className="font-semibold tabular-nums text-slate-800">{formatDateTime(assignment.dueAt)}</dd>
          </div>
          <div className="flex justify-between gap-3">
            <dt className="text-muted">{t("submissionEditor.lateLabel")}</dt>
            <dd className={`font-semibold ${assignment.allowLateSubmission ? "text-success" : "text-slate-800"}`}>
              {assignment.allowLateSubmission ? t("submissionEditor.allowed") : t("submissionEditor.disallowed")}
            </dd>
          </div>
          {submission && (
            <div className="flex justify-between gap-3">
              <dt className="text-muted">{t("submissionEditor.previousSubmitLabel")}</dt>
              <dd className="text-right font-semibold text-slate-800">
                {formatDateTime(submission.submittedAt)}
                {submission.isLate && <span className="ml-1 text-danger">{t("submissionEditor.lateParen")}</span>}
              </dd>
            </div>
          )}
        </dl>
      </section>

      <section className="rounded-2xl border border-amber-200/80 bg-warning-soft p-5">
        <h2 className="flex items-center gap-2 text-[13.5px] font-bold text-amber-900">
          <Lightbulb className="h-4 w-4" aria-hidden /> {t("submissionEditor.tipsCard")}
        </h2>
        <ul className="mt-2.5 space-y-2">
          {tips.map((tip) => (
            <li key={tip} className="flex gap-2 text-[12.5px] leading-relaxed text-amber-900/80">
              <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" aria-hidden />
              {tip}
            </li>
          ))}
        </ul>
      </section>

      <section className="space-y-2.5 rounded-2xl border border-line bg-white p-5 shadow-xs">
        <h2 className="text-[13.5px] font-bold text-slate-800">{isEdit ? t("submissionEditor.sideEditHeading") : t("submissionEditor.submitBtn")}</h2>
        <p className="text-[12.5px] text-muted">{isEdit ? t("submissionEditor.sideEditDesc") : t("submissionEditor.sideNewDesc")}</p>
        <button
          type="button"
          disabled={saving}
          onClick={onSave}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : isEdit ? <Save className="h-4 w-4" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />}
          {isEdit ? t("submissionEditor.saveSubmissionBtn") : t("submissionEditor.submitBtn")}
        </button>
      </section>
    </aside>
  );
}
