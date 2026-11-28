"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight, BarChart3, BookOpen, ChevronDown, ClipboardList,
  Layers, ListChecks, Sparkles, Users,
} from "lucide-react";
import { ApiError, apiFetchRaw } from "@/lib/api/http-client";
import { getIntlLocale, translate, useI18n } from "@/lib/i18n";
import LearningMembers, { type LearningMember, type LearningMemberFilter } from "./LearningMembers";
import LearningFollowUps, { type LearningFinding } from "./LearningFollowUps";
import LearningAiText from "./LearningAiText";

interface Activity {
  id: string;
  title: string;
  kind: "lesson" | "assignment" | "quiz";
  phase: "OPEN" | "CLOSED" | "OVERDUE" | null;
  participated: number;
  missing?: number | null;
  late: number;
  inProgress: number;
  awaitingGrade: number;
  scores: { count: number; averagePercent: number; belowHalf: number } | null;
  overlap?: {
    low: number; other: number;
    lowWithoutCompletion: number | null; otherWithoutCompletion: number | null;
    lowMissingAssignment: number | null; otherMissingAssignment: number | null;
  };
}

interface Report {
  health: "OK" | "ATTENTION" | "SERIOUS" | "UNKNOWN";
  fingerprint: string;
  processing: boolean;
  completedAt: string | null;
  members: LearningMember[];
  findings: LearningFinding[];
  limitedFindings: { key: string; title: string; evidenceIds: string[] }[];
  snapshot: {
    totalStudents: number;
    participated: number;
    hasEvidence: boolean;
    modules: { id: string; title: string; participated: number; activities: Activity[] }[];
  };
  interpretation: {
    summary: string;
    priorities: { evidenceId: string; finding: string; reason: string; action: string; measure: string }[];
  } | null;
}

const button = "inline-flex min-h-10 items-center justify-center gap-2 rounded-xl border px-4 py-2 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50";
const panel = "rounded-2xl border border-slate-200 bg-white shadow-xs";

function ProgressBar({ value, total, color = "bg-brand" }: {
  value: number; total: number; color?: string;
}) {
  return (
    <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-slate-100">
      <span className={`block h-full rounded-full ${color}`}
        style={{ width: `${total ? Math.min(100, 100 * value / total) : 0}%` }} />
    </span>
  );
}

function evidenceKey(activity: Activity) {
  return `${activity.kind}-${activity.id}`;
}

async function readReport(courseId: string, signal?: AbortSignal, interpret = false) {
  const endpoint = `/courses/${courseId}/learning-analysis`;
  const response = await apiFetchRaw(interpret ? `${endpoint}/interpret` : endpoint, {
    method: interpret ? "POST" : "GET", signal, skipAuthRedirect: true, cache: "no-store",
  });
  const res: { data: Report } = await response.json();
  return res.data;
}

function reportError(error: unknown) {
  if (error instanceof ApiError && error.retryAfterSeconds) {
    return translate("learningAnalysis.rateLimitedError", { seconds: error.retryAfterSeconds });
  }
  return error instanceof Error ? error.message : translate("learningAnalysis.loadReportFailed");
}

export default function LearningAnalysisTab({ courseId, onOpenModule }: {
  courseId: string;
  onOpenModule: (moduleId: string, href: string) => void;
}) {
  const { t, locale, intlLocale } = useI18n();
  const percent = useMemo(() => new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 }), [intlLocale]);
  const sentences = useMemo(
    () => (typeof Intl.Segmenter === "function" ? new Intl.Segmenter(locale, { granularity: "sentence" }) : null),
    [locale],
  );
  const ratio = (numerator: number, denominator: number) =>
    denominator ? `${numerator}/${denominator} · ${percent.format((100 * numerator) / denominator)}%` : t("learningAnalysis.noData");

  const kinds = {
    lesson: { label: t("learningAnalysis.kindLesson"), metric: t("learningAnalysis.metricCompleted"), icon: BookOpen, tone: "bg-teal-50 text-teal-700", bar: "bg-teal-600" },
    assignment: { label: t("learningAnalysis.kindAssignment"), metric: t("learningAnalysis.metricSubmitted"), icon: ClipboardList, tone: "bg-amber-50 text-amber-800", bar: "bg-amber-500" },
    quiz: { label: t("learningAnalysis.kindQuiz"), metric: t("learningAnalysis.metricSubmitted"), icon: ListChecks, tone: "bg-indigo-50 text-indigo-700", bar: "bg-indigo-600" },
  } as const;

  const phases = {
    OPEN: { label: t("learningAnalysis.phaseOpen"), tone: "bg-emerald-50 text-emerald-800" },
    CLOSED: { label: t("learningAnalysis.phaseClosed"), tone: "bg-slate-100 text-slate-700" },
    OVERDUE: { label: t("learningAnalysis.phaseOverdue"), tone: "bg-amber-50 text-amber-800" },
  };

  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [selectedFinding, setSelectedFinding] = useState<LearningFinding | null>(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState<LearningMemberFilter>(null);
  const refreshRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    readReport(courseId, controller.signal)
      .then((data) => { if (!controller.signal.aborted) setReport(data); })
      .catch((failure: unknown) => { if (!controller.signal.aborted) setError(reportError(failure)); });
    return () => { controller.abort(); refreshRequest.current?.abort(); };
  }, [courseId]);

  useEffect(() => {
    if (!report?.processing || busy) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      readReport(courseId, controller.signal).then((next) => {
        if (controller.signal.aborted) return;
        if (report.fingerprint !== next.fingerprint) setNotice(translate("learningAnalysis.newClassDataNotice"));
        else if (!next.processing && !next.interpretation) setNotice(translate("learningAnalysis.analysisIncompleteNotice"));
        setReport(next);
      }).catch((failure: unknown) => {
        if (controller.signal.aborted) return;
        setReport({ ...report, processing: false });
        setError(reportError(failure));
      });
    }, 2500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [busy, courseId, report]);

  async function refresh() {
    if (refreshRequest.current) return;
    const controller = new AbortController();
    refreshRequest.current = controller;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const next = await readReport(courseId, controller.signal);
      if (controller.signal.aborted) return;
      setReport(next);
      if (next.interpretation && next.completedAt) {
        setNotice(
          translate("learningAnalysis.unchangedSinceNotice", {
            time: new Date(next.completedAt).toLocaleString(getIntlLocale()),
          }),
        );
      } else if (next.snapshot.hasEvidence && !next.processing) {
        const interpreted = await readReport(courseId, controller.signal, true);
        if (!controller.signal.aborted) setReport(interpreted);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(reportError(failure));
    } finally {
      if (refreshRequest.current === controller) refreshRequest.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const snapshot = report?.snapshot;
  const modules = snapshot?.modules.map(({ id, title }) => {
    const href = `/teacher/content/courses/${courseId}#module-section-${id}`;
    return {
      title, href,
      open(event: React.MouseEvent<HTMLAnchorElement>) {
        if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onOpenModule(id, href);
      },
    };
  }) ?? [];
  const members = report?.members ?? [];
  const activities = snapshot?.modules.flatMap((module) => module.activities) ?? [];
  const evidence = new Map(activities.map((activity) => [evidenceKey(activity), activity]));
  const selected = report?.findings.find(({ key }) => key === selectedFinding?.key) ?? null;
  const otherSuggestions = report?.interpretation?.priorities.filter(
    ({ evidenceId }) => !report.findings.some(({ key }) => key === evidenceId),
  ) ?? [];
  const summary = report?.interpretation?.summary.trim();
  const observations = summary
    ? sentences ? Array.from(sentences.segment(summary), ({ segment }) => segment.trim()).filter(Boolean) : [summary]
    : [];
  const selectedValues = new Map(selected?.members.map(({ id, value }) => [id, value]));
  const support = members.filter((row) => row.supportReasons.length || row.missed.length);
  const onTrack = members.filter((row) => row.hasAnalysisScore && !row.supportReasons.length && !row.missed.length);
  const metrics: {
    key: Exclude<LearningMemberFilter, null>;
    label: string;
    icon: typeof Users;
    tone: string;
    rows: LearningMember[];
    value?: string;
    detail?: string;
  }[] = [
    {
      key: "ON_TRACK",
      label: t("learningAnalysis.metricOnTrack"),
      icon: Users,
      tone: "bg-emerald-50 text-emerald-800",
      rows: onTrack,
      value: members.length ? ratio(onTrack.length, members.length) : t("learningAnalysis.zeroStudents"),
      detail: t("learningAnalysis.insufficientEvalDetail", { count: members.length - onTrack.length - support.length }),
    },
    { key: "NEEDS_SUPPORT", label: t("learningAnalysis.metricNeedsSupport"), icon: BarChart3, tone: "bg-rose-50 text-rose-800", rows: support },
    { key: "OVERDUE", label: t("learningAnalysis.metricOverdue"), icon: ClipboardList, tone: "bg-amber-50 text-amber-800", rows: members.filter((row) => row.missed.length) },
    {
      key: "PENDING",
      label: t("learningAnalysis.metricPending"),
      icon: ListChecks,
      tone: "bg-indigo-50 text-indigo-800",
      rows: members.filter((row) => row.pending.length),
      value: t("learningAnalysis.pendingItemsValue", { count: members.reduce((total, row) => total + row.pending.length, 0) }),
    },
  ];
  const activeMetric = metrics.find(({ key }) => key === filter);
  const health = {
    OK: { label: t("learningAnalysis.healthOkLabel"), tone: "bg-emerald-100 text-emerald-900", reason: t("learningAnalysis.healthOkReason") },
    ATTENTION: { label: t("learningAnalysis.healthAttentionLabel"), tone: "bg-amber-100 text-amber-900", reason: t("learningAnalysis.healthAttentionReason") },
    SERIOUS: { label: t("learningAnalysis.healthSeriousLabel"), tone: "bg-rose-100 text-rose-900", reason: t("learningAnalysis.healthSeriousReason") },
    UNKNOWN: { label: t("learningAnalysis.healthUnknownLabel"), tone: "bg-slate-100 text-slate-700", reason: t("learningAnalysis.healthUnknownReason") },
  }[report?.health ?? "UNKNOWN"];

  return (
    <div className="space-y-5">
      <section className={`${panel} overflow-hidden`}>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 bg-linear-to-br from-slate-50 via-white to-blue-50 p-5 sm:p-6">
          <div className="min-w-0 flex-1 basis-72 space-y-3">
            {report && (
              <>
                <p className="flex flex-wrap items-center gap-2 text-sm text-slate-700">
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold uppercase tracking-wide ${health.tone}`}>
                    <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
                    {health.label}
                  </span>
                  <span>{t("learningAnalysis.supportCountLine", { support: support.length, total: members.length })}</span>
                  {report.completedAt && (
                    <time className="text-xs text-slate-500" dateTime={report.completedAt}>
                      {t("learningAnalysis.aiTimeSuffix", {
                        time: new Date(report.completedAt).toLocaleString(intlLocale, { dateStyle: "short", timeStyle: "short" }),
                      })}
                    </time>
                  )}
                </p>
                <h2 className="text-xl font-bold tracking-tight text-slate-950">
                  {report.findings[0]
                    ? t("learningAnalysis.topFindingHeadline", {
                        title: report.findings[0].title,
                        count: report.findings[0].affected,
                        classWide: report.findings[0].classWide ? t("learningAnalysis.nearClassWideSuffix") : "",
                      })
                    : health.reason}
                </h2>
              </>
            )}
            {!report && <h2 className="text-xl font-bold text-slate-950">{t("learningAnalysis.defaultHeadline")}</h2>}
          </div>
          <button
            type="button"
            className={`${button} border-transparent bg-brand text-white enabled:hover:bg-brand-hover`}
            onClick={() => void refresh()}
            disabled={busy || report?.processing || (!report && !error)}
          >
            <Sparkles size={16} aria-hidden="true" /> {t("learningAnalysis.refreshAnalyzeBtn")}
          </button>
        </div>
        {observations.length > 0 && (
          <section className="mx-3 mt-4 overflow-hidden rounded-xl border border-blue-100 bg-white sm:mx-5">
            <h3 className="flex items-center gap-2.5 bg-blue-50/60 px-4 py-3 text-sm font-semibold text-slate-900">
              <Sparkles size={17} aria-hidden="true" className="text-brand" /> {t("learningAnalysis.aiObservationsHeading")}
            </h3>
            <ul className="space-y-2.5 px-4 py-4 text-sm leading-relaxed text-slate-700 sm:px-5">
              {observations.map((observation, index) => (
                <li key={index} className="flex items-baseline gap-2.5">
                  <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-brand/60" />
                  <span className="min-w-0"><LearningAiText text={observation} modules={modules} /></span>
                </li>
              ))}
            </ul>
            {otherSuggestions.length > 0 && (
              <div className="grid gap-3 border-t border-blue-100 bg-blue-50/40 p-4 md:grid-cols-[repeat(auto-fit,minmax(min(100%,16rem),1fr))]">
                {otherSuggestions.map((suggestion) => (
                  <article key={suggestion.evidenceId} className="min-w-0 space-y-2 rounded-lg border border-blue-100 bg-white p-3 text-sm leading-relaxed text-slate-700">
                    {evidence.has(suggestion.evidenceId) && (
                      <p className="text-xs font-medium text-brand">{evidence.get(suggestion.evidenceId)?.title}</p>
                    )}
                    <h4 className="font-semibold text-slate-900"><LearningAiText text={suggestion.finding} modules={modules} /></h4>
                    <p><LearningAiText text={suggestion.reason} modules={modules} /></p>
                    <p><strong>{t("learningAnalysis.recommendedActionLabel")}</strong> · <LearningAiText text={suggestion.action} modules={modules} /></p>
                    <p><strong>{t("learningAnalysis.howToTrackLabel")}</strong> · <LearningAiText text={suggestion.measure} modules={modules} /></p>
                  </article>
                ))}
              </div>
            )}
          </section>
        )}
        <div aria-live="polite" className="space-y-2 px-5 text-sm text-slate-600 not-empty:pt-4 sm:px-6">
          {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-red-800">{error}</p>}
          {notice && <p>{notice}</p>}
          {!report && !error && <p>{t("learningAnalysis.loadingData")}</p>}
          {(busy || report?.processing) && <p>{t("learningAnalysis.updatingAnalyzing")}</p>}
        </div>
        {report && (
          <div className="grid grid-cols-2 gap-2 p-3 sm:gap-3 sm:p-5 lg:grid-cols-4">
            {metrics.map(({ key, label, icon: Icon, tone, rows, value, detail }) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                className="group flex min-w-0 flex-col items-start gap-2 rounded-xl border border-slate-200 p-3 text-left hover:border-blue-400 aria-pressed:border-blue-600 aria-pressed:bg-blue-50 sm:p-4"
                onClick={() => {
                  setSelectedFinding(null);
                  setFilter(filter === key ? null : key);
                  document.getElementById("learning-member-results")?.scrollIntoView({ block: "start" });
                }}
              >
                <span className="flex w-full items-center gap-2 text-xs font-semibold text-slate-700 sm:text-sm">
                  <span className={`shrink-0 rounded-lg p-1.5 ${tone}`}><Icon size={16} aria-hidden="true" /></span>
                  {label}
                  <ArrowRight size={15} aria-hidden="true" className="ml-auto shrink-0 text-slate-400 group-hover:text-blue-700" />
                </span>
                <span className="text-lg font-bold tabular-nums text-slate-950 sm:text-xl">
                  {value ?? t("learningAnalysis.studentsCountValue", { count: rows.length })}
                </span>
                {detail && <span className="text-xs text-slate-600">{detail}</span>}
              </button>
            ))}
          </div>
        )}
      </section>

      {report && (
        <LearningFollowUps
          courseId={courseId}
          findings={report.findings}
          limited={report.limitedFindings}
          modules={modules}
          evidence={evidence}
          selected={selected}
          onSelect={(finding) => {
            setFilter(null);
            setSelectedFinding(finding);
          }}
          suggestions={report.interpretation?.priorities ?? []}
        >
          <div id="learning-member-results" className="scroll-mt-24 space-y-3">
            {(selected || activeMetric) && (
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <strong>{selected?.title ?? activeMetric?.label}</strong>
                <button
                  type="button"
                  className="font-semibold text-blue-800 underline"
                  onClick={() => {
                    setSelectedFinding(null);
                    setFilter(null);
                  }}
                >
                  {t("learningAnalysis.showWholeClassBtn")}
                </button>
              </div>
            )}
            <LearningMembers
              key={selected?.key ?? filter ?? "all"}
              courseId={courseId}
              members={selected ? members.filter(({ id }) => selectedValues.has(id)) : activeMetric?.rows ?? members}
              modules={report.snapshot.modules}
              filter={filter}
              baseline={selected ? { values: selectedValues, submission: selected.criterion.kind === "submission" } : undefined}
            />
          </div>
        </LearningFollowUps>
      )}

      {snapshot && snapshot.modules.length > 0 && (
        <details className={`${panel} p-5 sm:p-6`}>
          <summary className="cursor-pointer font-bold text-slate-950">
            <Layers size={19} className="mx-2 inline text-blue-700" aria-hidden="true" /> {t("learningAnalysis.byTopicSummary")}
          </summary>
          <div className="mt-4 space-y-2.5">
            {snapshot.modules.map((module) => (
              <details key={module.id} className="group rounded-xl border border-slate-200 open:border-blue-200">
                <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-xl px-4 py-3 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 group-open:bg-blue-50/60 sm:grid-cols-[minmax(0,1fr)_12rem_auto] [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-semibold text-slate-950">{module.title}</span>
                    <span className="block text-xs text-slate-500">{t("learningAnalysis.activitiesCount", { count: module.activities.length })}</span>
                  </span>
                  <span className="col-span-2 row-start-2 space-y-1.5 sm:col-span-1 sm:col-start-2 sm:row-start-1">
                    <span className="block text-xs font-medium tabular-nums text-slate-700">
                      {snapshot.totalStudents
                        ? t("learningAnalysis.participatedRatio", { ratio: ratio(module.participated, snapshot.totalStudents) })
                        : t("learningAnalysis.noStudents")}
                    </span>
                    <ProgressBar value={module.participated} total={snapshot.totalStudents} />
                  </span>
                  <ChevronDown size={19} className="col-start-2 row-start-1 text-slate-500 transition-transform group-open:rotate-180 sm:col-start-3" aria-hidden="true" />
                </summary>
                {module.activities.length === 0 ? (
                  <p className="px-4 py-4 text-sm text-slate-600">{t("learningAnalysis.noEligibleActivities")}</p>
                ) : (
                  <ul className="space-y-2 px-3 pb-3 pt-2 sm:px-4">
                    {module.activities.map((activity) => {
                      const { icon: Icon, label, metric, tone, bar } = kinds[activity.kind];
                      const phase = activity.phase ? phases[activity.phase] : null;
                      const missingCount = activity.missing ?? snapshot.totalStudents - activity.participated;
                      return (
                        <li
                          key={evidenceKey(activity)}
                          id={`evidence-${evidenceKey(activity)}`}
                          tabIndex={-1}
                          className="scroll-mt-24 rounded-xl border border-slate-200 p-3 text-sm target:border-blue-400 target:bg-blue-50/40 sm:p-4"
                        >
                          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem] sm:items-center">
                            <div className="flex min-w-0 items-start gap-3">
                              <span className={`grid size-8 shrink-0 place-items-center rounded-lg ${tone}`}><Icon size={16} aria-hidden="true" /></span>
                              <div className="min-w-0">
                                <p className="break-words font-semibold text-slate-950">{activity.title}</p>
                                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                                  <span>{label}</span>
                                  {phase && <span className={`rounded-full px-2 py-0.5 font-medium ${phase.tone}`}>{phase.label}</span>}
                                </div>
                              </div>
                            </div>
                            <div className="space-y-1.5 text-xs font-medium tabular-nums text-slate-700">
                              <p>{metric} · {ratio(activity.participated, snapshot.totalStudents)}</p>
                              <ProgressBar value={activity.participated} total={snapshot.totalStudents} color={bar} />
                            </div>
                          </div>
                          {(activity.phase || activity.scores) && (
                            <div className="mt-3 space-y-1.5 border-t border-slate-100 pt-3 text-xs leading-relaxed text-slate-600">
                              {activity.phase && (
                                <p>
                                  {activity.phase === "OVERDUE"
                                    ? t("learningAnalysis.overdueUnsubmittedCount", { count: missingCount })
                                    : t("learningAnalysis.unsubmittedCount", { count: missingCount })}
                                  {activity.kind === "quiz" && t("learningAnalysis.inProgressSuffix", { count: activity.inProgress })}
                                  {activity.kind === "assignment" && t("learningAnalysis.lateSuffix", { count: activity.late })}
                                  {activity.kind === "quiz"
                                    ? t("learningAnalysis.firstAttemptAwaitingSuffix", { count: activity.awaitingGrade })
                                    : t("learningAnalysis.awaitingGradeSuffix", { count: activity.awaitingGrade })}
                                </p>
                              )}
                              {activity.scores && (
                                <p>
                                  <strong className="text-slate-800">
                                    {activity.kind === "quiz" ? t("learningAnalysis.firstAttemptBasis") : t("learningAnalysis.gradebookBasis")}
                                  </strong>
                                  {" · "}
                                  {activity.scores.count === 1
                                    ? t("learningAnalysis.singleScoredStudent")
                                    : t("learningAnalysis.scoredStudentsCount", { count: activity.scores.count })}
                                  {" · "}
                                  {t("learningAnalysis.averagePrefix")}{" "}
                                  <strong className="text-slate-800">{percent.format(activity.scores.averagePercent)}%</strong>
                                  {activity.scores.count === 1
                                    ? activity.scores.belowHalf ? t("learningAnalysis.belowHalfSingle") : ""
                                    : t("learningAnalysis.belowHalfRatio", { ratio: ratio(activity.scores.belowHalf, activity.scores.count) })}
                                </p>
                              )}
                              {activity.overlap &&
                                activity.overlap.low > 0 &&
                                (activity.overlap.lowWithoutCompletion !== null || activity.overlap.lowMissingAssignment !== null) && (
                                  <div className="space-y-1 border-t border-slate-100 pt-2">
                                    <p className="font-semibold">
                                      {activity.kind === "quiz" ? t("learningAnalysis.compareFirstAttempt") : t("learningAnalysis.compareGradebook")}
                                    </p>
                                    {activity.overlap.lowWithoutCompletion !== null && (
                                      <p>
                                        {t("learningAnalysis.noCompletedLessonsLine", {
                                          low: activity.overlap.lowWithoutCompletion,
                                          lowTotal: activity.overlap.low,
                                        })}
                                        {activity.overlap.other > 0 &&
                                          t("learningAnalysis.otherStudentsHalfSuffix", {
                                            other: activity.overlap.otherWithoutCompletion ?? 0,
                                            otherTotal: activity.overlap.other,
                                          })}
                                      </p>
                                    )}
                                    {activity.overlap.lowMissingAssignment !== null && (
                                      <p>
                                        {t("learningAnalysis.missingOverdueAssignLine", {
                                          low: activity.overlap.lowMissingAssignment,
                                          lowTotal: activity.overlap.low,
                                        })}
                                        {activity.overlap.other > 0 &&
                                          t("learningAnalysis.otherStudentsHalfSuffix", {
                                            other: activity.overlap.otherMissingAssignment ?? 0,
                                            otherTotal: activity.overlap.other,
                                          })}
                                      </p>
                                    )}
                                  </div>
                                )}
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </details>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
