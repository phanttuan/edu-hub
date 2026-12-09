"use client";

import type { ReactNode } from "react";
import { Flag, Loader2, Save, Send, Timer } from "lucide-react";
import QuestionContent from "@/components/content/QuestionContent";
import { formatDateAndTime } from "@/lib/format-date";
import { formatScore } from "@/lib/format-number";
import { useI18n } from "@/lib/i18n";
import { formatCountdown } from "@/lib/quiz-utils";
import type { AttemptInProgressDto, AttemptQuestionDto } from "@/lib/types/quiz";

/** Một câu hỏi trong lúc làm bài: nội dung, đánh dấu xem lại, các phương án */
export function QuizRunnerQuestionCard({
  question: q,
  index,
  selected,
  flagged,
  onToggleFlag,
  onChoose,
}: {
  question: AttemptQuestionDto;
  index: number;
  selected: string[];
  flagged: boolean;
  onToggleFlag: (questionId: string) => void;
  onChoose: (question: AttemptQuestionDto, choiceId: string) => void;
}) {
  const { t } = useI18n();
  const multiple = q.snapshot.questionType === "MULTIPLE";
  const headingId = `q-${q.id}-heading`;
  return (
    <section
      id={`q-${q.id}`}
      aria-labelledby={headingId}
      className={`rounded-2xl border bg-white shadow-xs transition ${flagged ? "border-warning/40 ring-2 ring-warning-soft" : "border-slate-200/90"}`}
    >
      <div className={`flex items-start gap-3 border-b px-5 py-3.5 ${flagged ? "border-warning/20 bg-warning-soft/50" : "border-slate-100"}`}>
        <span id={headingId} className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-brand text-[13px] font-bold text-white">
          <span className="sr-only">{t("quizRunner.questionLabel", { num: index + 1 })}</span>
          <span aria-hidden>{index + 1}</span>
        </span>
        <div className="min-w-0 flex-1">
          <QuestionContent content={q.snapshot.content} className="text-[15px] font-semibold leading-relaxed text-slate-900" />
          <p className="mt-1 text-[12px] text-muted">
            {multiple
              ? t("quizRunner.selectAllCorrect", { score: formatScore(q.maxScore) })
              : t("quizRunner.selectOneCorrect", { score: formatScore(q.maxScore) })}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {selected.length > 0 && (
            <span className="rounded-md bg-success-soft px-2 py-0.5 text-[11.5px] font-semibold text-success">{t("quizRunner.answeredBadge")}</span>
          )}
          <button
            type="button"
            onClick={() => onToggleFlag(q.id)}
            aria-pressed={flagged}
            title={flagged ? t("quizRunner.unflagTitle") : t("quizRunner.flagTitle")}
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-[12px] font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-warning-soft ${
              flagged
                ? "border-warning/40 bg-amber-100 text-amber-800 hover:bg-amber-200"
                : "border-line bg-white text-slate-500 hover:border-warning/40 hover:text-amber-700"
            }`}
          >
            <Flag className={`h-3.5 w-3.5 ${flagged ? "fill-current" : ""}`} aria-hidden />
            {flagged ? t("quizRunner.flaggedBtn") : t("quizRunner.flagBtn")}
          </button>
        </div>
      </div>
      <fieldset className="space-y-2 px-5 py-4">
        <legend className="sr-only">{t("quizRunner.choicesLegend", { num: index + 1 })}</legend>
        {q.snapshot.choices.map((c, cIdx) => {
          const active = selected.includes(c.id);
          return (
            <label
              key={c.id}
              className={`flex cursor-pointer items-start gap-3 rounded-xl border px-4 py-3 transition has-[:focus-visible]:ring-4 has-[:focus-visible]:ring-brand-soft ${
                active ? "border-brand bg-brand-soft/60 ring-2 ring-brand-soft" : "border-line hover:border-slate-300 hover:bg-slate-50"
              }`}
            >
              <input
                type={multiple ? "checkbox" : "radio"}
                name={`q-${q.id}`}
                checked={active}
                onChange={() => onChoose(q, c.id)}
                onClick={() => {
                  if (!multiple && active) onChoose(q, c.id);
                }}
                className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-brand focus:ring-brand"
              />
              <span className="w-5 shrink-0 text-[13px] font-semibold text-slate-500">{String.fromCharCode(65 + cIdx)}.</span>
              <span className="min-w-0 flex-1 whitespace-pre-wrap text-[14px] text-slate-800">{c.content}</span>
            </label>
          );
        })}
      </fieldset>
    </section>
  );
}

/** Cột phải khi làm bài: đồng hồ, tiến độ, ô chuyển nhanh tới câu, trạng thái lưu, nút nộp */
export function QuizRunnerSidebar({
  attempt,
  remainMs,
  urgent,
  answers,
  flags,
  answeredCount,
  saveLabel,
  submitting,
  onJump,
  onSubmit,
}: {
  attempt: AttemptInProgressDto;
  remainMs: number;
  urgent: boolean;
  answers: Record<string, string[]>;
  flags: Set<string>;
  answeredCount: number;
  saveLabel: ReactNode;
  submitting: boolean;
  onJump: (questionId: string, index: number) => void;
  onSubmit: () => void;
}) {
  const { t } = useI18n();
  const total = attempt.questions.length;
  return (
    <aside className="space-y-4 xl:sticky xl:top-20 xl:self-start">
      <section className={`rounded-2xl border p-5 shadow-xs ${urgent ? "border-warning/30 bg-warning-soft" : "border-slate-200/90 bg-white"}`}>
        <p className="flex items-center gap-2 text-[13px] font-semibold text-slate-600">
          <Timer className="h-4 w-4 text-brand" aria-hidden /> {t("quizRunner.remainingCaption")}
        </p>
        <p className={`mt-1 font-mono text-[34px] font-extrabold tabular-nums leading-none ${urgent ? "text-amber-700" : "text-slate-900"}`}>
          {formatCountdown(remainMs)}
        </p>
        <p className="mt-2 text-[12px] text-muted">{t("quizRunner.deadlinePrefix", { date: formatDateAndTime(attempt.deadlineAt) })}</p>
      </section>

      <section className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-xs">
        <div className="flex items-center justify-between">
          <p className="text-[13px] font-semibold text-slate-600">{t("quizRunner.progressHeading")}</p>
          <p className="text-[13px] font-bold text-slate-800">
            {answeredCount}/{total}
          </p>
        </div>
        <div
          role="progressbar"
          aria-label={t("quizRunner.progressHeading")}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-valuenow={answeredCount}
          className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100"
        >
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${total ? (answeredCount / total) * 100 : 0}%` }} />
        </div>
        <nav aria-label={t("quizRunner.progressHeading")} className="mt-3 grid grid-cols-6 gap-1.5">
          {attempt.questions.map((q, idx) => {
            const done = (answers[q.id] ?? []).length > 0;
            const flagged = flags.has(q.id);
            const title = t("quizRunner.navButtonTitle", {
              num: idx + 1,
              done: done ? t("quizRunner.navDoneSuffix") : "",
              flagged: flagged ? t("quizRunner.navFlaggedSuffix") : "",
            });
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => onJump(q.id, idx)}
                title={title}
                aria-label={title}
                className={`relative h-8 rounded-md text-[12px] font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft ${
                  done ? "bg-brand text-white hover:bg-brand-hover" : "bg-slate-100 text-slate-600 hover:bg-slate-200"
                } ${flagged ? "ring-2 ring-amber-400 ring-offset-1" : ""}`}
              >
                {idx + 1}
                {flagged && (
                  <Flag className="absolute -right-1 -top-1 h-3.5 w-3.5 rounded-full bg-white fill-amber-500 p-0.5 text-amber-600 shadow-sm" aria-hidden />
                )}
              </button>
            );
          })}
        </nav>
        <p className="mt-3 flex items-center gap-1.5 text-[12px]" aria-live="polite">
          <Save className="h-3.5 w-3.5 text-slate-400" aria-hidden /> {saveLabel}
        </p>
      </section>

      <button
        type="button"
        disabled={submitting}
        onClick={onSubmit}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft disabled:opacity-60"
      >
        {submitting ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <Send className="h-4 w-4" aria-hidden />} {t("quizRunner.submitBtn")}
      </button>
    </aside>
  );
}
