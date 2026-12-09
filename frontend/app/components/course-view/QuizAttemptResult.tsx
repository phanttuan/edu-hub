"use client";

import QuestionContent from "@/components/content/QuestionContent";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Award,
  Check,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  EyeOff,
  ListChecks,
  Loader2,
  Play,
  Timer,
  X,
  XCircle,
  Lightbulb,
} from "lucide-react";
import type { AttemptResultDto, AttemptWindowDto } from "@/lib/types/quiz";
import { fetchMyQuizAttempts, fetchQuizAttemptResult, formatQuizApiError, startQuizAttempt } from "@/lib/api/quiz-api";
import { toast } from "@/components/ui/Toast";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import { formatScore } from "@/lib/format-number";
import { formatDateAndTime } from "@/lib/format-date";
import { attemptDuration, scoreRatio } from "@/lib/quiz-utils";
import { translate, useI18n } from "@/lib/i18n";
import CourseShell, { coursePathOf, useCourseContent, type CourseRole } from "./CourseShell";
import CourseHero, { HeroButton, type HeroStat } from "./CourseHero";
import { Card } from "./shared";

const QUESTIONS_PER_PAGE = 10;

interface QuizAttemptResultProps {
  courseId: string;
  quizId: string;
  attemptId: string;
  role: CourseRole;
  backHref: string;
}

export default function QuizAttemptResult({ courseId, quizId, attemptId, role, backHref }: QuizAttemptResultProps) {
  const { t } = useI18n();
  const coursePath = coursePathOf(role, courseId);
  const quizPath = `${coursePath}/quizzes/${quizId}`;
  const { course } = useCourseContent(courseId);
  const [result, setResult] = useState<AttemptResultDto | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [page, setPage] = useState(1);
  const questionCount = result?.questions.length ?? 0;
  const pageCount = Math.max(1, Math.ceil(questionCount / QUESTIONS_PER_PAGE));
  const currentPage = Math.min(page, pageCount);
  const pageQuestions = result?.questions.slice((currentPage - 1) * QUESTIONS_PER_PAGE, currentPage * QUESTIONS_PER_PAGE) ?? [];
  const goToPage = (p: number) => {
    setPage(Math.min(Math.max(1, p), pageCount));
    window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const jumpTo = (id: string, idx: number) => {
    const target = Math.floor(idx / QUESTIONS_PER_PAGE) + 1;
    const scroll = () => document.getElementById(`q-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
    if (target !== currentPage) {
      setPage(target);
      window.setTimeout(scroll, 50);
    } else scroll();
  };
  const [window_, setWindow] = useState<AttemptWindowDto | null>(null);
  const [maxAttempts, setMaxAttempts] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const router = useRouter();
  const confirm = useConfirm();

  useEffect(() => {
    let active = true;
    fetchQuizAttemptResult(courseId, quizId, attemptId)
      .then((r) => active && setResult(r))
      .catch((err) => {
        if (!active) return;
        setForbidden(isForbiddenError(err));
        setError(formatQuizApiError(err, translate("quizResult.loadFailed")));
      });
    if (role === "STUDENT") {
      fetchMyQuizAttempts(courseId, quizId)
        .then((m) => {
          if (!active) return;
          setWindow(m.window);
          setMaxAttempts(m.window.maxAttempts ?? m.window.attemptsUsed + m.window.attemptsLeft);
        })
        .catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [courseId, quizId, attemptId, role]);

  const handleRetry = async () => {
    if (!window_) return;
    const ok = await confirm({
      title: t("quizResult.retryConfirmTitle"),
      message: (
        <>
          {t("quizResult.retryAttemptLine", {
            num: window_.attemptsUsed + 1,
            max: maxAttempts ? `/${maxAttempts}` : "",
          })}
          <br />
          {t("quizResult.retryGradingNote")}
        </>
      ),
      confirmText: t("quizResult.startBtn"),
      tone: "primary",
    });
    if (!ok) return;
    setStarting(true);
    try {
      const attempt = await startQuizAttempt(courseId, quizId);
      router.push(`${quizPath}/attempts/${attempt.id}`);
    } catch (err) {
      toast.error(t("quizResult.retryFailedToast"), formatQuizApiError(err, t("quizResult.reloadHint")));
    } finally {
      setStarting(false);
    }
  };

  const ratio = result ? scoreRatio(result.totalScore, result.totalMaxScore) : null;
  const tone = ratio === null ? "slate" : ratio >= 0.8 ? "emerald" : ratio >= 0.5 ? "amber" : "red";
  const toneText = { slate: "text-slate-700", emerald: "text-emerald-700", amber: "text-amber-700", red: "text-red-600" }[tone];
  const toneBar = { slate: "bg-slate-400", emerald: "bg-emerald-500", amber: "bg-amber-500", red: "bg-red-500" }[tone];

  const revealed = Boolean(result?.answersRevealed);
  const showQuestions = (result?.questions.length ?? 0) > 0;
  const pendingText =
    result?.answerReview === "AFTER_CLOSE"
      ? t("quizResult.pendingAfterClose")
      : t("quizResult.pendingAfterExhausted");

  const heroStats: HeroStat[] = result
    ? [
        { dot: "sky", label: t("quizResult.statAttempt", { num: result.attemptNumber }) },
        { dot: "amber", label: t("quizResult.statSubmittedAt", { date: formatDateAndTime(result.submittedAt) }) },
        { dot: "violet", label: t("quizResult.statDuration", { duration: attemptDuration(result) }) },
        { icon: Award, highlight: true, label: t("quizResult.statScore", { score: formatScore(result.totalScore), max: formatScore(result.totalMaxScore) }) },
      ]
    : [];

  const titleText = result?.student
    ? t("quizResult.studentAttemptTitle", { name: result.student.fullName })
    : t("quizResult.myResultTitle");

  return (
    <CourseShell course={course} role={role} backHref={backHref} pageTitle={titleText}>
      <div className="mx-auto max-w-[1440px] px-4 pt-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: CheckSquare,
            primary: course?.name ?? t("quizResult.fallbackCourse"),
            primaryHref: coursePath,
            secondary: result?.quizTitle || t("quizResult.fallbackQuiz"),
            secondaryHref: quizPath,
          }}
          title={titleText}
          stats={heroStats}
          brandTag={t("quizResult.brandResult")}
          status={{
            caption: t("quizResult.statusCaption"),
            label: result
              ? revealed
                ? t("quizResult.statusRevealed", { correct: result.correctCount ?? 0, total: result.questionCount })
                : t("quizResult.statusSubmitted")
              : "—",
            tone: "sky",
          }}
          actions={
            <HeroButton href={quizPath}>
              <ArrowLeft className="h-4 w-4" /> {role === "TEACHER" ? t("quizResult.backToResultsTable") : t("quizResult.backToQuiz")}
            </HeroButton>
          }
        />
      </div>

      <main className="page-enter mx-auto max-w-[1440px] px-4 py-5 sm:px-6 lg:px-8">
        {error && forbidden ? (
          <AccessDenied variant="inline" message={error} backHref={quizPath} backLabel={t("quizResult.backToQuiz")} />
        ) : error ? (
          <div role="alert" className="rounded-xl border border-danger/30 bg-danger-soft p-6 text-danger">{error}</div>
        ) : !result ? (
          <div className="grid place-items-center rounded-2xl bg-white py-20">
            <Loader2 className="h-6 w-6 animate-spin text-brand" />
          </div>
        ) : (
          <div className={`grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px] ${showQuestions ? "items-start" : "lg:items-stretch"}`}>
            <div className={`min-w-0 space-y-4 ${showQuestions ? "" : "h-full"}`}>
              {!revealed && showQuestions && (
                <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3 text-[13.5px] text-slate-600 shadow-xs">
                  <EyeOff className="mt-0.5 h-4.5 w-4.5 shrink-0 text-slate-400" />
                  <span>
                    {t("quizResult.responseOnlyBanner")}{" "}
                    {result.answersPending ? pendingText : t("quizResult.answersNeverNote")}
                  </span>
                </div>
              )}
              {!showQuestions && (
                <div className="flex h-full min-h-[320px] flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-12 text-center shadow-xs">
                  <div className="grid h-14 w-14 place-items-center rounded-2xl bg-slate-100 text-slate-500">
                    <EyeOff className="h-7 w-7" />
                  </div>
                  <p className="mt-4 text-[16px] font-bold text-slate-900">
                    {result.answersPending ? t("quizResult.answersPendingTitle") : t("quizResult.detailsHiddenTitle")}
                  </p>
                  <p className="mt-1 max-w-md text-[13.5px] text-slate-500">
                    {result.answersPending ? pendingText : t("quizResult.scoreOnlyNote")}
                  </p>
                </div>
              )}
              {pageQuestions.map((q, offset) => {
                const idx = (currentPage - 1) * QUESTIONS_PER_PAGE + offset;
                const correctSet = new Set(q.correctChoiceIds ?? []);
                const selected = new Set(q.selectedChoiceIds);
                const frame = !revealed ? "border-slate-200" : q.isCorrect ? "border-emerald-200" : "border-red-200";
                const head = !revealed
                  ? "border-slate-100"
                  : q.isCorrect
                    ? "border-emerald-100 bg-emerald-50/50"
                    : "border-red-100 bg-red-50/50";
                const badge = !revealed ? "bg-brand" : q.isCorrect ? "bg-emerald-500" : "bg-red-500";
                return (
                  <section key={q.id} id={`q-${q.id}`} className={`overflow-hidden rounded-2xl border bg-white shadow-xs ${frame}`}>
                    <div className={`flex items-start gap-3 border-b px-5 py-3.5 ${head}`}>
                      <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[13px] font-bold text-white ${badge}`}>
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <QuestionContent content={q.snapshot.content} className="text-[15px] font-semibold leading-relaxed text-slate-900" />
                        <p className="mt-1 text-[12px] text-slate-500">
                          {q.snapshot.questionType === "MULTIPLE" ? t("quizResult.multiChoice") : t("quizResult.singleChoice")}
                          {q.dropped && t("quizResult.droppedSuffix")}
                          {!q.dropped && q.creditAll && t("quizResult.creditAllSuffix")}
                        </p>
                      </div>
                      {revealed && (
                        <span
                          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold ${q.isCorrect ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}`}
                        >
                          {q.isCorrect ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                          {q.isCorrect ? t("quizResult.correctWord") : t("quizResult.wrongWord")} · {formatScore(q.awardedScore)}/{formatScore(q.maxScore)}
                        </span>
                      )}
                    </div>
                    <div className="space-y-2 px-5 py-4">
                      {q.snapshot.choices.map((c, cIdx) => {
                        const isSelected = selected.has(c.id);
                        const isCorrect = revealed ? correctSet.has(c.id) : null;
                        const cls =
                          isCorrect === true
                            ? "border-emerald-300 bg-emerald-50"
                            : isSelected && isCorrect === false
                              ? "border-red-300 bg-red-50"
                              : isSelected
                                ? "border-brand bg-blue-50/60"
                                : "border-slate-200";
                        return (
                          <div key={c.id} className={`flex items-start gap-3 rounded-xl border px-4 py-2.5 ${cls}`}>
                            <span className="w-5 shrink-0 text-[13px] font-semibold text-slate-500">{String.fromCharCode(65 + cIdx)}.</span>
                            <span className="min-w-0 flex-1 whitespace-pre-wrap text-[14px] text-slate-800">{c.content}</span>
                            <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] font-semibold">
                              {isSelected && <span className="rounded-md bg-white/80 px-1.5 py-0.5 text-brand ring-1 ring-blue-200">{role === "TEACHER" ? t("quizResult.studentChoiceBadge") : t("quizResult.yourChoiceBadge")}</span>}
                              {isCorrect === true && (
                                <span className="inline-flex items-center gap-0.5 text-emerald-700">
                                  <Check className="h-3.5 w-3.5" /> {t("quizResult.correctWord")}
                                </span>
                              )}
                              {isSelected && isCorrect === false && (
                                <span className="inline-flex items-center gap-0.5 text-red-600">
                                  <X className="h-3.5 w-3.5" /> {t("quizResult.wrongWord")}
                                </span>
                              )}
                            </span>
                          </div>
                        );
                      })}
                      {q.selectedChoiceIds.length === 0 && <p className="text-[12.5px] italic text-slate-500">{t("quizResult.unansweredNote")}</p>}
                      {revealed && q.explanation && (
                        <div className="flex gap-2.5 rounded-xl border border-amber-100 bg-amber-50/60 px-4 py-3">
                          <Lightbulb className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden />
                          <div className="min-w-0">
                            <p className="text-[12px] font-semibold text-amber-800">{t("quizResult.explanationHeading")}</p>
                            <p className="mt-0.5 whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-700">{q.explanation}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  </section>
                );
              })}

              {pageCount > 1 && (
                <div className="flex flex-wrap items-center justify-center gap-2.5 rounded-2xl border border-slate-200 bg-white px-6 py-4 shadow-xs">
                  <button
                    type="button"
                    disabled={currentPage <= 1}
                    onClick={() => goToPage(currentPage - 1)}
                    className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-[14px] font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    <ChevronLeft className="h-4 w-4" /> {t("quizResult.prevPageBtn")}
                  </button>
                  <span className="px-2 text-center text-[12.5px] font-medium text-slate-500">
                    {t("quizResult.pageSummary", {
                      page: currentPage,
                      pages: pageCount,
                      from: (currentPage - 1) * QUESTIONS_PER_PAGE + 1,
                      to: Math.min(currentPage * QUESTIONS_PER_PAGE, result.questions.length),
                      total: result.questions.length,
                    })}
                  </span>
                  <button
                    type="button"
                    disabled={currentPage >= pageCount}
                    onClick={() => goToPage(currentPage + 1)}
                    className="flex items-center gap-1.5 rounded-lg bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-xs hover:bg-brand-hover disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {t("quizResult.nextPageBtn")} <ChevronRight className="h-4 w-4" />
                  </button>
                </div>
              )}
            </div>

            <aside className={`space-y-4 ${showQuestions ? "lg:sticky lg:top-20 lg:self-start" : ""}`}>
              <Card title={t("quizResult.summaryCard")} icon={Award}>
                <div className="px-5 py-5 text-center">
                  <p className={`text-[40px] font-extrabold leading-none ${toneText}`}>
                    {formatScore(result.totalScore)}
                    <span className="text-[18px] font-semibold text-slate-500"> / {formatScore(result.totalMaxScore)}</span>
                  </p>
                  <div className="mx-auto mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full ${toneBar}`} style={{ width: `${(ratio ?? 0) * 100}%` }} />
                  </div>
                  <p className="mt-3 text-[13px] text-slate-600">
                    {revealed
                      ? t("quizResult.correctRatio", { correct: result.correctCount ?? 0, total: result.questionCount })
                      : t("quizResult.questionsCount", { count: result.questionCount })}
                    {ratio !== null && ` · ${Math.round(ratio * 100)}%`}
                  </p>
                </div>
                <dl className="divide-y divide-slate-100 border-t border-slate-100 text-[13px]">
                  <div className="flex justify-between gap-3 px-5 py-2.5">
                    <dt className="flex items-center gap-1.5 text-slate-500"><ListChecks className="h-3.5 w-3.5" /> {t("quizResult.rowAttempt")}</dt>
                    <dd className="font-semibold text-slate-800">{result.attemptNumber}</dd>
                  </div>
                  <div className="flex justify-between gap-3 px-5 py-2.5">
                    <dt className="flex items-center gap-1.5 text-slate-500"><Clock className="h-3.5 w-3.5" /> {t("quizResult.rowStartedAt")}</dt>
                    <dd className="font-semibold tabular-nums text-slate-800">{formatDateAndTime(result.startedAt)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 px-5 py-2.5">
                    <dt className="flex items-center gap-1.5 text-slate-500"><Clock className="h-3.5 w-3.5" /> {t("quizResult.rowSubmittedAt")}</dt>
                    <dd className="font-semibold tabular-nums text-slate-800">{formatDateAndTime(result.submittedAt)}</dd>
                  </div>
                  <div className="flex justify-between gap-3 px-5 py-2.5">
                    <dt className="flex items-center gap-1.5 text-slate-500"><Timer className="h-3.5 w-3.5" /> {t("quizResult.rowDuration")}</dt>
                    <dd className="font-semibold text-slate-800">{attemptDuration(result)}</dd>
                  </div>
                </dl>
                {revealed && (
                  <div className="border-t border-slate-100 px-5 py-4">
                    <div className="grid grid-cols-6 gap-1.5">
                      {result.questions.map((q, idx) => (
                        <button
                          key={q.id}
                          type="button"
                          onClick={() => jumpTo(q.id, idx)}
                          title={t("quizResult.jumpTitle", {
                            num: idx + 1,
                            state: q.isCorrect ? t("quizResult.correctWord") : t("quizResult.wrongWord"),
                          })}
                          className={`h-8 rounded-md text-[12px] font-semibold text-white transition ${
                            q.isCorrect ? "bg-emerald-500 hover:bg-emerald-600" : "bg-red-500 hover:bg-red-600"
                          }`}
                        >
                          {idx + 1}
                        </button>
                      ))}
                    </div>
                    <p className="mt-2.5 flex items-center justify-center gap-3 text-[11.5px] text-slate-500">
                      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" /> {t("quizResult.correctWord")}</span>
                      <span className="flex items-center gap-1"><span className="h-2.5 w-2.5 rounded-sm bg-red-500" /> {t("quizResult.wrongWord")}</span>
                    </p>
                  </div>
                )}
                {role === "STUDENT" && window_ && (
                  <div className="border-t border-slate-100 px-5 py-4">
                    {window_.canStart ? (
                      <>
                        <button
                          type="button"
                          disabled={starting}
                          onClick={handleRetry}
                          className="flex w-full items-center justify-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-[14px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
                        >
                          {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} {t("quizResult.retryQuizBtn")}
                        </button>
                        <p className="mt-2 text-center text-[12px] text-slate-500">
                          {t("quizResult.attemptsLeftNote", {
                            left: window_.attemptsLeft,
                            max: maxAttempts ? `/${maxAttempts}` : "",
                          })}
                        </p>
                      </>
                    ) : (
                      <p className="text-center text-[12.5px] text-slate-500">
                        {window_.reason === "NO_ATTEMPTS_LEFT" ? t("quizResult.noAttemptsLeft") : t("quizResult.cannotRetryNow")}
                      </p>
                    )}
                  </div>
                )}
              </Card>
              {result.student && (
                <Card title={t("quizResult.studentCard")} icon={CheckSquare}>
                  <div className="flex items-center gap-3 px-5 py-4">
                    {/* eslint-disable-next-line @next/next/no-img-element -- avatar từ Cloudinary / ảnh tĩnh */}
                    <img src={result.student.avatarUrl || "/images/student.webp"} alt="" className="h-10 w-10 rounded-full object-cover ring-1 ring-slate-200" />
                    <span className="min-w-0">
                      <span className="block truncate text-[14px] font-semibold text-slate-800">{result.student.fullName}</span>
                      <span className="block truncate text-[12px] text-slate-500">{result.student.email}</span>
                    </span>
                  </div>
                </Card>
              )}
            </aside>
          </div>
        )}
      </main>
    </CourseShell>
  );
}
