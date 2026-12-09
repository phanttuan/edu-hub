"use client";

import { Award, CalendarClock, CalendarDays, Eye, Info, ListChecks, Repeat, Shuffle, Timer, Wrench } from "lucide-react";
import { formatDateAndTime } from "@/lib/format-date";
import { formatScore } from "@/lib/format-number";
import { useI18n } from "@/lib/i18n";
import { ATTEMPT_GRADING_LABEL, formatMinutes } from "@/lib/quiz-utils";
import { ANSWER_REVIEW_LABEL, type QuizDto, type QuizQuestionDto } from "@/lib/types/quiz";
import type { CourseRole } from "../CourseShell";
import { Card, InfoRow } from "../shared";

/** Viết hoa chữ đầu giá trị ghép từ các từ thường ("câu hỏi và đáp án" → "Câu hỏi và đáp án") */
const capitalizeFirst = (s: string, locale: string) => (s ? s.charAt(0).toLocaleUpperCase(locale) + s.slice(1) : s);

/** Cột phải trang đề: thông tin đề + (giáo viên) danh sách câu hỏi kèm nút chấm lại */
export default function QuizInfoAside({
  quiz,
  role,
  isArchived,
  onRegrade,
}: {
  quiz: QuizDto;
  role: CourseRole;
  isArchived: boolean;
  onRegrade: (question: QuizQuestionDto) => void;
}) {
  const { t, locale } = useI18n();
  return (
    <aside className="space-y-4 lg:sticky lg:top-20 lg:self-start">
      <Card title={t("quizView.quizInfoCard")} icon={Info}>
        <div className="py-2">
          <InfoRow icon={CalendarDays} label={t("quizView.infoOpenAt")} value={formatDateAndTime(quiz.openAt)} />
          <InfoRow icon={CalendarClock} label={t("quizView.infoCloseAt")} value={formatDateAndTime(quiz.dueAt)} />
          <InfoRow icon={Timer} label={t("quizView.infoDuration")} value={formatMinutes(quiz.durationMinutes)} />
          <InfoRow icon={Repeat} label={t("quizView.infoAttempts")} value={t("quizView.attemptsUnit", { count: quiz.maxAttempts })} />
          {quiz.maxAttempts > 1 && <InfoRow icon={Award} label={t("quizView.infoGrading")} value={ATTEMPT_GRADING_LABEL[quiz.attemptGrading]} />}
          <InfoRow
            icon={ListChecks}
            label={t("quizView.infoQuestions")}
            value={t("quizView.statQuestionsPoints", { count: quiz.questionCount, score: formatScore(quiz.totalMaxScore) })}
          />
          {role === "TEACHER" && (
            <InfoRow
              icon={Shuffle}
              label={t("quizView.infoShuffle")}
              value={
                quiz.shuffleQuestions || quiz.shuffleChoices
                  ? capitalizeFirst(
                      [quiz.shuffleQuestions && t("quizView.shuffleQuestionsWord"), quiz.shuffleChoices && t("quizView.shuffleChoicesWord")]
                        .filter(Boolean)
                        .join(t("quizView.andJoiner")),
                      locale,
                    )
                  : t("quizView.noWord")
              }
            />
          )}
          <InfoRow
            icon={Eye}
            label={t("quizView.infoAnswers")}
            value={
              quiz.answerReview && quiz.answerReview !== "NEVER" ? (
                <span className="text-success">
                  {t("quizView.showPrefix", { when: ANSWER_REVIEW_LABEL[quiz.answerReview].toLocaleLowerCase(locale) })}
                </span>
              ) : (
                t("quizView.hideAnswers")
              )
            }
          />
          <InfoRow
            icon={ListChecks}
            label={t("quizView.infoReview")}
            value={quiz.allowResponseReview ? t("quizView.allowResponseReviewText") : t("quizView.scoreOnlyText")}
          />
          <InfoRow
            icon={Award}
            label={t("quizView.infoGradebook")}
            value={quiz.scoringEnabled ? t("quizView.scoredInGradebook") : <span className="text-slate-600">{t("quizView.practiceOnly")}</span>}
          />
        </div>
      </Card>
      {role === "TEACHER" && quiz.questions && quiz.questions.length > 0 && (
        <Card title={t("quizView.questionsInQuizCard", { count: quiz.questions.length })} icon={ListChecks}>
          <ol className="max-h-[40vh] divide-y divide-slate-100 overflow-y-auto">
            {quiz.questions.map((q) => (
              <li key={q.id} className="flex gap-2.5 px-4 py-2.5 text-[13px]">
                <span className="w-5 shrink-0 text-right text-[11.5px] font-semibold text-slate-500">{q.orderIndex}</span>
                <span className="min-w-0 flex-1 truncate text-slate-700" title={q.questionSnapshot.content}>
                  {q.questionSnapshot.content}
                </span>
                <span className="shrink-0 text-[11.5px] font-semibold text-muted">
                  {Number(q.maxScore) === 0 ? t("quizView.droppedBadge") : t("quizView.pointsShort", { score: formatScore(q.maxScore) })}
                  {q.creditAll ? t("quizView.creditAllSuffix") : ""}
                </span>
                {quiz.status !== "DRAFT" && !isArchived && (
                  <button
                    type="button"
                    onClick={() => onRegrade(q)}
                    title={t("quizView.regradeBtnTitle")}
                    className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-brand-soft hover:text-brand focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
                  >
                    <Wrench className="h-3.5 w-3.5" aria-hidden />
                    <span className="sr-only">{t("quizView.regradeSrOnly", { index: q.orderIndex })}</span>
                  </button>
                )}
              </li>
            ))}
          </ol>
        </Card>
      )}
    </aside>
  );
}
