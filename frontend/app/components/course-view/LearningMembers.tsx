"use client";

import { Fragment, useMemo, useState } from "react";
import { ChevronDown, Users } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import LearningQuizReview, { type QuizReview } from "./LearningQuizReview";

type Attempt = { number: number; at: string; percent: number };

export type LearningMemberFilter = "ON_TRACK" | "NEEDS_SUPPORT" | "OVERDUE" | "PENDING" | null;

export interface LearningMember {
  id: string;
  name: string;
  hasAnalysisScore: boolean;
  average: number | null;
  weakest: { title: string; average: number; count: number } | null;
  moduleAverages: Record<string, number | undefined>;
  supportReasons: string[];
  pending: { title: string; moduleId: string; firstAttempt?: true }[];
  participation: { title: string; moduleId: string; kind: "lesson" | "assignment" | "quiz" }[];
  missed: { moduleId: string; title: string; moduleTitle: string; dueAt: string }[];
  firstLowAt: string | null;
  change: number | null;
  assessments: { moduleId: string; moduleTitle: string; title: string; at: string; percent: number; firstAttempt?: number | null; quizReview?: QuizReview }[];
  retakes: { title: string; first: Attempt; latest: Attempt }[];
}

function needsReview(member: LearningMember) {
  return member.supportReasons.length > 0 || member.missed.length > 0;
}

export default function LearningMembers({ courseId, members, modules, filter, baseline }: {
  courseId: string;
  members: LearningMember[];
  modules: { id: string; title: string }[];
  filter: LearningMemberFilter;
  baseline?: { values: Map<string, number>; submission: boolean };
}) {
  const { t, locale, intlLocale } = useI18n();
  const format = useMemo(() => new Intl.NumberFormat(intlLocale, { maximumFractionDigits: 1 }), [intlLocale]);
  const date = useMemo(() => new Intl.DateTimeFormat(intlLocale, { dateStyle: "medium" }), [intlLocale]);
  const when = (value: string) => date.format(new Date(value));
  const score = (value: number) => `${format.format(value)}%`;
  const change = (value: number) => t("learningAnalysis.pctPointsDelta", { sign: value > 0 ? "+" : "", val: format.format(value) });

  const scoreBands = [
    { label: t("learningAnalysis.bandFrom70"), tone: "bg-emerald-100 text-emerald-900" },
    { label: t("learningAnalysis.band50To70"), tone: "bg-amber-100 text-amber-900" },
    { label: t("learningAnalysis.bandBelow50"), tone: "bg-rose-100 text-rose-900" },
    { label: t("learningAnalysis.bandNoScore"), tone: "bg-slate-100 text-slate-600" },
  ];

  const [search, setSearch] = useState("");
  const [expanded, setExpanded] = useState<{ memberId: string; moduleId?: string } | null>(null);
  const rows = members
    .filter((member) => member.name.toLocaleLowerCase(locale).includes(search.trim().toLocaleLowerCase(locale)))
    .sort((a, b) => Number(needsReview(b)) - Number(needsReview(a)) || a.name.localeCompare(b.name, locale));

  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 font-bold text-slate-950">
            <Users size={19} className="text-blue-700" aria-hidden="true" /> {t("learningAnalysis.heatmapHeading")}
          </h3>
          <p className="mt-1 text-sm text-slate-600">{t("learningAnalysis.heatmapDesc")}</p>
        </div>
        {members.length > 0 && (
          <input
            type="search"
            aria-label={t("learningAnalysis.searchStudentAria")}
            placeholder={t("learningAnalysis.searchStudentAria")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="min-h-10 rounded-lg border border-slate-300 px-3 text-sm focus:border-blue-500 focus:outline-blue-500"
          />
        )}
      </div>
      {rows.length > 0 && (
        <ul aria-label={t("learningAnalysis.legendAria")} className="mt-3 flex flex-wrap items-center gap-1.5 text-xs">
          {scoreBands.map(({ label, tone }) => (
            <li key={label} className={`rounded-md px-2 py-1 ${tone}`}>{label}</li>
          ))}
          <li className="rounded-md border border-slate-200 px-2 py-1 text-slate-700">{t("learningAnalysis.legendOverdue")}</li>
        </ul>
      )}
      {rows.length === 0 ? (
        <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          {members.length ? t("learningAnalysis.noMatchingStudents") : t("learningAnalysis.emptyMemberList")}
        </p>
      ) : (
        <div
          role="region"
          aria-label={t("learningAnalysis.regionAria")}
          // Vùng cuộn phải nhận được tiêu điểm để người dùng bàn phím cuộn bảng (axe: scrollable-region-focusable)
          // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
          tabIndex={0}
          className="mt-4 max-h-[32rem] overflow-auto rounded-xl border border-line focus-visible:outline-2 focus-visible:outline-brand"
        >
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 z-20 bg-slate-50 text-xs text-slate-600">
              <tr>
                {[t("learningAnalysis.colStudent"), ...(baseline ? [t("learningAnalysis.colBaseline")] : []), ...modules.map(({ title }) => title)].map(
                  (label, index) => (
                    <th
                      key={index}
                      scope="col"
                      className={
                        index === 0
                          ? "sticky left-0 z-10 min-w-28 bg-slate-50 px-3 py-3 font-semibold"
                          : "min-w-24 px-3 py-3 text-center font-semibold"
                      }
                    >
                      {label}
                    </th>
                  ),
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {rows.map((member) => {
                const open = expanded?.memberId === member.id;
                const moduleId = open ? expanded.moduleId : undefined;
                const missed = member.missed.filter((row) => !moduleId || row.moduleId === moduleId);
                const pending = member.pending.filter((row) => !moduleId || row.moduleId === moduleId);
                const assessments = member.assessments.filter((row) => !moduleId || row.moduleId === moduleId);
                const participation = moduleId ? member.participation.filter((row) => row.moduleId === moduleId) : [];
                const observed = baseline?.values.get(member.id);
                return (
                  <Fragment key={member.id}>
                    <tr className={open ? "bg-blue-50/50" : "hover:bg-slate-50"}>
                      <th scope="row" className={`sticky left-0 z-10 border-r border-slate-100 px-3 py-2 font-semibold text-slate-950 ${open ? "bg-blue-50" : "bg-white"}`}>
                        <button
                          type="button"
                          className="inline-flex items-center gap-2 rounded py-1 text-left text-blue-800"
                          aria-expanded={open}
                          onClick={() => setExpanded(open && !moduleId ? null : { memberId: member.id })}
                        >
                          <ChevronDown size={15} className={open ? "shrink-0 rotate-180" : "shrink-0"} aria-hidden="true" />
                          {member.name}
                        </button>
                        {needsReview(member) && <span className="block text-xs font-medium text-amber-800">{t("learningAnalysis.metricNeedsSupport")}</span>}
                      </th>
                      {baseline && (
                        <td className="px-3 py-2 text-center font-semibold tabular-nums">
                          {baseline.submission ? t("learningAnalysis.metricOverdue") : observed === undefined ? "—" : score(observed * 100)}
                        </td>
                      )}
                      {modules.map((module) => {
                        const value = member.moduleAverages[module.id];
                        const overdue = member.missed.some((row) => row.moduleId === module.id);
                        const tone = scoreBands[value === undefined ? 3 : value >= 70 ? 0 : value >= 50 ? 1 : 2].tone;
                        const selected = open && moduleId === module.id;
                        return (
                          <td key={module.id} className="px-2 py-2">
                            <button
                              type="button"
                              className={`min-h-9 w-full min-w-16 rounded-md px-2 py-1.5 font-medium tabular-nums ${tone} hover:ring-1 hover:ring-blue-400 aria-expanded:ring-2 aria-expanded:ring-blue-600`}
                              aria-label={`${member.name} · ${module.title} · ${value === undefined ? t("learningAnalysis.cellAriaNoScore") : score(value)}${overdue ? ` · ${t("learningAnalysis.metricOverdue")}` : ""}`}
                              aria-expanded={selected}
                              onClick={() => setExpanded(selected ? null : { memberId: member.id, moduleId: module.id })}
                            >
                              {value === undefined ? "–" : score(value)}
                              {overdue && " ×"}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                    {(open || filter === "PENDING" || filter === "OVERDUE") && (
                      <tr className="bg-slate-50/70">
                        <td colSpan={modules.length + (baseline ? 2 : 1)} className="space-y-4 p-4">
                          {open && (
                            <div className="space-y-1">
                              {moduleId && <h4 className="font-semibold">{modules.find(({ id }) => id === moduleId)?.title}</h4>}
                              {member.supportReasons.map((reason) => (
                                <p key={reason} className="text-xs text-amber-900">{reason}</p>
                              ))}
                              {!moduleId && member.change !== null && <p>{t("learningAnalysis.trendVsPrev", { delta: change(member.change) })}</p>}
                            </div>
                          )}
                          {pending.length > 0 && (
                            <div>
                              <h4 className="font-semibold">{t("learningAnalysis.pendingSection")}</h4>
                              <ul className="mt-1 list-inside list-disc">
                                {pending.map((item, index) => (
                                  <li key={index}>
                                    {item.title}
                                    {item.firstAttempt && t("learningAnalysis.firstAttemptSuffix")}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {missed.length > 0 && (
                            <div>
                              <h4 className="font-semibold text-amber-900">{t("learningAnalysis.overdueSection")}</h4>
                              <ul className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                                {missed.map((item, index) => (
                                  <li key={index} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                                    <span>
                                      {item.title}
                                      <span className="ml-2 text-xs text-slate-500">{item.moduleTitle}</span>
                                    </span>
                                    <span className="text-xs text-slate-600">{t("learningAnalysis.dueAtInline", { date: when(item.dueAt) })}</span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {open && (
                            <div>
                              <h4 className="font-semibold text-slate-950">{t("learningAnalysis.scoresSection")}</h4>
                              {!moduleId && member.firstLowAt && (
                                <p className="my-1 text-xs text-amber-800">{t("learningAnalysis.earliestLowScore", { date: when(member.firstLowAt) })}</p>
                              )}
                              <ul className="mt-2 divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
                                {assessments.map((item, index) => (
                                  <li key={item.quizReview ? `quiz-${item.quizReview.quizId}` : index} className="px-3 py-2">
                                    <div className="flex flex-wrap justify-between gap-2">
                                      <span>
                                        {item.title}
                                        <span className="ml-2 text-xs text-slate-500">{item.moduleTitle}</span>
                                      </span>
                                      <div className="flex flex-wrap items-center gap-2 tabular-nums">
                                        <span className="text-xs text-slate-600">{when(item.at)}</span>
                                        {item.firstAttempt !== undefined && (
                                          <span className="rounded-md bg-indigo-50 px-2 py-1 text-xs text-indigo-900">
                                            {t("learningAnalysis.firstAttemptBasis")} ·{" "}
                                            <strong>{item.firstAttempt === null ? t("learningAnalysis.metricPending") : score(item.firstAttempt)}</strong>
                                          </span>
                                        )}
                                        <span className="rounded-md bg-slate-100 px-2 py-1 text-xs text-slate-800">
                                          {t("learningAnalysis.gradebookBasis")} · <strong>{score(item.percent)}</strong>
                                        </span>
                                      </div>
                                    </div>
                                    {item.quizReview && <LearningQuizReview courseId={courseId} review={item.quizReview} />}
                                  </li>
                                ))}
                                {assessments.length === 0 && <li className="px-3 py-2 text-slate-600">{t("learningAnalysis.noGradedScores")}</li>}
                              </ul>
                            </div>
                          )}
                          {participation.length > 0 && (
                            <div>
                              <h4 className="font-semibold">{t("learningAnalysis.completedActivitiesSection")}</h4>
                              <ul className="mt-1 list-inside list-disc">
                                {participation.map((item, index) => (
                                  <li key={index}>
                                    {item.title} · {item.kind === "lesson" ? t("learningAnalysis.doneLesson") : t("learningAnalysis.doneSubmission")}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {open && !moduleId && (
                            <div>
                              <h4 className="font-semibold text-slate-950">{t("learningAnalysis.retakesSection")}</h4>
                              {member.retakes.length === 0 && <p className="mt-1 text-xs text-slate-600">{t("learningAnalysis.retakesMinNote")}</p>}
                              <ul className="mt-2 space-y-2">
                                {member.retakes.map((item, index) => (
                                  <li key={index} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2">
                                    <span>{item.title}</span>
                                    <span className="text-xs tabular-nums text-slate-700">
                                      {t("learningAnalysis.retakeAttemptItem", {
                                        num: item.first.number,
                                        date: when(item.first.at),
                                        score: score(item.first.percent),
                                      })}{" "}
                                      →{" "}
                                      {t("learningAnalysis.retakeAttemptItem", {
                                        num: item.latest.number,
                                        date: when(item.latest.at),
                                        score: score(item.latest.percent),
                                      })}{" "}
                                      · <strong>{change(item.latest.percent - item.first.percent)}</strong>
                                    </span>
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
