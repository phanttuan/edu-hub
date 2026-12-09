"use client";

import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Award, Calculator, CheckSquare, ClipboardList, Loader2, TrendingDown, TrendingUp, type LucideIcon } from "lucide-react";
import { cn } from "@/components/ui";
import { isForbiddenError } from "@/lib/api/http-client";
import AccessDenied from "@/app/components/common/AccessDenied";
import { fetchMyCourseGrades } from "@/lib/api/gradebook-api";
import { queryKeys } from "@/lib/query/keys";
import type { MyCourseGradeItemDto } from "@/lib/types/gradebook";
import { useI18n } from "@/lib/i18n";
import { FormulaModal, GradeItemModal } from "./grades/GradeItemModal";
import { StudentGradesList, StudentGradesTable } from "./grades/StudentGradesTable";
import { activityHrefOf, computeGradeWeights, fixed2, rankOf, scoreToneClass, weightPct, type DetailTab, type GroupKey } from "./grades/student-grades-logic";

// Giữ đường dẫn cũ cho nơi nhập các phần dùng chung (NC-C3: mã đã tách sang ./grades/)
export { GradeItemModal } from "./grades/GradeItemModal";
export { GradeModal, HistoryTimeline } from "./grades/GradeModal";
export { computeGradeWeights, type DetailTab } from "./grades/student-grades-logic";

interface StudentGradesViewProps {
  courseId: string;
  coursePath: string;
}

/** Tab "Điểm số" của học viên trong một khóa học: tổng kết, điểm từng hoạt động, cách tính điểm */
export default function StudentGradesView({ courseId, coursePath }: StudentGradesViewProps) {
  const { t } = useI18n();
  const query = useQuery({
    queryKey: queryKeys.gradebook.mineByCourse(courseId),
    queryFn: ({ signal }) => fetchMyCourseGrades(courseId, signal),
    staleTime: 0,
  });
  const data = query.data;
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

  const weights = useMemo(() => (data ? computeGradeWeights(data) : null), [data]);

  if (query.isPending) {
    return (
      <div className="rounded-xl border border-line bg-white p-12 text-center shadow-xs" role="status">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-brand" aria-hidden />
        <p className="text-sm font-medium text-slate-600">{t("studentGradesView.loading")}</p>
      </div>
    );
  }
  const error = query.error ? query.error.message || t("studentGradesView.loadFailed") : "";
  if (query.error && isForbiddenError(query.error)) {
    return <AccessDenied variant="inline" message={error} backHref={coursePath} backLabel={t("studentGradesView.backToCourse")} />;
  }
  if (error || !data || !weights) {
    return (
      <div className="rounded-xl border border-line bg-white p-8 text-center shadow-xs">
        <p role="alert" className="font-semibold text-danger">
          {error || t("studentGradesView.cannotDisplay")}
        </p>
      </div>
    );
  }

  const heading = (
    <h3 className="flex items-center gap-2 text-[18px] font-bold text-slate-900">
      <Award className="h-5 w-5 text-brand" aria-hidden />
      {t("studentGradesView.heading")}
    </h3>
  );

  if (data.items.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-white p-5 shadow-xs sm:p-6">
        <div className="border-b border-line pb-4">{heading}</div>
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <p className="text-[14px] font-semibold text-slate-700">{t("studentGradesView.emptyTitle")}</p>
          <p className="mt-1 text-[13px] text-slate-500">{t("studentGradesView.emptySub")}</p>
        </div>
      </div>
    );
  }

  const { summary, classAverages, config } = data;
  const rank = rankOf(summary.finalScore, t);
  const provisional = summary.finalScore !== null && summary.gradedCount < summary.itemCount;
  const finalDiff =
    summary.finalScore !== null && classAverages.finalScore !== null ? Number(summary.finalScore) - Number(classAverages.finalScore) : null;
  const gradedPct = summary.itemCount ? Math.round((summary.gradedCount / summary.itemCount) * 100) : 0;
  const openDetail = (item: MyCourseGradeItemDto, tab: DetailTab) => setDetail({ item, tab });
  const listProps = { data, weights, now, collapsed: collapsedGroups, onToggleGroup: toggleGroup, onOpenDetail: openDetail };

  return (
    <div className="rounded-xl border border-line bg-white p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
        {heading}
        <button
          type="button"
          onClick={() => setFormulaOpen(true)}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-brand bg-white px-3 text-[13px] font-semibold text-brand transition hover:bg-brand-soft"
        >
          <Calculator className="h-4 w-4" aria-hidden />
          {t("studentGradesView.formulaBtn")}
        </button>
      </div>

      <div
        className={cn(
          "mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2",
          summary.assignmentItemCount > 0 && summary.quizItemCount > 0 ? "lg:grid-cols-[1.35fr_1fr_1fr_1fr]" : "lg:grid-cols-[1.35fr_1fr_1fr]",
        )}
      >
        <div className="flex items-center gap-4 rounded-xl border border-brand/30 bg-gradient-to-br from-brand-soft to-white p-4">
          <div className="grid h-[72px] w-[72px] shrink-0 place-items-center rounded-full border-4 border-brand/15 bg-white">
            <span className={cn("text-[22px] font-extrabold tabular-nums", summary.finalScore ? "text-brand" : "text-slate-500")}>{summary.finalScore ?? "–"}</span>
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
                <span className={cn("rounded-md border px-2 py-0.5 text-[12px] font-bold", rank.cls)}>{rank.label}</span>
              ) : (
                <span className="text-[12.5px] text-slate-600">{t("studentGradesView.noGradeYet")}</span>
              )}
              {provisional && (
                <span
                  className="rounded-md border border-warning/30 bg-warning-soft px-2 py-0.5 text-[11.5px] font-semibold text-amber-800"
                  title={t("studentGradesView.provisionalBadgeTitle")}
                >
                  {t("studentGradesView.provisionalBadge")}
                </span>
              )}
            </div>
            {finalDiff !== null && (
              <p className={cn("mt-1 flex items-center gap-1 text-[12px] font-medium", finalDiff >= 0 ? "text-emerald-700" : "text-danger")}>
                {finalDiff >= 0 ? <TrendingUp className="h-3.5 w-3.5" aria-hidden /> : <TrendingDown className="h-3.5 w-3.5" aria-hidden />}
                {t("studentGradesView.vsClassAvg", { diff: `${finalDiff >= 0 ? "+" : ""}${fixed2(finalDiff)}`, avg: classAverages.finalScore })}
              </p>
            )}
          </div>
        </div>

        {summary.assignmentItemCount > 0 && (
          <SummaryTile
            icon={ClipboardList}
            iconCls="bg-pink-50 text-pink-600"
            label={t("studentGradesView.avgAssignmentsTile", { weight: weightPct(weights.effA) })}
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
            label={t("studentGradesView.avgQuizzesTile", { weight: weightPct(weights.effQ) })}
            value={summary.quizAvg}
            sub={`${t("studentGradesView.gradedRatioSub", { graded: summary.quizGradedCount, total: summary.quizItemCount })}${
              classAverages.quizAvg ? t("studentGradesView.classSubSuffix", { avg: classAverages.quizAvg }) : ""
            }`}
          />
        )}
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-[12.5px] font-semibold text-slate-500">{t("studentGradesView.progressTile")}</p>
          <p className="mt-1 text-[22px] font-extrabold tabular-nums text-slate-900">
            {summary.gradedCount}
            <span className="text-[14px] font-semibold text-slate-500">{t("studentGradesView.itemsUnit", { total: summary.itemCount })}</span>
          </p>
          <div
            className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100"
            role="progressbar"
            aria-label={t("studentGradesView.progressTile")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={gradedPct}
          >
            <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${gradedPct}%` }} />
          </div>
        </div>
      </div>

      <StudentGradesList {...listProps} />
      <StudentGradesTable {...listProps} coursePath={coursePath} />

      {detail && (
        <GradeItemModal
          item={detail.item}
          initialTab={detail.tab}
          href={activityHrefOf(coursePath, detail.item)}
          weight={weights.map.get(detail.item.id) ?? null}
          now={now}
          onClose={() => setDetail(null)}
        />
      )}
      {formulaOpen && <FormulaModal data={data} effA={weights.effA} effQ={weights.effQ} onClose={() => setFormulaOpen(false)} />}
    </div>
  );
}

function SummaryTile({ icon: Icon, iconCls, label, value, sub }: { icon: LucideIcon; iconCls: string; label: string; value: string | null; sub: string }) {
  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <div className="flex items-center gap-2">
        <span className={cn("grid h-7 w-7 place-items-center rounded-lg", iconCls)}>
          <Icon className="h-4 w-4" aria-hidden />
        </span>
        <p className="text-[12.5px] font-semibold text-slate-500">{label}</p>
      </div>
      <p className={cn("mt-1.5 text-[22px] font-extrabold tabular-nums", value ? scoreToneClass(value) : "text-slate-500")}>{value ?? "–"}</p>
      <p className="text-[11.5px] text-slate-600">{sub}</p>
    </div>
  );
}
