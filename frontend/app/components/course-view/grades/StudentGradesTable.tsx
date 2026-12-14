"use client";

import Link from "next/link";
import { Award, CheckSquare, ChevronDown, ClipboardList, Clock, History, MessageSquareText, type LucideIcon } from "lucide-react";
import { cn } from "@/components/ui";
import { formatDateAndTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import type { MyCourseGradeItemDto, MyCourseGradesResponse } from "@/lib/types/gradebook";
import { activityHrefOf, plainText, scoreToneClass, weightPct, windowLabel, type DetailTab, type GroupKey, type computeGradeWeights } from "./student-grades-logic";

interface TableProps {
  data: MyCourseGradesResponse;
  weights: ReturnType<typeof computeGradeWeights>;
  coursePath: string;
  now: number;
  collapsed: Set<GroupKey>;
  onToggleGroup: (key: GroupKey) => void;
  onOpenDetail: (item: MyCourseGradeItemDto, tab: DetailTab) => void;
}

const GROUP_CLS: Record<GroupKey, string> = {
  ASSIGNMENT: "bg-pink-50/60 text-pink-800",
  QUIZ: "bg-violet-50/60 text-violet-800",
};

/** Bảng điểm theo nhóm trên màn hình rộng (≥ lg) */
export function StudentGradesTable({ data, weights, coursePath, now, collapsed, onToggleGroup, onOpenDetail }: TableProps) {
  const { t } = useI18n();
  const { summary, classAverages, config } = data;
  const showClassAvg = classAverages.finalScore !== null || data.items.some((i) => i.classAverageOn10 !== null);
  const groups = [
    { key: "ASSIGNMENT" as const, label: t("studentGradesView.groupAssignments"), Icon: ClipboardList, weight: config.assignmentWeight, eff: weights.effA, avg: summary.assignmentAvg, classAvg: classAverages.assignmentAvg },
    { key: "QUIZ" as const, label: t("studentGradesView.groupQuizzes"), Icon: CheckSquare, weight: config.quizWeight, eff: weights.effQ, avg: summary.quizAvg, classAvg: classAverages.quizAvg },
  ];

  const renderRow = (item: MyCourseGradeItemDto) => {
    const w = weights.map.get(item.id);
    const feedbackText = item.grade?.feedback ? plainText(item.grade.feedback) : "";
    const hasFeedback = Boolean(feedbackText || (item.grade?.feedback && /<img\b/i.test(item.grade.feedback)));
    return (
      // Bấm cả dòng để mở chi tiết (tiện cho chuột); bàn phím dùng hai nút ở cột cuối
      <tr key={item.id} onClick={() => onOpenDetail(item, hasFeedback ? "feedback" : "history")} className="cursor-pointer transition hover:bg-slate-50/90">
        <td className="border-r border-slate-100 px-4 py-3">
          <Link href={activityHrefOf(coursePath, item)} onClick={(e) => e.stopPropagation()} className="font-semibold text-brand hover:underline">
            {item.title}
          </Link>
          <span className="mt-0.5 block text-[11.5px] text-slate-600">
            {windowLabel(item, now, t)} · {t("studentGradesView.duePrefix", { date: formatDateAndTime(item.dueAt) })}
          </span>
          {hasFeedback && (
            <span className="mt-1 flex items-start gap-1.5 text-[12px] text-slate-500">
              <MessageSquareText className="mt-0.5 h-3.5 w-3.5 shrink-0 text-brand" aria-hidden />
              <span className="line-clamp-1 italic">{feedbackText || t("studentGradesView.hasFeedback")}</span>
            </span>
          )}
        </td>
        <td className="border-r border-slate-100 px-3 py-3 text-center tabular-nums text-slate-600">{w ? weightPct(w.weight) : <span className="text-slate-500">-</span>}</td>
        <td className="border-r border-slate-100 px-3 py-3 text-center tabular-nums">
          {item.grade ? (
            <>
              <span className={cn("font-semibold", scoreToneClass(item.grade.scoreOn10))}>{item.grade.score}</span>
              <span className="text-[11px] text-slate-600"> / {Number(item.maxScore)}</span>
            </>
          ) : item.gradeHidden ? (
            <StatusChip icon={Clock}>{t("studentGradesView.pendingRelease")}</StatusChip>
          ) : item.missing ? (
            <span
              className="inline-flex items-center gap-1 rounded-md bg-danger-soft px-2 py-0.5 text-[11.5px] font-semibold text-danger"
              title={config.missingAsZero ? t("studentGradesView.missingZeroTitle") : t("studentGradesView.missingUnscoredTitle")}
            >
              {t("studentGradesView.missingBadge")}
              {config.missingAsZero ? t("studentGradesView.missingZeroSuffix") : ""}
            </span>
          ) : (
            <StatusChip icon={Clock}>{t("studentGradesView.ungradedBadge")}</StatusChip>
          )}
        </td>
        <td className="border-r border-slate-100 px-3 py-3 text-center font-semibold tabular-nums">
          {item.grade ? <span className={scoreToneClass(item.grade.scoreOn10)}>{item.grade.scoreOn10}</span> : <span className="font-normal text-slate-500">-</span>}
        </td>
        {showClassAvg && (
          <td
            className="border-r border-slate-100 px-3 py-3 text-center tabular-nums text-slate-500"
            title={
              item.classAverage
                ? t("studentGradesView.classAvgTitle", { avg: item.classAverage, max: item.maxScore })
                : item.classAverageHidden
                  ? t("studentGradesView.classAvgHiddenTitle", { min: classAverages.minGradedStudents })
                  : undefined
            }
          >
            {item.classAverageOn10 ?? <span className="text-slate-500">-</span>}
          </td>
        )}
        <td className="px-3 py-3">
          <span className="flex items-center justify-center gap-1">
            <IconAction
              icon={MessageSquareText}
              label={hasFeedback ? t("studentGradesView.viewFeedbackAria") : t("studentGradesView.noFeedbackAria")}
              disabled={!hasFeedback}
              onClick={() => onOpenDetail(item, "feedback")}
              tone="blue"
            />
            <IconAction
              icon={History}
              label={item.history.length ? t("studentGradesView.historyCountAria", { count: item.history.length }) : t("studentGradesView.noHistoryAria")}
              disabled={item.history.length === 0}
              onClick={() => onOpenDetail(item, "history")}
              tone="slate"
            />
          </span>
        </td>
      </tr>
    );
  };

  return (
    <div className="mt-4 hidden overflow-x-auto rounded-xl border border-line lg:block">
      <table className="w-full min-w-[860px] border-collapse text-left text-[13px]">
        <thead>
          <tr className="border-b border-line bg-slate-50 text-[12px] font-semibold text-slate-600">
            <th scope="col" className="min-w-[300px] border-r border-line px-4 py-3">{t("studentGradesView.colItem")}</th>
            <th scope="col" className="border-r border-line px-3 py-3 text-center">{t("studentGradesView.colWeight")}</th>
            <th scope="col" className="border-r border-line px-3 py-3 text-center">{t("studentGradesView.colScore")}</th>
            <th scope="col" className="border-r border-line px-3 py-3 text-center">{t("studentGradesView.colScale10")}</th>
            {showClassAvg && <th scope="col" className="border-r border-line px-3 py-3 text-center">{t("studentGradesView.colClassAvg")}</th>}
            <th scope="col" className="px-3 py-3 text-center">{t("studentGradesView.colDetail")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {groups.map((g) => {
            const items = data.items.filter((i) => i.category === g.key);
            if (items.length === 0) return null;
            const isCollapsed = collapsed.has(g.key);
            return [
              <tr
                key={`group-${g.key}`}
                onClick={() => onToggleGroup(g.key)}
                className={cn("cursor-pointer select-none border-y border-line text-[12.5px] font-bold transition hover:brightness-[0.98]", GROUP_CLS[g.key])}
              >
                <td className="border-r border-line px-4 py-2.5">
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleGroup(g.key);
                    }}
                    className="inline-flex items-center gap-1.5 rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <ChevronDown className={cn("h-4 w-4 transition-transform duration-200", isCollapsed && "-rotate-90")} aria-hidden />
                    <g.Icon className="h-3.5 w-3.5" aria-hidden />
                    {g.label}
                    <span className="font-medium">({items.length})</span>
                  </button>
                </td>
                <td
                  className="border-r border-line px-3 py-2.5 text-center tabular-nums"
                  title={Number(g.weight) !== g.eff ? t("studentGradesView.configuredNormalizedTitle", { weight: weightPct(Number(g.weight)) }) : undefined}
                >
                  {weightPct(g.eff)}
                </td>
                <td className="border-r border-line px-3 py-2.5" />
                <td className="border-r border-line px-3 py-2.5 text-center tabular-nums">{g.avg ?? <span className="font-normal">-</span>}</td>
                {showClassAvg && <td className="border-r border-line px-3 py-2.5 text-center font-semibold tabular-nums">{g.classAvg ?? "-"}</td>}
                <td className="px-3 py-2.5 text-center text-[11.5px] font-medium">
                  {isCollapsed ? t("studentGradesView.expand") : t("studentGradesView.collapse")}
                </td>
              </tr>,
              ...(isCollapsed ? [] : items.map(renderRow)),
            ];
          })}
        </tbody>
        <tfoot>
          <tr className="border-t-2 border-line bg-brand-soft/60 font-bold text-brand">
            <th scope="row" className="border-r border-line px-4 py-3 text-left">
              <span className="inline-flex items-center gap-1.5">
                <Award className="h-4 w-4" aria-hidden /> {t("studentGradesView.courseFinalRow")}
              </span>
            </th>
            <td className="border-r border-line px-3 py-3 text-center tabular-nums">{summary.finalScore ? "100%" : "-"}</td>
            <td className="border-r border-line px-3 py-3" />
            <td className="border-r border-line px-3 py-3 text-center text-[14px] tabular-nums">{summary.finalScore ?? "-"}</td>
            {showClassAvg && <td className="border-r border-line px-3 py-3 text-center font-semibold tabular-nums text-slate-600">{classAverages.finalScore ?? "-"}</td>}
            <td />
          </tr>
        </tfoot>
      </table>
    </div>
  );
}

/** Danh sách điểm theo nhóm trên màn hình hẹp (< lg) */
export function StudentGradesList({ data, weights, now, collapsed, onToggleGroup, onOpenDetail }: Omit<TableProps, "coursePath">) {
  const { t } = useI18n();
  const { summary } = data;
  const groups = [
    { key: "ASSIGNMENT" as const, label: t("studentGradesView.groupAssignments"), Icon: ClipboardList, eff: weights.effA, avg: summary.assignmentAvg },
    { key: "QUIZ" as const, label: t("studentGradesView.groupQuizzes"), Icon: CheckSquare, eff: weights.effQ, avg: summary.quizAvg },
  ];
  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-line lg:hidden">
      {groups.map(({ key, label, Icon, eff, avg }) => {
        const items = data.items.filter((i) => i.category === key);
        if (items.length === 0) return null;
        const isCollapsed = collapsed.has(key);
        return (
          <div key={key}>
            <button
              type="button"
              onClick={() => onToggleGroup(key)}
              aria-expanded={!isCollapsed}
              className={cn("flex w-full items-center gap-1.5 border-b border-line px-3.5 py-2.5 text-left text-[13px] font-bold", GROUP_CLS[key])}
            >
              <ChevronDown className={cn("h-4 w-4 transition-transform", isCollapsed && "-rotate-90")} aria-hidden />
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {label}
              <span className="font-medium">· {weightPct(eff)}</span>
              <span className="ml-auto tabular-nums">{avg ?? "-"}</span>
            </button>
            {!isCollapsed && (
              <ul className="divide-y divide-slate-100">
                {items.map((item) => {
                  const feedbackText = item.grade?.feedback ? plainText(item.grade.feedback) : "";
                  const hasFeedback = Boolean(feedbackText || (item.grade?.feedback && /<img\b/i.test(item.grade.feedback)));
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => onOpenDetail(item, hasFeedback ? "feedback" : "history")}
                        className="flex w-full items-center gap-3 px-3.5 py-3 text-left transition active:bg-slate-50"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-[13.5px] font-semibold leading-snug text-slate-800">{item.title}</span>
                          <span className="mt-0.5 block text-[11.5px] text-slate-600">
                            {windowLabel(item, now, t)} · {t("studentGradesView.duePrefix", { date: formatDateAndTime(item.dueAt) })}
                          </span>
                          {hasFeedback && (
                            <span className="mt-1 flex items-center gap-1 text-[11.5px] font-medium text-brand">
                              <MessageSquareText className="h-3.5 w-3.5" aria-hidden /> {t("studentGradesView.hasFeedback")}
                            </span>
                          )}
                        </span>
                        {item.grade ? (
                          <span className="shrink-0 text-right">
                            <span className={cn("block text-[16px] font-extrabold tabular-nums", scoreToneClass(item.grade.scoreOn10))}>
                              {item.grade.score}
                              <span className="text-[11px] font-semibold text-slate-600">/{Number(item.maxScore)}</span>
                            </span>
                            {Number(item.maxScore) !== 10 && (
                              <span className="block text-[11px] tabular-nums text-slate-600">{t("studentGradesView.on10Inline", { score: item.grade.scoreOn10 })}</span>
                            )}
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-500">{t("studentGradesView.ungradedBadge")}</span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
      <div className="flex items-center gap-1.5 border-t-2 border-line bg-brand-soft/60 px-3.5 py-3 text-[13.5px] font-bold text-brand">
        <Award className="h-4 w-4" aria-hidden /> {t("studentGradesView.courseFinalRow")}
        <span className="ml-auto text-[15px] tabular-nums">{summary.finalScore ?? "-"}</span>
      </div>
    </div>
  );
}

function StatusChip({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11.5px] font-medium text-slate-600">
      <Icon className="h-3 w-3" aria-hidden /> {children}
    </span>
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
      onClick={(e) => {
        // Không để sự kiện lan lên dòng (dòng cũng mở chi tiết, nhưng ở tab khác)
        e.stopPropagation();
        onClick();
      }}
      title={label}
      aria-label={label}
      className={cn(
        "grid h-8 w-8 place-items-center rounded-lg transition disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent",
        tone === "blue" ? "text-brand hover:bg-brand-soft" : "text-slate-600 hover:bg-slate-100",
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
    </button>
  );
}
