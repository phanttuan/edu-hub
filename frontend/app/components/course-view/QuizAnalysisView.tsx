"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, BarChart3, Check, CircleCheck, Loader2, RefreshCw, Sparkles, TriangleAlert, Users } from "lucide-react";
import { fetchQuizAnalysis, requestQuizAdvice } from "@/lib/api/quiz-api";
import { isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import type { ItemFlag, ItemStat, QuizAnalysisDto } from "@/lib/types/quiz-analysis";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";
import CourseShell, { useCourseContent } from "./CourseShell";
import CourseHero, { HeroButton } from "./CourseHero";

function getFlagMeta(t: TranslateFn): Record<ItemFlag, { label: string; hint: string; tone: string }> {
  return {
    TOO_HARD: { label: t("quizAnalysis.flagTooHardLabel"), hint: t("quizAnalysis.flagTooHardHint"), tone: "bg-rose-50 text-rose-700 ring-rose-200" },
    TOO_EASY: { label: t("quizAnalysis.flagTooEasyLabel"), hint: t("quizAnalysis.flagTooEasyHint"), tone: "bg-slate-50 text-slate-600 ring-slate-200" },
    NEGATIVE_DISCRIMINATION: {
      label: t("quizAnalysis.flagNegDiscLabel"),
      hint: t("quizAnalysis.flagNegDiscHint"),
      tone: "bg-rose-50 text-rose-700 ring-rose-200",
    },
    LOW_DISCRIMINATION: {
      label: t("quizAnalysis.flagLowDiscLabel"),
      hint: t("quizAnalysis.flagLowDiscHint"),
      tone: "bg-amber-50 text-amber-700 ring-amber-200",
    },
    STRONG_DISTRACTOR: {
      label: t("quizAnalysis.flagDistractorLabel"),
      hint: t("quizAnalysis.flagDistractorHint"),
      tone: "bg-amber-50 text-amber-700 ring-amber-200",
    },
  };
}

const percent = (value: number | null) => (value === null ? "—" : `${Math.round(value * 100)}%`);

function difficultyTone(value: number | null) {
  if (value === null) return "bg-slate-300";
  if (value < 0.3) return "bg-rose-500";
  if (value > 0.9) return "bg-sky-500";
  return "bg-emerald-500";
}

export default function QuizAnalysisView({ courseId, quizId }: { courseId: string; quizId: string }) {
  const { t, intlLocale } = useI18n();
  const flagMeta = useMemo(() => getFlagMeta(t), [t]);
  const num = useCallback(
    (value: number | null | undefined) => {
      if (value === null || value === undefined) return "—";
      return value.toLocaleString(intlLocale, { maximumFractionDigits: 2 });
    },
    [intlLocale],
  );
  const decimal = useCallback(
    (value: number) => value.toLocaleString(intlLocale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    [intlLocale],
  );

  const { course } = useCourseContent(courseId);
  const [data, setData] = useState<QuizAnalysisDto | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [onlyFlagged, setOnlyFlagged] = useState(true);
  const [advising, setAdvising] = useState(false);
  const [slow, setSlow] = useState(false);
  const [adviceError, setAdviceError] = useState("");

  const quizHref = `/teacher/content/courses/${courseId}/quizzes/${quizId}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      setData(await fetchQuizAnalysis(courseId, quizId));
    } catch (err) {
      setForbidden(isForbiddenError(err));
      setError((err as Error)?.message || translate("quizAnalysis.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [courseId, quizId]);

  useEffect(() => {
    void Promise.resolve().then(load);
  }, [load]);

  useEffect(() => {
    if (!advising) return;
    const timer = window.setTimeout(() => setSlow(true), 7000);
    return () => {
      window.clearTimeout(timer);
      setSlow(false);
    };
  }, [advising]);

  const askAdvice = async () => {
    setAdvising(true);
    setAdviceError("");
    try {
      const advice = await requestQuizAdvice(courseId, quizId);
      setData((current) => (current ? { ...current, advice } : current));
    } catch (err) {
      setAdviceError((err as Error)?.message || translate("quizAnalysis.adviceFailed"));
    } finally {
      setAdvising(false);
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
        ) : error ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-xs">
            <TriangleAlert className="mx-auto h-9 w-9 text-amber-500" />
            <p className="mt-3 text-[14px] font-semibold text-slate-700">{error}</p>
            <button
              type="button"
              onClick={load}
              className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-[13.5px] font-semibold text-white hover:bg-brand-hover"
            >
              <RefreshCw className="h-4 w-4" /> {t("common.retry")}
            </button>
          </div>
        ) : data && !data.sufficient ? (
          <div className="rounded-2xl border border-slate-200 bg-white px-6 py-14 text-center shadow-xs">
            <Users className="mx-auto h-10 w-10 text-slate-400" />
            <p className="mt-3 text-[16px] font-bold text-slate-800">{t("quizAnalysis.insufficientTitle")}</p>
            <p className="mt-1 text-[13.5px] text-slate-500">
              {t("quizAnalysis.insufficientDesc", { min: data.minAttempts, current: data.attempts })}
            </p>
            <div className="mx-auto mt-4 h-2 w-full max-w-[280px] overflow-hidden rounded-full bg-slate-100">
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
              <Tile label={t("quizAnalysis.tileAvgCorrect")} value={percent(average)} />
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

            {data.flagged > 0 && (
              <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs">
                <div className="min-w-0">
                  <p className="flex items-center gap-2 text-[14px] font-bold text-slate-900">
                    <Sparkles className="h-4 w-4 text-brand" aria-hidden /> {t("quizAnalysis.aiAdviceHeading")}
                  </p>
                  <p className="mt-0.5 text-[12.5px] text-slate-500" role="status">
                    {advising
                      ? slow
                        ? t("quizAnalysis.aiSlow")
                        : t("quizAnalysis.aiReading")
                      : data.advice?.stale
                        ? t("quizAnalysis.aiStale")
                        : data.flagged > data.adviceLimit
                          ? t("quizAnalysis.aiLimited", { limit: data.adviceLimit })
                          : t("quizAnalysis.aiDefaultHint")}
                  </p>
                  {adviceError && !advising && <p role="alert" className="mt-1 text-[12.5px] font-medium text-rose-600">{adviceError}</p>}
                </div>
                {(!data.advice || data.advice.stale || advising) && (
                  <button
                    type="button"
                    onClick={askAdvice}
                    disabled={advising}
                    className="flex h-10 shrink-0 items-center gap-2 rounded-lg bg-brand text-white hover:bg-brand-hover px-4 text-[13.5px] font-semibold shadow-xs transition disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    {advising ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    {advising ? t("quizAnalysis.aiAnalyzingBtn") : data.advice ? t("quizAnalysis.aiRefreshBtn") : t("quizAnalysis.aiAskBtn")}
                  </button>
                )}
              </section>
            )}

            <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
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
                        className={`h-8 rounded-md px-3 text-[13px] font-semibold transition ${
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
                  {(Object.keys(flagMeta) as ItemFlag[]).map((flag) => (
                    <li key={flag}><b>{flagMeta[flag].label}</b>: {flagMeta[flag].hint}.</li>
                  ))}
                </ul>
              </details>

              {data.flagged === 0 && (
                <p className="flex items-center gap-2 border-b border-slate-100 bg-emerald-50/60 px-5 py-3 text-[13px] font-medium text-emerald-800">
                  <CircleCheck className="h-4 w-4" /> {t("quizAnalysis.allNormalBanner")}
                </p>
              )}

              <ul className="divide-y divide-slate-100">
                {visible.map((stat) => (
                  <QuestionRow
                    key={stat.quizQuestionId}
                    stat={stat}
                    flagMeta={flagMeta}
                    decimal={decimal}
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
  const color = tone === "amber" ? "text-amber-600" : tone === "emerald" ? "text-emerald-600" : "text-slate-900";
  return (
    <div className="rounded-2xl border border-slate-200 bg-white px-5 py-4 shadow-xs">
      <p className="text-[12.5px] font-medium text-slate-500">{label}</p>
      <p className={`mt-1 text-[26px] font-extrabold leading-none tracking-tight ${color}`}>{value}</p>
    </div>
  );
}

function QuestionRow({
  stat,
  flagMeta,
  decimal,
  t,
  advice,
  discriminationHint,
}: {
  stat: ItemStat;
  flagMeta: Record<ItemFlag, { label: string; hint: string; tone: string }>;
  decimal: (value: number) => string;
  t: TranslateFn;
  advice?: string;
  discriminationHint: string;
}) {
  return (
    <li className="px-5 py-5">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-[320px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[12px] font-bold text-slate-600">
              {t("quizAnalysis.questionNum", { index: stat.orderIndex })}
            </span>
            {stat.flags.map((flag) => (
              <span
                key={flag}
                title={flagMeta[flag].hint}
                aria-label={`${flagMeta[flag].label}: ${flagMeta[flag].hint}`}
                className={`rounded-md px-2 py-0.5 text-[12px] font-semibold ring-1 ring-inset ${flagMeta[flag].tone}`}
              >
                {flagMeta[flag].label}
              </span>
            ))}
          </div>
          <p className="mt-2 text-[14px] font-semibold leading-relaxed text-slate-900">{stat.content}</p>
        </div>

        <dl className="flex shrink-0 gap-6">
          <div className="w-[120px]">
            <dt className="text-[12px] font-medium text-slate-500">{t("quizAnalysis.correctRateLabel")}</dt>
            <dd className="mt-0.5 text-[18px] font-extrabold leading-none text-slate-900">{percent(stat.difficulty)}</dd>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div className={`h-full rounded-full ${difficultyTone(stat.difficulty)}`} style={{ width: percent(stat.difficulty === null ? 0 : stat.difficulty) }} />
            </div>
          </div>
          <div className="w-[90px]" title={stat.discrimination === null ? discriminationHint : t("quizAnalysis.discTooltip")}>
            <dt className="text-[12px] font-medium text-slate-500">{t("quizAnalysis.discShortLabel")}</dt>
            <dd className={`mt-0.5 text-[18px] font-extrabold leading-none ${stat.discrimination !== null && stat.discrimination < 0 ? "text-rose-600" : "text-slate-900"}`}>
              {stat.discrimination === null ? "—" : decimal(stat.discrimination)}
            </dd>
          </div>
        </dl>
      </div>

      <ul className="mt-3 grid gap-1.5 lg:grid-cols-2">
        {stat.choices.map((choice, index) => {
          const misleading = choice.id === stat.topDistractorId && stat.flags.includes("STRONG_DISTRACTOR");
          const fill = choice.isCorrect ? "bg-emerald-100" : misleading ? "bg-amber-100" : "bg-slate-100";
          return (
            <li key={choice.id} className="relative flex min-h-9 items-center gap-2.5 overflow-hidden rounded-lg bg-slate-50 px-3 py-1.5 text-[13.5px]">
              <div className={`absolute inset-y-0 left-0 ${fill}`} style={{ width: `${Math.round(choice.share * 100)}%` }} aria-hidden />
              <span
                className={`relative grid h-5 w-5 shrink-0 place-items-center rounded-full text-[11px] font-bold ${
                  choice.isCorrect ? "bg-emerald-500 text-white" : "bg-white text-slate-500 ring-1 ring-slate-200"
                }`}
              >
                {choice.isCorrect ? <Check className="h-3 w-3" strokeWidth={3} /> : String.fromCharCode(65 + index)}
              </span>
              <span className={`relative min-w-0 flex-1 ${choice.isCorrect ? "font-medium text-emerald-900" : "text-slate-700"}`}>{choice.content}</span>
              <span className="relative shrink-0 text-[12.5px] font-semibold tabular-nums text-slate-600">{Math.round(choice.share * 100)}%</span>
            </li>
          );
        })}
      </ul>

      {advice && (
        <p className="mt-3 flex gap-2 rounded-lg border border-blue-100 bg-blue-50/50 px-3 py-2.5 text-[13px] leading-relaxed text-slate-700">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden />
          <span>{advice}</span>
        </p>
      )}
    </li>
  );
}
