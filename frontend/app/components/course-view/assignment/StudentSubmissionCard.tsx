"use client";

import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarClock, ClipboardList, Clock, EyeOff, Loader2, Lock, MessageSquareText, PencilLine, Send, ShieldCheck, Trash2 } from "lucide-react";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { MySubmissionResponse, SubmissionFileDto } from "@/lib/types/submission";
import { BLOCK_REASON_TEXT, formatDateTime, formatDateTimeLong, formatScore, timeRemainingLabel } from "@/lib/assignment-utils";
import { Button } from "@/components/ui";
import RichContent from "@/components/content/RichContent";
import { useI18n } from "@/lib/i18n";
import { StudentGradeHistoryButton } from "../ActivityGradeHistory";
import { Card, OnlineTextPreview, REMAIN_TONE, StateBadge, StatusRow, SubmissionFileRow } from "./assignment-ui";

/** Thẻ "Trạng thái bài nộp" của học viên + nút nộp / sửa / gỡ bài (tách từ AssignmentView — NC-C3) */
export default function StudentSubmissionCard({
  courseId,
  assignment,
  mine,
  remaining,
  submitHref,
  removing,
  onRemove,
  onPreviewFile,
}: {
  courseId: string;
  assignment: AssignmentDto;
  mine: MySubmissionResponse;
  remaining: ReturnType<typeof timeRemainingLabel> | null;
  submitHref: string;
  removing: boolean;
  onRemove: () => void;
  onPreviewFile: (f: SubmissionFileDto) => void;
}) {
  const { t } = useI18n();
  const router = useRouter();
  const submission = mine.submission;
  const grade = mine.grade;
  const { window } = mine;

  const actions = (() => {
    if (!window.canSubmit) {
      const reason = window.reason ? BLOCK_REASON_TEXT[window.reason] : t("assignmentView.cannotSubmitNow");
      const Icon = window.reason === "GRADED" ? ShieldCheck : Lock;
      return (
        <div className="flex items-start gap-3 rounded-xl border border-line bg-slate-50 px-4 py-3.5 text-[13.5px] text-slate-700">
          <Icon className="mt-0.5 h-4.5 w-4.5 shrink-0 text-slate-500" aria-hidden />
          <span>{reason}</span>
        </div>
      );
    }
    return (
      <div className="space-y-3">
        {window.wouldBeLate && (
          <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-warning-soft px-4 py-3 text-[13.5px] text-amber-900">
            <AlertTriangle className="mt-0.5 h-4.5 w-4.5 shrink-0 text-warning" aria-hidden />
            <span>{submission ? t("assignmentView.lateSubmitBannerEdit") : t("assignmentView.lateSubmitBannerNew")}</span>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          {submission ? (
            <>
              <Button size="lg" icon={PencilLine} onClick={() => router.push(submitHref)}>
                {t("assignmentView.editSubmissionBtn")}
              </Button>
              <button
                type="button"
                disabled={removing}
                aria-busy={removing || undefined}
                onClick={onRemove}
                className="inline-flex items-center gap-2 rounded-xl border border-red-200 bg-white px-5 py-2.5 text-[14px] font-semibold text-danger hover:bg-danger-soft disabled:opacity-60"
              >
                {removing ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Trash2 className="h-4 w-4" aria-hidden />}
                {t("assignmentView.removeSubmissionBtn")}
              </button>
            </>
          ) : (
            <Button size="lg" icon={Send} onClick={() => router.push(submitHref)}>
              {t("assignmentView.submitBtn")}
            </Button>
          )}
        </div>
        {submission && <p className="text-center text-[12.5px] text-muted">{t("assignmentView.editTimestampHint")}</p>}
      </div>
    );
  })();

  return (
    <Card title={t("assignmentView.submissionStatusCard")} icon={ClipboardList}>
      <div className="grid gap-3 border-b border-slate-100 bg-slate-50/80 px-5 py-4 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5">
          <p className="text-[11.5px] font-medium text-slate-500">{t("assignmentView.submissionStatusCard")}</p>
          <div className="mt-1">
            <StateBadge submission={submission} isPastDue={window.isPastDue} />
          </div>
        </div>
        <div className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5">
          <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-slate-500">
            <CalendarClock className="h-3.5 w-3.5 text-brand" aria-hidden /> {t("assignmentView.dueRow")}
          </p>
          <p className="mt-1 text-[13.5px] font-semibold text-slate-900">
            {formatDateTime(window.dueAt ?? assignment.dueAt)}
          </p>
        </div>
        <div
          className={`rounded-xl border px-3.5 py-2.5 ${
            remaining?.tone === "danger" && !submission
              ? "border-red-200 bg-danger-soft/60"
              : remaining?.tone === "warning" && !submission
                ? "border-amber-200 bg-warning-soft/60"
                : "border-slate-200/80 bg-white"
          }`}
        >
          <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-slate-500">
            <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden /> {t("assignmentView.timeRemainingRow")}
          </p>
          <p className={`mt-1 text-[13.5px] font-semibold ${remaining ? REMAIN_TONE[remaining.tone] : "text-slate-700"}`}>
            {remaining ? remaining.text : "—"}
          </p>
        </div>
      </div>
      <div className="divide-y divide-slate-100">
        <StatusRow label={t("assignmentView.submissionStatusCard")}>
          <StateBadge submission={submission} isPastDue={window.isPastDue} />
        </StatusRow>
        <StatusRow label={t("assignmentView.gradingStatusRow")}>
          {mine.gradeHidden ? (
            <span className="flex items-center gap-1.5 text-slate-600">
              <EyeOff className="h-4 w-4 text-slate-400" aria-hidden /> {t("assignmentView.gradesPendingNote")}
            </span>
          ) : grade ? (
            <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-sky-700">
                {t("assignmentView.gradedScoreText", { score: formatScore(grade.score), max: formatScore(assignment.maxScore) })}
              </span>
              <StudentGradeHistoryButton courseId={courseId} category="ASSIGNMENT" sourceId={assignment.id} />
            </span>
          ) : (
            <span className="text-slate-600">{t("assignmentView.ungradedText")}</span>
          )}
        </StatusRow>
        {grade && (
          <StatusRow label={t("assignmentView.teacherFeedbackRow")} highlight>
            {grade.feedback ? (
              <div className="rounded-xl border border-sky-200 bg-white px-4 py-3">
                <RichContent html={grade.feedback} className="rich-feedback !text-[13.5px]" />
                {grade.gradedAt && (
                  <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-slate-500">
                    <MessageSquareText className="h-3.5 w-3.5" aria-hidden /> {t("assignmentView.gradedAtPrefix", { date: formatDateTime(grade.gradedAt) })}
                  </p>
                )}
              </div>
            ) : (
              <span className="text-slate-500">{t("assignmentView.noFeedbackText")}</span>
            )}
          </StatusRow>
        )}
        <StatusRow label={t("assignmentView.dueRow")}>
          {formatDateTimeLong(window.dueAt ?? assignment.dueAt)}
          {(window.hasPersonalDeadline ?? assignment.hasPersonalDeadline) && (
            <span className="ml-2 rounded-md bg-sky-50 px-1.5 py-0.5 text-[11.5px] font-semibold text-sky-700">{t("assignmentView.statPersonalDue")}</span>
          )}
        </StatusRow>
        {assignment.allowLateSubmission && (window.cutoffAt ?? assignment.cutoffAt) && (
          <StatusRow label={t("assignmentView.lateCutoffRow")}>{formatDateTimeLong(window.cutoffAt ?? assignment.cutoffAt)}</StatusRow>
        )}
        <StatusRow label={t("assignmentView.timeRemainingRow")} highlight={remaining?.tone === "danger" && !submission}>
          {remaining && <span className={`font-semibold ${REMAIN_TONE[remaining.tone]}`}>{remaining.text}</span>}
        </StatusRow>
        <StatusRow label={t("assignmentView.lastModifiedRow")}>
          {submission ? (
            <span className="flex flex-wrap items-center gap-2">
              {formatDateTimeLong(submission.submittedAt)}
              {submission.isLate && (
                <span className="rounded-md bg-danger-soft px-1.5 py-0.5 text-[11.5px] font-semibold text-danger">{t("assignmentView.lateBadge")}</span>
              )}
            </span>
          ) : (
            "—"
          )}
        </StatusRow>
        {submission && submission.firstSubmittedAt && submission.firstSubmittedAt !== submission.submittedAt && (
          <StatusRow label={t("assignmentView.firstSubmittedRow")}>{formatDateTimeLong(submission.firstSubmittedAt)}</StatusRow>
        )}
        {(assignment.allowTextSubmission || submission?.content) && (
          <StatusRow label={t("assignmentView.textSubmissionRow")}>
            {submission?.content ? <OnlineTextPreview html={submission.content} /> : <span className="text-slate-500">{t("assignmentView.noneYet")}</span>}
          </StatusRow>
        )}
        {(assignment.allowFileSubmission || submission?.file) && (
          <StatusRow label={t("assignmentView.attachmentRow")}>
            {submission?.file ? (
              <SubmissionFileRow file={submission.file} onPreview={onPreviewFile} />
            ) : (
              <span className="text-slate-500">{t("assignmentView.noneYet")}</span>
            )}
          </StatusRow>
        )}
      </div>
      <div className="border-t border-slate-100 px-5 py-4">{actions}</div>
    </Card>
  );
}
