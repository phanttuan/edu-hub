"use client";

import { useMemo } from "react";
import { BookOpen, ChevronDown, ClipboardList, Layers, ListChecks } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { evidenceKey, type LearningReport } from "./learning-report";

const panel = "rounded-2xl border border-line bg-white shadow-xs";

export function ProgressBar({ value, total, color = "bg-brand" }: {
  value: number; total: number; color?: string;
}) {
  return (
    <span aria-hidden="true" className="block h-1.5 overflow-hidden rounded-full bg-slate-100">
      <span className={`block h-full rounded-full ${color}`}
        style={{ width: `${total ? Math.min(100, 100 * value / total) : 0}%` }} />
    </span>
  );
}

/** Chi tiết tham gia / điểm theo từng chủ đề và hoạt động (phần "Theo chủ đề" của tab phân tích) */
export default function LearningTopicBreakdown({ snapshot }: { snapshot: LearningReport["snapshot"] }) {
  const { t, intlLocale } = useI18n();
  const percent = useMemo(() => new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 }), [intlLocale]);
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

  return (
      <details className={`group/topics ${panel} p-5`}>
        {/* Cùng kiểu tiêu đề thu gọn với khối "Nhóm đang theo dõi": biểu tượng + tên bên trái, mũi tên bên phải */}
        <summary className="flex cursor-pointer list-none items-center gap-2 font-bold text-slate-950 [&::-webkit-details-marker]:hidden">
          <Layers size={18} className="shrink-0 text-brand" aria-hidden="true" /> {t("learningAnalysis.byTopicSummary")}
          <ChevronDown size={18} className="ml-auto shrink-0 text-slate-500 group-open/topics:rotate-180" aria-hidden="true" />
        </summary>
        <div className="mt-4 space-y-2.5">
          {snapshot.modules.map((module) => (
            <details key={module.id} className="group rounded-xl border border-line open:border-brand/30">
              <summary className="grid cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 rounded-xl px-4 py-3 transition hover:bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand group-open:bg-brand-soft/60 sm:grid-cols-[minmax(0,1fr)_12rem_auto] [&::-webkit-details-marker]:hidden">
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
                        className="scroll-mt-24 rounded-xl border border-line p-3 text-sm target:border-brand/50 target:bg-brand-soft/40 sm:p-4"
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
  );
}
