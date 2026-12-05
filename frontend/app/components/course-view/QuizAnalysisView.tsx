"use client";

import { useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, BarChart3, CircleCheck, RefreshCw, Sparkles, TriangleAlert, Users } from "lucide-react";
import { fetchQuizAnalysis, startQuizAdvice } from "@/lib/api/quiz-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { queryKeys } from "@/lib/query/keys";
import { formatNumber, formatPercent } from "@/lib/format-number";
import AccessDenied from "@/app/components/common/AccessDenied";
import { AiQuotaBadge } from "@/app/components/common/AiQuotaBadge";
import { Button } from "@/components/ui";
import { JobProgress } from "@/components/ui/JobProgress";
import { toast } from "@/components/ui/Toast";
import type { ItemAdvice, ItemFlag, QuizAnalysisDto } from "@/lib/types/quiz-analysis";
import { useI18n } from "@/lib/i18n";
import CourseShell, { useCourseContent } from "./CourseShell";
import CourseHero, { HeroButton } from "./CourseHero";
import { describeAiError } from "./ai-job/ai-errors";
import { aiJobStorageKey } from "./ai-job/ai-job-storage";
import { useStoredAiJob } from "./ai-job/use-stored-ai-job";
import QuizAnalysisQuestionRow, { getFlagMeta } from "./quiz/QuizAnalysisQuestionRow";
import { ReliabilityCard, ScoreDistributionChart } from "./quiz/QuizAnalysisStats";

export default function QuizAnalysisView({ courseId, quizId }: { courseId: string; quizId: string }) {
  const { t } = useI18n();
  const flagMeta = useMemo(() => getFlagMeta(t), [t]);
  const num = (value: number | null | undefined) => formatNumber(value, { maximumFractionDigits: 2 });

  const { course } = useCourseContent(courseId);
  const queryClient = useQueryClient();
  const analysisKey = queryKeys.quiz.analysis(quizId);
  const analysis = useQuery({
    queryKey: analysisKey,
    queryFn: () => fetchQuizAnalysis(courseId, quizId),
    placeholderData: keepPreviousData,
    retry: false,
  });
  const data = analysis.data ?? null;
  const loading = analysis.isPending;
  const error = analysis.error ? (analysis.error as Error).message || t("quizAnalysis.loadFailed") : "";
  const forbidden = isForbiddenError(analysis.error);

  const [onlyFlagged, setOnlyFlagged] = useState(true);
  const [starting, setStarting] = useState(false);
  const [adviceError, setAdviceError] = useState("");

  const quizHref = `/teacher/content/courses/${courseId}/quizzes/${quizId}`;

  /**
   * NC-A3 / NC-D1: lời khuyên AI chạy nền qua `useStoredAiJob` — nhớ jobId trong sessionStorage nên rời trang rồi quay lại
   * vẫn thấy tiến độ / nhận kết quả; hook tự làm mới số lượt AI sau mỗi lần chạy.
   */
  const advice = useStoredAiJob<ItemAdvice>(aiJobStorageKey("quiz-advice", courseId, quizId), {
    onSuccess: (result) => {
      queryClient.setQueryData<QuizAnalysisDto>(analysisKey, (current) => (current ? { ...current, advice: result } : current));
      void queryClient.invalidateQueries({ queryKey: analysisKey });
    },
    onFailure: ({ message, cancelled }) => {
      if (cancelled) toast.info(t("quizAnalysis.aiCancelled"));
      else toast.error(t("quizAnalysis.adviceFailed"), message);
    },
  });
  const advising = starting || advice.running;

  const askAdvice = async () => {
    setStarting(true);
    setAdviceError("");
    try {
      await advice.start(() => startQuizAdvice(courseId, quizId));
    } catch (err) {
      const info = describeAiError(err, t("quizAnalysis.adviceFailed"));
      if (info.kind === "quota") toast.error(t("quizAnalysis.aiQuotaTitle"), info.message);
      else if (info.kind === "conflict") toast.warning(t("quizAnalysis.aiConflictTitle"), info.message);
      else if (info.kind !== "cancelled") setAdviceError(info.message);
    } finally {
      setStarting(false);
    }
  };

  const cancelAdvice = async () => {
    try {
      await advice.job.cancel();
    } catch (err) {
      toast.fromError(err, t("quizAnalysis.aiCancelFailed"));
    }
  };

  const adviceById = useMemo(() => new Map(data?.advice?.items.map((item) => [item.questionId, item.advice])), [data]);
  const average = useMemo(() => {
    const values = (data?.questions ?? []).flatMap((q) => (q.difficulty === null ? [] : [q.difficulty]));
    return values.length ? values.reduce((sum, v) => sum + v, 0) / values.length : null;
  }, [data]);
  const showFlaggedOnly = onlyFlagged && (data?.flagged ?? 0) > 0;
  const visible = (data?.questions ?? []).filter((q) => !showFlaggedOnly || q.needsReview);

  return (
    <CourseShell
      course={course}
      courseId={courseId}
      role="TEACHER"
      backHref="/teacher/content/courses"
      pageTitle={data ? t("quizAnalysis.pageTitleWithQuiz", { title: data.quiz.title }) : t("quizAnalysis.pageTitle")}
    >
      <main className="mx-auto max-w-[1440px] space-y-6 px-4 py-4 sm:px-6 lg:px-8">
        <CourseHero
          eyebrow={{
            icon: BarChart3,
            primary: course?.name ?? t("quizAnalysis.fallbackCourse"),
            primaryHref: `/teacher/content/courses/${courseId}`,
            secondary: data?.quiz.title ?? t("quizAnalysis.fallbackQuiz"),
            secondaryHref: quizHref,
          }}
          title={t("quizAnalysis.pageTitle")}
          brandTag={t("quizAnalysis.brandAnalysis")}
          stats={
            data
              ? [
                  { dot: "sky", label: t("quizAnalysis.statSubmittedCount", { count: data.attempts }) },
                  data.sufficient
                    ? {
                        dot: data.flagged ? "amber" : "emerald",
                        label: data.flagged ? t("quizAnalysis.statFlaggedCount", { count: data.flagged }) : t("quizAnalysis.statNoFlagged"),
                      }
                    : { dot: "slate", label: t("quizAnalysis.statInsufficient") },
                ]
              : []
          }
          actions={
            <HeroButton href={quizHref}>
              <ArrowLeft className="h-4 w-4" /> {t("quizAnalysis.backToQuiz")}
            </HeroButton>
          }
        />

        {loading && !data ? (
          <div className="space-y-4" aria-busy="true">
            <div className="grid gap-4 sm:grid-cols-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-[84px] animate-pulse rounded-2xl bg-white shadow-xs" />
              ))}
            </div>
            {[0, 1].map((i) => (
              <div key={i} className="h-[220px] animate-pulse rounded-2xl bg-white shadow-xs" />
            ))}
          </div>
        ) : error && forbidden ? (
          <AccessDenied variant="inline" message={error} backHref={quizHref} backLabel={t("quizAnalysis.backToQuiz")} />
        ) : error && !data ? (
          <div className="rounded-2xl border border-line bg-white px-6 py-14 text-center shadow-xs">
            <TriangleAlert className="mx-auto h-9 w-9 text-warning" aria-hidden />
            <p className="mt-3 text-[14px] font-semibold text-slate-700">{error}</p>
            <Button className="mt-4" icon={RefreshCw} loading={analysis.isFetching} onClick={() => void analysis.refetch()}>
              {t("common.retry")}
            </Button>
          </div>
        ) : data && !data.sufficient ? (
          <div className="rounded-2xl border border-line bg-white px-6 py-14 text-center shadow-xs">
            <Users className="mx-auto h-10 w-10 text-slate-400" aria-hidden />
            <p className="mt-3 text-[16px] font-bold text-slate-800">{t("quizAnalysis.insufficientTitle")}</p>
            <p className="mt-1 text-[13.5px] text-muted">
              {t("quizAnalysis.insufficientDesc", { min: data.minAttempts, current: data.attempts })}
            </p>
            <div
              role="progressbar"
              aria-label={t("quizAnalysis.insufficientProgress")}
              aria-valuemin={0}
              aria-valuemax={data.minAttempts}
              aria-valuenow={Math.min(data.attempts, data.minAttempts)}
              className="mx-auto mt-4 h-2 w-full max-w-[280px] overflow-hidden rounded-full bg-slate-100"
            >
              <div
                className="h-full rounded-full bg-brand transition-all"
                style={{ width: `${Math.min(100, (data.attempts / data.minAttempts) * 100)}%` }}
              />
            </div>
          </div>
        ) : data ? (
          <>
            <div className="grid gap-4 sm:grid-cols-3">
              <Tile label={t("quizAnalysis.tileSubmitted")} value={data.attempts} />
              <Tile label={t("quizAnalysis.tileAvgCorrect")} value={formatPercent(average)} />
              <Tile label={t("quizAnalysis.tileNeedsReview")} value={`${data.flagged}/${data.questionCount}`} tone={data.flagged ? "amber" : "emerald"} />
            </div>
            {data.scoreSummary && data.scoreSummary.count > 0 && (
              <div className="grid gap-4 sm:grid-cols-4">
                <Tile label={t("quizAnalysis.tileMeanScore", { max: num(data.scoreSummary.maxScore) })} value={num(data.scoreSummary.mean)} />
                <Tile label={t("quizAnalysis.tileMedian")} value={num(data.scoreSummary.median)} />
                <Tile label={t("quizAnalysis.tileStdev")} value={num(data.scoreSummary.stdev)} />
                <Tile label={t("quizAnalysis.tileMinMax")} value={`${num(data.scoreSummary.min)} – ${num(data.scoreSummary.max)}`} />
              </div>
            )}

            {(data.reliability || (data.scoreDistribution && data.scoreDistribution.length > 0)) && (
              <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
                {data.reliability && <ReliabilityCard reliability={data.reliability} />}
                {data.scoreDistribution && data.scoreDistribution.length > 0 && (
                  <div className={data.reliability ? "" : "lg:col-span-2"}>
                    <ScoreDistributionChart bins={data.scoreDistribution} />
                  </div>
                )}
              </div>
            )}

            {data.flagged > 0 && (
              <section className="rounded-2xl border border-line bg-white px-5 py-4 shadow-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-[14px] font-bold text-slate-900">
                      <Sparkles className="h-4 w-4 text-ai" aria-hidden /> {t("quizAnalysis.aiAdviceHeading")}
                      <AiQuotaBadge />
                    </p>
                    <p className="mt-0.5 text-[12.5px] text-muted">
                      {data.advice?.stale
                        ? t("quizAnalysis.aiStale")
                        : data.flagged > data.adviceLimit
                          ? t("quizAnalysis.aiLimited", { limit: data.adviceLimit })
                          : t("quizAnalysis.aiDefaultHint")}
                    </p>
                    {adviceError && !advising && (
                      <p role="alert" className="mt-1 text-[12.5px] font-medium text-danger">
                        {adviceError}
                      </p>
                    )}
                  </div>
                  {(!data.advice || data.advice.stale || advising) && (
                    <Button variant="ai" icon={Sparkles} loading={advising} onClick={askAdvice}>
                      {advising ? t("quizAnalysis.aiAnalyzingBtn") : data.advice ? t("quizAnalysis.aiRefreshBtn") : t("quizAnalysis.aiAskBtn")}
                    </Button>
                  )}
                </div>
                {advice.running && (
                  <JobProgress
                    className="mt-3"
                    status={advice.job.status ?? "PENDING"}
                    progress={advice.job.progress}
                    error={advice.job.error}
                    label={t("quizAnalysis.aiReading")}
                    onCancel={cancelAdvice}
                    cancelling={advice.job.cancelling}
                  />
                )}
              </section>
            )}

            <section className="rounded-2xl border border-line bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
                <h2 className="text-[16px] font-bold text-slate-900">{t("quizAnalysis.perQuestionHeading")}</h2>
                {data.flagged > 0 && (
                  <div className="flex rounded-lg bg-slate-100 p-1" role="group" aria-label={t("quizAnalysis.filterAria")}>
                    {[
                      { value: true, label: t("quizAnalysis.filterFlagged", { count: data.flagged }) },
                      { value: false, label: t("quizAnalysis.filterAll", { count: data.questionCount }) },
                    ].map((option) => (
                      <button
                        key={String(option.value)}
                        type="button"
                        onClick={() => setOnlyFlagged(option.value)}
                        aria-pressed={onlyFlagged === option.value}
                        className={`h-8 rounded-md px-3 text-[13px] font-semibold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft ${
                          onlyFlagged === option.value ? "bg-white text-brand shadow-xs" : "text-slate-500 hover:text-slate-800"
                        }`}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <details className="border-b border-slate-100 px-5 py-2.5 text-[12.5px] text-slate-600">
                <summary className="cursor-pointer font-medium text-brand">{t("quizAnalysis.guideSummary")}</summary>
                <ul className="mt-2 space-y-1 leading-relaxed">
                  <li><b>{t("quizAnalysis.guideDifficultyLabel")}</b>: {t("quizAnalysis.guideDifficultyDesc")}</li>
                  <li><b>{t("quizAnalysis.guideDiscLabel")}</b>: {t("quizAnalysis.guideDiscDesc")}</li>
                  <li><b>{t("quizAnalysis.guidePbLabel")}</b>: {t("quizAnalysis.guidePbDesc")}</li>
                  {(Object.keys(flagMeta) as ItemFlag[]).map((flag) => (
                    <li key={flag}><b>{flagMeta[flag].label}</b>: {flagMeta[flag].hint}.</li>
                  ))}
                </ul>
              </details>

              {data.flagged === 0 && (
                <p className="flex items-center gap-2 border-b border-slate-100 bg-success-soft px-5 py-3 text-[13px] font-medium text-success">
                  <CircleCheck className="h-4 w-4" aria-hidden /> {t("quizAnalysis.allNormalBanner")}
                </p>
              )}

              <ul className="divide-y divide-slate-100">
                {visible.map((stat) => (
                  <QuizAnalysisQuestionRow
                    key={stat.quizQuestionId}
                    stat={stat}
                    flagMeta={flagMeta}
                    t={t}
                    advice={stat.needsReview ? adviceById.get(stat.quizQuestionId) : undefined}
                    discriminationHint={t("quizAnalysis.discMinHint", { min: data.minAttemptsForDiscrimination })}
                  />
                ))}
              </ul>
            </section>
          </>
        ) : null}
      </main>
    </CourseShell>
  );
}

function Tile({ label, value, tone = "slate" }: { label: string; value: React.ReactNode; tone?: "slate" | "amber" | "emerald" }) {
  const color = tone === "amber" ? "text-warning" : tone === "emerald" ? "text-success" : "text-slate-900";
  return (
    <div className="rounded-2xl border border-line bg-white px-5 py-4 shadow-xs">
      <p className="text-[12.5px] font-medium text-muted">{label}</p>
      <p className={`mt-1 text-[26px] font-extrabold leading-none tracking-tight ${color}`}>{value}</p>
    </div>
  );
}
