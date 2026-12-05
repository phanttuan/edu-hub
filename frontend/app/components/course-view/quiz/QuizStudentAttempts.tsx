"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, CheckSquare, Clock, Eye, ListChecks, Loader2, Lock, Play, Timer, UserCog } from "lucide-react";
import { formatDateAndTime } from "@/lib/format-date";
import { formatScore } from "@/lib/format-number";
import { useI18n, type TranslateFn } from "@/lib/i18n";
import { ATTEMPT_BLOCK_TEXT, ATTEMPT_STATUS_LABEL, attemptDuration, formatCountdown, formatMinutes, scoreToneClass } from "@/lib/quiz-utils";
import type { AttemptSummaryDto, MyQuizAttemptsResponse, QuizDto } from "@/lib/types/quiz";
import { StudentAdjustedGradeNotice } from "../ActivityGradeHistory";
import { Badge, Card } from "../shared";

/** "1 giờ 5 phút", "3 phút 20 giây"… — thời gian còn lại trước khi đề đóng */
export function describeRemaining(ms: number, t: TranslateFn): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if (h > 0) return m ? t("quizView.remHoursMinutes", { h, m }) : t("quizView.remHours", { h });
  if (m > 0) return s ? t("quizView.remMinutesSeconds", { m, s }) : t("quizView.remMinutes", { m });
  return t("quizView.remSeconds", { s });
}

function Countdown({ deadlineAt, offsetMs }: { deadlineAt: string; offsetMs: number }) {
  const [now, setNow] = useState(() => Date.now() + offsetMs);
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now() + offsetMs), 1000);
    return () => window.clearInterval(id);
  }, [offsetMs]);
  const remain = new Date(deadlineAt).getTime() - now;
  return <span className="font-mono tabular-nums">{formatCountdown(remain)}</span>;
}

/** Biểu tượng trạng thái lượt làm — cùng bộ biểu tượng với bảng của giáo viên và trạng thái bài tập */
const ATTEMPT_STATUS_ICON = { IN_PROGRESS: Clock, SUBMITTED: CheckSquare, GRADED: CheckCircle2 } as const;

const primaryBtn =
  "inline-flex items-center gap-2 rounded-xl bg-brand px-6 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft disabled:opacity-60";

/** Học viên: bảng các lượt của tôi + nút bắt đầu / làm tiếp */
export default function QuizStudentAttempts({
  courseId,
  quizId,
  quiz,
  mine,
  offsetMs,
  starting,
  onStart,
  attemptHref,
  resultHref,
}: {
  courseId: string;
  quizId: string;
  quiz: QuizDto;
  mine: MyQuizAttemptsResponse;
  offsetMs: number;
  starting: boolean;
  onStart: () => void;
  attemptHref: (attemptId: string) => string;
  resultHref: (attemptId: string) => string;
}) {
  const { t } = useI18n();
  const router = useRouter();

  const renderAttemptRow = (a: AttemptSummaryDto) => {
    const st = ATTEMPT_STATUS_LABEL[a.status];
    const StatusIcon = ATTEMPT_STATUS_ICON[a.status];
    return (
      <tr key={a.id} className="align-middle">
        <td className="px-5 py-3 text-center font-semibold text-slate-800">{a.attemptNumber}</td>
        <td className="px-3 py-3 text-center">
          <Badge tone={st.tone} fixed>
            <StatusIcon className="h-3.5 w-3.5" aria-hidden /> {st.label}
          </Badge>
        </td>
        <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums text-slate-700">{formatDateAndTime(a.startedAt)}</td>
        <td className="whitespace-nowrap px-3 py-3 text-center tabular-nums text-slate-700">{a.submittedAt ? formatDateAndTime(a.submittedAt) : "—"}</td>
        <td className="px-3 py-3 text-center text-slate-700">{attemptDuration(a)}</td>
        <td className={`px-3 py-3 text-center font-bold ${scoreToneClass(a.totalScore, quiz.totalMaxScore)}`}>
          {a.totalScore !== null ? `${formatScore(a.totalScore)}/${formatScore(quiz.totalMaxScore)}` : "—"}
        </td>
        <td className="px-5 py-3 text-center">
          {a.status === "IN_PROGRESS" ? (
            <button
              type="button"
              onClick={() => router.push(attemptHref(a.id))}
              className="inline-flex h-9 w-[124px] items-center justify-center gap-1.5 rounded-lg bg-brand text-[12.5px] font-semibold text-white hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
            >
              <Play className="h-3.5 w-3.5" aria-hidden /> {t("quizView.continueBtn")}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => router.push(resultHref(a.id))}
              className="inline-flex h-9 w-[124px] items-center justify-center gap-1.5 rounded-lg border border-brand/40 bg-white text-[12.5px] font-semibold text-brand hover:bg-brand-soft focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
            >
              <Eye className="h-3.5 w-3.5" aria-hidden /> {t("quizView.viewResultBtn")}
            </button>
          )}
        </td>
      </tr>
    );
  };

  const renderActions = () => {
    const { window } = mine;
    if (window.inProgressAttemptId) {
      return (
        <div className="flex flex-col items-center gap-3">
          {mine.inProgressDeadlineAt && (
            <p className="flex items-center gap-2 rounded-xl border border-warning/30 bg-warning-soft px-4 py-2.5 text-[13.5px] text-amber-900">
              <Timer className="h-4 w-4 text-warning" aria-hidden />
              {t("quizView.inProgressBanner")} <Countdown deadlineAt={mine.inProgressDeadlineAt} offsetMs={offsetMs} />
            </p>
          )}
          <button type="button" disabled={starting} onClick={onStart} className={primaryBtn}>
            {starting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />} {t("quizView.continueAttemptBtn")}
          </button>
        </div>
      );
    }
    if (!window.canStart) {
      return (
        <div className="flex items-start justify-center gap-3 rounded-xl border border-line bg-slate-50 px-4 py-3.5 text-[13.5px] text-slate-700">
          <Lock className="mt-0.5 h-4.5 w-4.5 shrink-0 text-slate-500" aria-hidden />
          <span>{window.reason ? ATTEMPT_BLOCK_TEXT[window.reason] : t("quizView.cannotAttemptNow")}</span>
        </div>
      );
    }
    return (
      <div className="flex flex-col items-center gap-2">
        <button type="button" disabled={starting} onClick={onStart} className={primaryBtn}>
          {starting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Play className="h-4 w-4" aria-hidden />}
          {window.attemptsUsed > 0 ? t("quizView.retryBtn") : t("quizView.startAttemptBtn")}
        </button>
        <p className="text-[12.5px] text-muted">
          {t("quizView.attemptsRemainingLine", {
            left: window.attemptsLeft,
            max: window.maxAttempts ?? quiz.maxAttempts,
          })}
          {quiz.durationMinutes
            ? t("quizView.perAttemptSuffix", { duration: formatMinutes(quiz.durationMinutes + (mine.override?.extraMinutes ?? 0)) })
            : ""}
          {window.isPastDue ? "" : t("quizView.dueInlineSuffix", { date: formatDateAndTime(window.dueAt ?? quiz.dueAt) })}
        </p>
      </div>
    );
  };

  return (
    <Card title={t("quizView.myAttemptsCard")} icon={ListChecks}>
      {mine.attempts.length === 0 ? (
        <p className="px-5 py-8 text-center text-[13.5px] text-muted">{t("quizView.noAttemptsYet")}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-[13px]">
            <caption className="sr-only">{t("quizView.myAttemptsCard")}</caption>
            <thead className="bg-slate-50 text-[11.5px] uppercase tracking-wide text-muted">
              <tr>
                <th scope="col" className="px-5 py-2.5 text-center font-semibold">{t("quizView.colAttempt")}</th>
                <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colStatus")}</th>
                <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colStartedAt")}</th>
                <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colSubmittedAt")}</th>
                <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colDuration")}</th>
                <th scope="col" className="px-3 py-2.5 text-center font-semibold">{t("quizView.colScore")}</th>
                <th scope="col" className="px-5 py-2.5 text-center font-semibold">{t("quizView.colAction")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">{mine.attempts.map(renderAttemptRow)}</tbody>
          </table>
        </div>
      )}
      {mine.gradeOverridden && mine.gradeScore !== null && (
        <div className="border-t border-slate-100 px-5 py-4">
          <StudentAdjustedGradeNotice courseId={courseId} quizId={quizId} gradeScore={mine.gradeScore} maxScore={quiz.totalMaxScore} />
        </div>
      )}
      {mine.override && (
        <p className="flex items-start gap-2 border-t border-slate-100 bg-brand-soft/60 px-5 py-3 text-[13px] text-slate-700">
          <UserCog className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
          <span>
            {t("quizView.personalOverridePrefix")}{" "}
            {[
              mine.override.extraAttempts ? t("quizView.extraAttemptsItem", { count: mine.override.extraAttempts }) : null,
              mine.override.extraMinutes ? t("quizView.extraMinutesItem", { minutes: mine.override.extraMinutes }) : null,
              mine.override.dueAt ? t("quizView.personalDueItem", { date: formatDateAndTime(mine.override.dueAt) }) : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </span>
        </p>
      )}
      {mine.answerVisibility === "PENDING" && mine.attempts.length > 0 && (
        <p className="flex items-start gap-2 border-t border-slate-100 px-5 py-3 text-[13px] text-slate-600">
          <Eye className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden />
          {mine.answerReview === "AFTER_CLOSE" ? t("quizView.answersAfterClose") : t("quizView.answersAfterExhausted")}
        </p>
      )}
      <div className="border-t border-slate-100 px-5 py-4">{renderActions()}</div>
    </Card>
  );
}
