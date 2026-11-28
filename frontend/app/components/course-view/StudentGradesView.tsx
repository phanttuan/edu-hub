"use client";

import { useEffect, useMemo, useState } from "react";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  Award,
  Calculator,
  CheckSquare,
  ChevronDown,
  ClipboardList,
  Clock,
  ExternalLink,
  History,
  Loader2,
  MessageSquareText,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import { fetchMyCourseGrades } from "@/lib/api/gradebook-api";
import type { GradeHistoryEntryDto, MyCourseGradeItemDto, MyCourseGradesResponse } from "@/lib/types/gradebook";
import { formatDateTime } from "@/lib/assignment-utils";
import RichContent from "@/components/content/RichContent";
import { translate, useI18n, type TranslateFn } from "@/lib/i18n";

interface StudentGradesViewProps {
  courseId: string;
  coursePath: string;
}

function scoreToneClass(scoreOn10?: string | null): string {
  if (!scoreOn10) return "text-slate-400";
  const v = Number(scoreOn10);
  if (v >= 8) return "text-emerald-700";
  if (v >= 5) return "text-slate-800";
  return "text-rose-600";
}

function rankOf(score: string | null | undefined, t: TranslateFn): { label: string; cls: string } | null {
  if (!score) return null;
  const v = Number(score);
  if (v >= 9) return { label: t("studentGradesView.rankExcellent"), cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  if (v >= 8) return { label: t("studentGradesView.rankVeryGood"), cls: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  if (v >= 6.5) return { label: t("studentGradesView.rankGood"), cls: "bg-blue-50 text-brand border-blue-200" };
  if (v >= 5) return { label: t("studentGradesView.rankAverage"), cls: "bg-amber-50 text-amber-700 border-amber-200" };
  return { label: t("studentGradesView.rankFail"), cls: "bg-rose-50 text-rose-700 border-rose-200" };
}

const plainText = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

const fmt2 = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
const fmtPct = (n: number) => `${Number(fmt2(n))}%`;

const windowLabel = (item: MyCourseGradeItemDto, now: number, t: TranslateFn) =>
  item.status === "CLOSED"
    ? t("studentGradesView.windowClosed")
    : new Date(item.dueAt).getTime() < now
      ? t("studentGradesView.windowExpired")
      : t("studentGradesView.windowOpen");

export type DetailTab = "feedback" | "history";

export function computeGradeWeights(data: MyCourseGradesResponse) {
  const { summary, config } = data;
  const wA = Number(config.assignmentWeight);
  const wQ = Number(config.quizWeight);
  const hasA = summary.assignmentAvg !== null;
  const hasQ = summary.quizAvg !== null;
  const effA = hasA && hasQ ? wA : hasA && wA > 0 ? 100 : 0;
  const effQ = hasA && hasQ ? wQ : hasQ && wQ > 0 ? 100 : 0;
  const map = new Map<string, { weight: number }>();
  for (const item of data.items) {
    if (!item.grade) continue;
    const isA = item.category === "ASSIGNMENT";
    const count = isA ? summary.assignmentGradedCount : summary.quizGradedCount;
    const eff = isA ? effA : effQ;
    if (count === 0 || eff === 0) continue;
    map.set(item.id, { weight: eff / count });
  }
  return { effA, effQ, map };
}
type GroupKey = "ASSIGNMENT" | "QUIZ";

export default function StudentGradesView({ courseId, coursePath }: StudentGradesViewProps) {
  const { t } = useI18n();
  const [data, setData] = useState<MyCourseGradesResponse | null>(null);
  const [error, setError] = useState("");
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [detail, setDetail] = useState<{ item: MyCourseGradeItemDto; tab: DetailTab } | null>(null);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [now] = useState(() => Date.now());
  const [collapsedGroups, setCollapsedGroups] = useState<Set<GroupKey>>(() => new Set());
  const toggleGroup = (key: GroupKey) =>
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  useEffect(() => {
    let active = true;
    Promise.resolve()
      .then(() => {
        if (!active) return null;
        setLoading(true);
        setError("");
        return fetchMyCourseGrades(courseId);
      })
      .then((res) => {
        if (active && res) setData(res);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setForbidden(isForbiddenError(err));
        setError(err instanceof Error ? err.message : translate("studentGradesView.loadFailed"));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  const weights = useMemo(() => (data ? computeGradeWeights(data) : null), [data]);

  if (loading) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-12 text-center shadow-xs">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-brand" />
        <p className="text-sm font-medium text-slate-600">{t("studentGradesView.loading")}</p>
      </div>
    );
  }
  if (error && forbidden) {
    return <AccessDenied variant="inline" message={error} backHref={coursePath} backLabel={t("studentGradesView.backToCourse")} />;
  }
  if (error || !data || !weights) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-8 text-center shadow-xs">
        <p className="font-semibold text-rose-600">{error || t("studentGradesView.cannotDisplay")}</p>
      </div>
    );
  }

  const { summary, classAverages, config } = data;
  const assignmentItems = data.items.filter((i) => i.category === "ASSIGNMENT");
  const quizItems = data.items.filter((i) => i.category === "QUIZ");
  const showClassAvg = classAverages.finalScore !== null || data.items.some((i) => i.classAverageOn10 !== null);
  const colCount = showClassAvg ? 6 : 5;
  const rank = rankOf(summary.finalScore, t);
  const provisional = summary.finalScore !== null && summary.gradedCount < summary.itemCount;
  const finalDiff =
    summary.finalScore !== null && classAverages.finalScore !== null ? Number(summary.finalScore) - Number(classAverages.finalScore) : null;
  const gradedPct = summary.itemCount ? Math.round((summary.gradedCount / summary.itemCount) * 100) : 0;

  const hrefOf = (item: MyCourseGradeItemDto) =>
    item.category === "ASSIGNMENT" ? `${coursePath}/assignments/${item.sourceId}` : `${coursePath}/quizzes/${item.sourceId}`;

  const renderRows = (items: MyCourseGradeItemDto[]) =>
    items.map((item) => {
      const w = weights.map.get(item.id);
      const feedback = item.grade?.feedback ? plainText(item.grade.feedback) : "";
      return (
        <tr
          key={item.id}
          onClick={() => setDetail({ item, tab: feedback ? "feedback" : "history" })}
          className="cursor-pointer transition hover:bg-slate-50/90"
        >
          <td className="border-r border-slate-100 px-4 py-3">
            <Link
              href={hrefOf(item)}
              onClick={(e) => e.stopPropagation()}
              className="font-semibold text-brand hover:underline"
            >
              {item.title}
            </Link>
            <span className="mt-0.5 block text-[11.5px] text-slate-600">
              {windowLabel(item, now, t)} · {t("studentGradesView.duePrefix", { date: formatDateTime(item.dueAt) })}
            </span>
            {feedback && (
              <span className="mt-1 flex items-start gap-1.5 text-[12px] text-slate-500">
                <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" />
                <span className="line-clamp-1 italic">{feedback}</span>
              </span>
            )}
          </td>
          <td className="border-r border-slate-100 px-3 py-3 text-right tabular-nums text-slate-600">
            {w ? fmtPct(w.weight) : <span className="text-slate-300">-</span>}
          </td>
          <td className="border-r border-slate-100 px-3 py-3 text-right tabular-nums">
            {item.grade ? (
              <>
                <span className={`font-semibold ${scoreToneClass(item.grade.scoreOn10)}`}>{item.grade.score}</span>
                <span className="text-[11px] text-slate-600"> / {Number(item.maxScore)}</span>
              </>
            ) : item.gradeHidden ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-500">
                <Clock className="h-3 w-3" /> {t("studentGradesView.pendingRelease")}
              </span>
            ) : item.missing ? (
              <span
                className="inline-flex items-center gap-1 rounded-md bg-rose-50 px-2 py-0.5 text-[11.5px] font-semibold text-rose-700"
                title={config.missingAsZero ? t("studentGradesView.missingZeroTitle") : t("studentGradesView.missingUnscoredTitle")}
              >
                {t("studentGradesView.missingBadge")}
                {config.missingAsZero ? t("studentGradesView.missingZeroSuffix") : ""}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-500">
                <Clock className="h-3 w-3" /> {t("studentGradesView.ungradedBadge")}
              </span>
            )}
          </td>
          <td className="border-r border-slate-100 px-3 py-3 text-right font-semibold tabular-nums">
            {item.grade ? <span className={scoreToneClass(item.grade.scoreOn10)}>{item.grade.scoreOn10}</span> : <span className="font-normal text-slate-300">-</span>}
          </td>
          {showClassAvg && (
            <td
              className="border-r border-slate-100 px-3 py-3 text-right tabular-nums text-slate-500"
              title={
                item.classAverage
                  ? t("studentGradesView.classAvgTitle", { avg: item.classAverage, max: item.maxScore })
                  : item.classAverageHidden
                    ? t("studentGradesView.classAvgHiddenTitle", { min: data.classAverages.minGradedStudents })
                    : undefined
              }
            >
              {item.classAverageOn10 ?? <span className="text-slate-300">-</span>}
            </td>
          )}
          <td className="px-3 py-3">
            <div className="flex items-center justify-center gap-1" onClick={(e) => e.stopPropagation()}>
              <IconAction
                icon={MessageSquareText}
                label={feedback ? t("studentGradesView.viewFeedbackAria") : t("studentGradesView.noFeedbackAria")}
                disabled={!feedback}
                onClick={() => setDetail({ item, tab: "feedback" })}
                tone="blue"
              />
              <IconAction
                icon={History}
                label={item.history.length ? t("studentGradesView.historyCountAria", { count: item.history.length }) : t("studentGradesView.noHistoryAria")}
                disabled={item.history.length === 0}
                onClick={() => setDetail({ item, tab: "history" })}
                tone="slate"
              />
            </div>
          </td>
        </tr>
      );
    });

  const groupRow = (
    key: GroupKey,
    label: string,
    Icon: LucideIcon,
    count: number,
    weight: string,
    eff: number,
    avg: string | null,
    classAvg: string | null,
    cls: string,
  ) => {
    const isCollapsed = collapsedGroups.has(key);
    return (
      <tr
        className={`cursor-pointer select-none border-y border-slate-200 text-[12.5px] font-bold transition hover:brightness-[0.98] ${cls}`}
        onClick={() => toggleGroup(key)}
        aria-expanded={!isCollapsed}
      >
        <td className="border-r border-slate-200 px-4 py-2.5">
          <span className="inline-flex items-center gap-1.5">
            <ChevronDown className={`h-4 w-4 transition-transform duration-200 ${isCollapsed ? "-rotate-90" : ""}`} />
            <Icon className="h-3.5 w-3.5" />
            {label}
            <span className="font-medium opacity-70">({count})</span>
          </span>
        </td>
        <td
          className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums"
          title={Number(weight) !== eff ? t("studentGradesView.configuredNormalizedTitle", { weight: fmtPct(Number(weight)) }) : undefined}
        >
          {fmtPct(eff)}
        </td>
        <td className="border-r border-slate-200 px-3 py-2.5" />
        <td className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums">{avg ?? <span className="font-normal opacity-60">-</span>}</td>
        {showClassAvg && <td className="border-r border-slate-200 px-3 py-2.5 text-right tabular-nums font-semibold opacity-80">{classAvg ?? "-"}</td>}
        <td className="px-3 py-2.5 text-center text-[11.5px] font-medium opacity-70">
          {isCollapsed ? t("studentGradesView.expand") : t("studentGradesView.collapse")}
        </td>
      </tr>
    );
  };

  if (data.items.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
        <div className="flex items-center gap-2 border-b border-slate-200 pb-4">
          <Award className="h-5 w-5 text-brand" />
          <h3 className="text-[18px] font-bold text-slate-900">{t("studentGradesView.heading")}</h3>
        </div>
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <p className="text-[14px] font-semibold text-slate-700">{t("studentGradesView.emptyTitle")}</p>
          <p className="mt-1 text-[13px] text-slate-500">{t("studentGradesView.emptySub")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="flex items-center gap-2">
          <Award className="h-5 w-5 text-brand" />
          <h3 className="text-[18px] font-bold text-slate-900">{t("studentGradesView.heading")}</h3>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFormulaOpen(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand bg-white px-3 text-[13px] font-semibold text-brand transition hover:bg-blue-50"
          >
            <Calculator className="h-4 w-4" />
            {t("studentGradesView.formulaBtn")}
          </button>
        </div>
      </div>

      <div
        className={`mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 ${
          summary.assignmentItemCount > 0 && summary.quizItemCount > 0 ? "lg:grid-cols-[1.35fr_1fr_1fr_1fr]" : "lg:grid-cols-[1.35fr_1fr_1fr]"
        }`}
      >
        <div className="flex items-center gap-4 rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 to-white p-4">
          <div className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-full border-4 border-brand/15 bg-white">
            <span className={`text-[22px] font-extrabold tabular-nums ${summary.finalScore ? "text-brand" : "text-slate-300"}`}>
              {summary.finalScore ?? "–"}
            </span>
          </div>
          <div className="min-w-0">
            <p className="text-[12.5px] font-semibold text-slate-500">
              {config.missingAsZero ? t("studentGradesView.officialFinalLabel") : t("studentGradesView.finalLabel")}
            </p>
            {config.missingAsZero && summary.provisional && (
              <p className="text-[12px] text-slate-500" title={t("studentGradesView.provisionalNoteTitle")}>
                {t("studentGradesView.provisionalInline")} <b className="tabular-nums">{summary.provisional.finalScore ?? "–"}</b>
              </p>
            )}
            <div className="mt-1 flex flex-wrap items-center gap-1.5">
              {rank ? (
                <span className={`rounded-md border px-2 py-0.5 text-[12px] font-bold ${rank.cls}`}>{rank.label}</span>
              ) : (
                <span className="text-[12.5px] text-slate-600">{t("studentGradesView.noGradeYet")}</span>
              )}
              {provisional && (
                <span
                  className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11.5px] font-semibold text-amber-700"
                  title={t("studentGradesView.provisionalBadgeTitle")}
                >
                  {t("studentGradesView.provisionalBadge")}
                </span>
              )}
            </div>
            {finalDiff !== null && (
              <p className={`mt-1 flex items-center gap-1 text-[12px] font-medium ${finalDiff >= 0 ? "text-emerald-700" : "text-rose-600"}`}>
                {finalDiff >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
                {t("studentGradesView.vsClassAvg", {
                  diff: `${finalDiff >= 0 ? "+" : ""}${fmt2(finalDiff)}`,
                  avg: classAverages.finalScore,
                })}
              </p>
            )}
          </div>
        </div>

        {summary.assignmentItemCount > 0 && (
          <SummaryTile
            icon={ClipboardList}
            iconCls="bg-pink-50 text-pink-600"
            label={t("studentGradesView.avgAssignmentsTile", { weight: fmtPct(weights.effA) })}
            value={summary.assignmentAvg}
            sub={`${t("studentGradesView.gradedRatioSub", { graded: summary.assignmentGradedCount, total: summary.assignmentItemCount })}${
              classAverages.assignmentAvg ? t("studentGradesView.classSubSuffix", { avg: classAverages.assignmentAvg }) : ""
            }`}
          />
        )}
        {summary.quizItemCount > 0 && (
          <SummaryTile
            icon={CheckSquare}
            iconCls="bg-violet-50 text-violet-600"
            label={t("studentGradesView.avgQuizzesTile", { weight: fmtPct(weights.effQ) })}
            value={summary.quizAvg}
            sub={`${t("studentGradesView.gradedRatioSub", { graded: summary.quizGradedCount, total: summary.quizItemCount })}${
              classAverages.quizAvg ? t("studentGradesView.classSubSuffix", { avg: classAverages.quizAvg }) : ""
            }`}
          />
        )}
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-[12.5px] font-semibold text-slate-500">{t("studentGradesView.progressTile")}</p>
          <p className="mt-1 text-[22px] font-extrabold tabular-nums text-slate-900">
            {summary.gradedCount}
            <span className="text-[14px] font-semibold text-slate-400">{t("studentGradesView.itemsUnit", { total: summary.itemCount })}</span>
          </p>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${gradedPct}%` }} />
          </div>
        </div>
      </div>

      <div className="mt-4 overflow-hidden rounded-xl border border-slate-200 lg:hidden">
        {data.items.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-slate-400">{t("studentGradesView.noPublishedItems")}</p>
        ) : (
          <>
            {(
              [
                ["ASSIGNMENT", t("studentGradesView.groupAssignments"), ClipboardList, assignmentItems, weights.effA, summary.assignmentAvg, "bg-pink-50/60 text-pink-800"],
                ["QUIZ", t("studentGradesView.groupQuizzes"), CheckSquare, quizItems, weights.effQ, summary.quizAvg, "bg-violet-50/60 text-violet-800"],
              ] as const
            ).map(([key, label, Icon, items, eff, avg, cls]) =>
              items.length === 0 ? null : (
                <div key={key}>
                  <button
                    type="button"
                    onClick={() => toggleGroup(key)}
                    aria-expanded={!collapsedGroups.has(key)}
                    className={`flex w-full items-center gap-1.5 border-b border-slate-200 px-3.5 py-2.5 text-left text-[13px] font-bold ${cls}`}
                  >
                    <ChevronDown className={`h-4 w-4 transition-transform ${collapsedGroups.has(key) ? "-rotate-90" : ""}`} />
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                    <span className="font-medium opacity-70">· {fmtPct(eff)}</span>
                    <span className="ml-auto tabular-nums">{avg ?? "-"}</span>
                  </button>
                  {!collapsedGroups.has(key) && (
                    <ul className="divide-y divide-slate-100">
                      {items.map((item) => {
                        const feedback = item.grade?.feedback ? plainText(item.grade.feedback) : "";
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => setDetail({ item, tab: feedback ? "feedback" : "history" })}
                              className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition active:bg-slate-50"
                            >
                              <span className="min-w-0 flex-1">
                                <span className="block text-[13.5px] font-semibold leading-snug text-slate-800">{item.title}</span>
                                <span className="mt-0.5 block text-[11.5px] text-slate-600">
                                  {windowLabel(item, now, t)} · {t("studentGradesView.duePrefix", { date: formatDateTime(item.dueAt) })}
                                </span>
                                {feedback && (
                                  <span className="mt-1 flex items-center gap-1 text-[11.5px] font-medium text-brand">
                                    <MessageSquareText className="h-3.5 w-3.5" /> {t("studentGradesView.hasFeedback")}
                                  </span>
                                )}
                              </span>
                              {item.grade ? (
                                <span className="shrink-0 text-right">
                                  <span className={`block text-[16px] font-extrabold tabular-nums ${scoreToneClass(item.grade.scoreOn10)}`}>
                                    {item.grade.score}
                                    <span className="text-[11px] font-semibold text-slate-600">/{Number(item.maxScore)}</span>
                                  </span>
                                  {Number(item.maxScore) !== 10 && (
                                    <span className="block text-[11px] tabular-nums text-slate-600">
                                      {t("studentGradesView.on10Inline", { score: item.grade.scoreOn10 })}
                                    </span>
                                  )}
                                </span>
                              ) : (
                                <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-500">
                                  {t("studentGradesView.ungradedBadge")}
                                </span>
                              )}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              ),
            )}
            <div className="flex items-center gap-1.5 border-t-2 border-slate-200 bg-blue-50/60 px-3.5 py-3 text-[13.5px] font-bold text-brand">
              <Award className="h-4 w-4" /> {t("studentGradesView.courseFinalRow")}
              <span className="ml-auto text-[15px] tabular-nums">{summary.finalScore ?? "-"}</span>
            </div>
          </>
        )}
      </div>

      <div className="mt-4 hidden overflow-x-auto rounded-xl border border-slate-200 lg:block">
        <table className="w-full min-w-[860px] border-collapse text-left text-[13px]">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-[12px] font-semibold text-slate-600">
              <th className="min-w-[300px] border-r border-slate-200 px-4 py-3">{t("studentGradesView.colItem")}</th>
              <th className="border-r border-slate-200 px-3 py-3 text-right">{t("studentGradesView.colWeight")}</th>
              <th className="border-r border-slate-200 px-3 py-3 text-right">{t("studentGradesView.colScore")}</th>
              <th className="border-r border-slate-200 px-3 py-3 text-right">{t("studentGradesView.colScale10")}</th>
              {showClassAvg && <th className="border-r border-slate-200 px-3 py-3 text-right">{t("studentGradesView.colClassAvg")}</th>}
              <th className="px-3 py-3 text-center">{t("studentGradesView.colDetail")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.items.length === 0 ? (
              <tr>
                <td colSpan={colCount} className="px-4 py-10 text-center text-sm text-slate-400">
                  {t("studentGradesView.noPublishedItems")}
                </td>
              </tr>
            ) : (
              <>
                {assignmentItems.length > 0 &&
                  groupRow("ASSIGNMENT", t("studentGradesView.groupAssignments"), ClipboardList, assignmentItems.length, config.assignmentWeight, weights.effA, summary.assignmentAvg, classAverages.assignmentAvg, "bg-pink-50/50 text-pink-800")}
                {!collapsedGroups.has("ASSIGNMENT") && renderRows(assignmentItems)}
                {quizItems.length > 0 &&
                  groupRow("QUIZ", t("studentGradesView.groupQuizzes"), CheckSquare, quizItems.length, config.quizWeight, weights.effQ, summary.quizAvg, classAverages.quizAvg, "bg-violet-50/50 text-violet-800")}
                {!collapsedGroups.has("QUIZ") && renderRows(quizItems)}
              </>
            )}
          </tbody>
          {data.items.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-slate-200 bg-blue-50/60 font-bold text-brand">
                <td className="border-r border-slate-200 px-4 py-3">
                  <span className="inline-flex items-center gap-1.5">
                    <Award className="h-4 w-4" /> {t("studentGradesView.courseFinalRow")}
                  </span>
                </td>
                <td className="border-r border-slate-200 px-3 py-3 text-right tabular-nums">{summary.finalScore ? "100%" : "-"}</td>
                <td className="border-r border-slate-200 px-3 py-3" />
                <td className="border-r border-slate-200 px-3 py-3 text-right text-[14px] tabular-nums">{summary.finalScore ?? "-"}</td>
                {showClassAvg && (
                  <td className="border-r border-slate-200 px-3 py-3 text-right tabular-nums font-semibold text-slate-600">{classAverages.finalScore ?? "-"}</td>
                )}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {detail && (
        <GradeItemModal
          item={detail.item}
          initialTab={detail.tab}
          href={hrefOf(detail.item)}
          weight={weights.map.get(detail.item.id) ?? null}
          now={now}
          onClose={() => setDetail(null)}
        />
      )}

      {formulaOpen && (
        <FormulaModal data={data} effA={weights.effA} effQ={weights.effQ} onClose={() => setFormulaOpen(false)} />
      )}
    </div>
  );
}

function SummaryTile({ icon: Icon, iconCls, label, value, sub }: { icon: LucideIcon; iconCls: string; label: string; value: string | null; sub: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-2">
        <span className={`grid h-7 w-7 place-items-center rounded-lg ${iconCls}`}>
          <Icon className="h-4 w-4" />
        </span>
        <p className="text-[12.5px] font-semibold text-slate-500">{label}</p>
      </div>
      <p className={`mt-1.5 text-[22px] font-extrabold tabular-nums ${value ? scoreToneClass(value) : "text-slate-300"}`}>{value ?? "–"}</p>
      <p className="text-[11.5px] text-slate-600">{sub}</p>
    </div>
  );
}

function IconAction({
  icon: Icon,
  label,
  disabled,
  onClick,
  tone,
}: {
  icon: LucideIcon;
  label: string;
  disabled: boolean;
  onClick: () => void;
  tone: "blue" | "slate";
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`grid h-8 w-8 place-items-center rounded-lg transition disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent ${
        tone === "blue" ? "text-brand hover:bg-blue-50" : "text-slate-600 hover:bg-slate-100"
      }`}
    >
      <Icon className="h-4 w-4" />
    </button>
  );
}

export function GradeModal({
  icon: Icon,
  iconCls,
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = "max-w-xl",
}: {
  icon: LucideIcon;
  iconCls: string;
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
}) {
  const { t } = useI18n();
  const dialogRef = useDialogFocus();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      <button
        type="button"
        aria-label={t("common.close")}
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 animate-[confirmFade_150ms_ease-out] cursor-default bg-slate-900/50 backdrop-blur-[3px]"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        className={`relative flex max-h-[88vh] w-full ${width} animate-[confirmPop_180ms_cubic-bezier(0.16,1,0.3,1)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl shadow-slate-900/25`}
      >
        <div className="flex items-start gap-3 border-b border-slate-100 px-6 py-4">
          <span className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl ${iconCls}`}>
            <Icon className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <h4 className="text-[16px] font-bold leading-snug text-slate-900">{title}</h4>
            {subtitle && <div className="mt-0.5 text-[12.5px] text-slate-500">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3">
          {footer}
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            {t("common.close")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function GradeItemModal({
  item,
  initialTab,
  href,
  weight,
  now,
  onClose,
}: {
  item: MyCourseGradeItemDto;
  initialTab: DetailTab;
  href?: string;
  weight: { weight: number } | null;
  now: number;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [tab, setTab] = useState<DetailTab>(initialTab);
  const g = item.grade;
  const isQuiz = item.category === "QUIZ";
  const diff = g && item.classAverageOn10 ? Number(g.scoreOn10) - Number(item.classAverageOn10) : null;

  return (
    <GradeModal
      icon={isQuiz ? CheckSquare : ClipboardList}
      iconCls={isQuiz ? "bg-violet-50 text-violet-600" : "bg-pink-50 text-pink-600"}
      title={item.title}
      subtitle={
        <>
          {isQuiz ? t("studentGradesView.groupQuizzes") : t("studentGradesView.groupAssignments")} · {windowLabel(item, now, t)} ·{" "}
          {t("studentGradesView.duePrefix", { date: formatDateTime(item.dueAt) })}
        </>
      }
      onClose={onClose}
      footer={
        href && (
          <Link
            href={href}
            className="mr-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold text-brand transition hover:bg-blue-50"
          >
            <ExternalLink className="h-4 w-4" />
            {isQuiz ? t("studentGradesView.openQuizLink") : t("studentGradesView.openAssignmentLink")}
          </Link>
        )
      }
    >
      <div className={`grid gap-2 sm:gap-3 ${item.classAverageOn10 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3"}`}>
        <InfoCell label={t("studentGradesView.colScore")}>
          {g ? (
            <>
              <span className={`text-[20px] font-extrabold ${scoreToneClass(g.scoreOn10)}`}>{g.score}</span>
              <span className="text-[12px] text-slate-600"> / {Number(item.maxScore)}</span>
            </>
          ) : (
            <span className="text-[14px] font-semibold text-slate-400">{t("studentGradesView.ungradedBadge")}</span>
          )}
        </InfoCell>
        <InfoCell label={t("studentGradesView.colScale10")}>
          <span className={`text-[20px] font-extrabold ${g ? scoreToneClass(g.scoreOn10) : "text-slate-300"}`}>{g?.scoreOn10 ?? "–"}</span>
        </InfoCell>
        {item.classAverageOn10 && (
          <InfoCell label={t("studentGradesView.classAvgOn10Label")}>
            <span className="text-[20px] font-extrabold text-slate-700">{item.classAverageOn10}</span>
            {diff !== null && (
              <span className={`ml-1 text-[11.5px] font-semibold ${diff >= 0 ? "text-emerald-600" : "text-rose-600"}`}>
                {diff >= 0 ? "+" : ""}
                {fmt2(diff)}
              </span>
            )}
          </InfoCell>
        )}
        <InfoCell label={t("studentGradesView.colWeight")}>
          <span className="text-[20px] font-extrabold text-brand">{weight ? fmtPct(weight.weight) : "–"}</span>
        </InfoCell>
      </div>

      {g && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-[12.5px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            {g.gradingMethod === "AUTO" ? <Sparkles className="h-3.5 w-3.5 text-violet-500" /> : <UserRound className="h-3.5 w-3.5 text-brand" />}
            {g.gradingMethod === "AUTO"
              ? t("studentGradesView.autoGraded")
              : t("studentGradesView.gradedByTeacher", { name: g.gradedBy ?? t("studentGradesView.teacherFallback") })}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-slate-400" /> {formatDateTime(g.gradedAt)}
          </span>
          {g.overridden && (
            <span className="rounded-md border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[11.5px] font-semibold text-amber-700">
              {t("studentGradesView.teacherAdjustedBadge")}
            </span>
          )}
        </div>
      )}

      <div className="mt-4 flex gap-1 border-b border-slate-200">
        {(
          [
            ["feedback", t("studentGradesView.tabFeedback"), MessageSquareText],
            ["history", t("studentGradesView.tabHistory", { count: item.history.length }), History],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-[13px] font-semibold transition ${
              tab === key ? "border-brand text-brand" : "border-transparent text-slate-500 hover:text-slate-800"
            }`}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>

      <div className="pt-4">
        {tab === "feedback" ? (
          g?.feedback ? (
            <div className="rounded-xl border border-slate-200 border-l-4 border-l-brand bg-white p-4">
              <RichContent html={g.feedback} className="!text-[13.5px] leading-relaxed text-slate-700" />
              <p className="mt-3 flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[12px] text-slate-600">
                <UserRound className="h-3.5 w-3.5" />
                {g.gradedBy ?? (g.gradingMethod === "AUTO" ? t("studentGradesView.systemFallback") : t("studentGradesView.teacherFallback"))} ·{" "}
                {formatDateTime(g.gradedAt)}
              </p>
            </div>
          ) : (
            <EmptyNote
              icon={MessageSquareText}
              text={g ? t("studentGradesView.noFeedbackYet") : t("studentGradesView.itemUngradedNote")}
            />
          )
        ) : (
          <HistoryTimeline entries={item.history} />
        )}
      </div>
    </GradeModal>
  );
}

function InfoCell({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200 px-3 py-2.5">
      <p className="text-[11.5px] font-semibold text-slate-500">{label}</p>
      <p className="mt-0.5 tabular-nums">{children}</p>
    </div>
  );
}

function EmptyNote({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-slate-200 px-4 py-8 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-400">
        <Icon className="h-5 w-5" />
      </span>
      <p className="mt-2 text-[13px] text-slate-500">{text}</p>
    </div>
  );
}

export function HistoryTimeline({ entries }: { entries: GradeHistoryEntryDto[] }) {
  const { t } = useI18n();
  if (entries.length === 0) return <EmptyNote icon={History} text={t("studentGradesView.noHistoryEntries")} />;
  return (
    <ol className="relative ml-2 space-y-3 border-l-2 border-slate-100 pl-5">
      {entries.map((h, idx) => {
        const removed = h.newScore === null;
        const first = h.oldScore === null;
        const delta = first || removed ? null : Number(h.newScore) - Number(h.oldScore);
        const feedbackChanged = (h.oldFeedback ?? "") !== (h.newFeedback ?? "");
        const isSystem = h.actorType === "SYSTEM";
        return (
          <li key={h.id} className="relative">
            <span
              className={`absolute -left-[27px] top-3 h-3 w-3 rounded-full border-2 border-white ring-2 ${
                idx === 0 ? "bg-brand ring-blue-100" : "bg-slate-300 ring-slate-100"
              }`}
            />
            <div className="rounded-xl border border-slate-200 px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[13.5px] font-bold tabular-nums text-slate-800">
                  {removed ? (
                    <>
                      <span className="text-slate-400 line-through decoration-slate-300">{h.oldScore}</span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">
                        {t("studentGradesView.scoreRemoved")}
                      </span>
                    </>
                  ) : first ? (
                    <>{t("studentGradesView.firstGraded", { score: h.newScore ?? "" })}</>
                  ) : (
                    <>
                      <span className="text-slate-400 line-through decoration-slate-300">{h.oldScore}</span>
                      <span className="text-slate-300">→</span>
                      {h.newScore}
                    </>
                  )}
                  {delta !== null && delta !== 0 && (
                    <span
                      className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                        delta > 0 ? "bg-emerald-50 text-emerald-700" : "bg-rose-50 text-rose-700"
                      }`}
                    >
                      {delta > 0 ? "+" : ""}
                      {fmt2(delta)}
                    </span>
                  )}
                  {idx === 0 && !removed && (
                    <span className="rounded-md bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-brand">
                      {t("studentGradesView.currentBadge")}
                    </span>
                  )}
                </span>
                <span className="text-[12px] tabular-nums text-slate-600">{formatDateTime(h.changedAt)}</span>
              </div>
              {h.actorName && (
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-slate-500">
                  <span
                    className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${
                      isSystem ? "bg-violet-50 text-violet-700" : "bg-slate-100 text-slate-700"
                    }`}
                  >
                    {isSystem ? <Sparkles className="h-3 w-3" /> : <UserRound className="h-3 w-3" />}
                    {h.actorName}
                  </span>
                  {h.reason && <span>{h.reason}</span>}
                  {feedbackChanged && !first && <span className="text-brand">{t("studentGradesView.feedbackUpdatedSuffix")}</span>}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function FormulaModal({ data, effA, effQ, onClose }: { data: MyCourseGradesResponse; effA: number; effQ: number; onClose: () => void }) {
  const { t } = useI18n();
  const { summary, config } = data;
  const a = summary.assignmentAvg;
  const q = summary.quizAvg;
  const parts: string[] = [];
  if (a !== null && effA > 0) parts.push(`${a} × ${fmtPct(effA)}`);
  if (q !== null && effQ > 0) parts.push(`${q} × ${fmtPct(effQ)}`);

  return (
    <GradeModal
      icon={Calculator}
      iconCls="bg-blue-50 text-brand"
      title={t("studentGradesView.formulaModalTitle")}
      subtitle={data.course.name}
      onClose={onClose}
      width="max-w-lg"
    >
      <ol className="space-y-3 text-[13.5px] text-slate-700">
        <Step n={1} title={t("studentGradesView.step1Title")}>
          {t("studentGradesView.step1Body")}
        </Step>
        <Step n={2} title={t("studentGradesView.step2Title")}>
          {config.aggregation === "TOTAL_POINTS" ? t("studentGradesView.step2TotalPoints") : t("studentGradesView.step2MeanPercent")}{" "}
          {config.missingAsZero ? t("studentGradesView.step2MissingZero") : t("studentGradesView.step2GradedOnly")}
        </Step>
        <Step n={3} title={t("studentGradesView.step3Title")}>
          {t("studentGradesView.step3Body", {
            aWeight: fmtPct(Number(config.assignmentWeight)),
            qWeight: fmtPct(Number(config.quizWeight)),
          })}
        </Step>
      </ol>

      <div className="mt-4 rounded-xl border border-blue-200 bg-blue-50/60 p-4">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{t("studentGradesView.yourScoreHeading")}</p>
        {summary.finalScore ? (
          <p className="mt-1 text-[15px] font-semibold tabular-nums text-slate-800">
            {parts.join(" + ")} = <span className="text-[20px] font-extrabold text-brand">{summary.finalScore}</span>
          </p>
        ) : (
          <p className="mt-1 text-[13.5px] text-slate-500">{t("studentGradesView.noGradedItemsYet")}</p>
        )}
        {summary.gradedCount < summary.itemCount && summary.finalScore && (
          <p className="mt-1 text-[12px] text-amber-700">
            {t("studentGradesView.remainingItemsHint", { count: summary.itemCount - summary.gradedCount })}
          </p>
        )}
      </div>
    </GradeModal>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-[12px] font-bold text-white">{n}</span>
      <div>
        <p className="font-semibold text-slate-900">{title}</p>
        <p className="mt-0.5 text-[13px] text-slate-600">{children}</p>
      </div>
    </li>
  );
}
