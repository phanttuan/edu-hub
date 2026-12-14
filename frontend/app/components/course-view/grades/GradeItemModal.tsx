"use client";

import { useId, useState, type ReactNode } from "react";
import Link from "next/link";
import { Calculator, CheckSquare, ClipboardList, Clock, ExternalLink, MessageSquareText, Sparkles, UserRound } from "lucide-react";
import { TabPanel, Tabs, cn } from "@/components/ui";
import RichContent from "@/components/content/RichContent";
import { formatDateAndTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import type { MyCourseGradeItemDto, MyCourseGradesResponse } from "@/lib/types/gradebook";
import { EmptyNote, GradeModal, HistoryTimeline } from "./GradeModal";
import { fixed2, scoreToneClass, weightPct, windowLabel, type DetailTab } from "./student-grades-logic";

/** Chi tiết một đầu điểm của học viên: điểm, thang 10, trung bình lớp, trọng số + tab Nhận xét / Lịch sử */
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
  const tabsId = useId();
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
          {t("studentGradesView.duePrefix", { date: formatDateAndTime(item.dueAt) })}
        </>
      }
      onClose={onClose}
      footer={
        href && (
          <Link
            href={href}
            className="mr-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold text-brand transition hover:bg-brand-soft"
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            {isQuiz ? t("studentGradesView.openQuizLink") : t("studentGradesView.openAssignmentLink")}
          </Link>
        )
      }
    >
      <div className={cn("grid gap-2 sm:gap-3", item.classAverageOn10 ? "grid-cols-2 sm:grid-cols-4" : "grid-cols-3")}>
        <InfoCell label={t("studentGradesView.colScore")}>
          {g ? (
            <>
              <span className={cn("text-[20px] font-extrabold", scoreToneClass(g.scoreOn10))}>{g.score}</span>
              <span className="text-[12px] text-slate-600"> / {Number(item.maxScore)}</span>
            </>
          ) : (
            <span className="text-[14px] font-semibold text-slate-500">{t("studentGradesView.ungradedBadge")}</span>
          )}
        </InfoCell>
        <InfoCell label={t("studentGradesView.colScale10")}>
          <span className={cn("text-[20px] font-extrabold", g ? scoreToneClass(g.scoreOn10) : "text-slate-500")}>{g?.scoreOn10 ?? "–"}</span>
        </InfoCell>
        {item.classAverageOn10 && (
          <InfoCell label={t("studentGradesView.classAvgOn10Label")}>
            <span className="text-[20px] font-extrabold text-slate-700">{item.classAverageOn10}</span>
            {diff !== null && (
              <span className={cn("ml-1 text-[11.5px] font-semibold", diff >= 0 ? "text-emerald-700" : "text-danger")}>
                {diff >= 0 ? "+" : ""}
                {fixed2(diff)}
              </span>
            )}
          </InfoCell>
        )}
        <InfoCell label={t("studentGradesView.colWeight")}>
          <span className="text-[20px] font-extrabold text-brand">{weight ? weightPct(weight.weight) : "–"}</span>
        </InfoCell>
      </div>

      {g && (
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-[12.5px] text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            {g.gradingMethod === "AUTO" ? <Sparkles className="h-3.5 w-3.5 text-violet-500" aria-hidden /> : <UserRound className="h-3.5 w-3.5 text-brand" aria-hidden />}
            {g.gradingMethod === "AUTO"
              ? t("studentGradesView.autoGraded")
              : t("studentGradesView.gradedByTeacher", { name: g.gradedBy ?? t("studentGradesView.teacherFallback") })}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden /> {formatDateAndTime(g.gradedAt)}
          </span>
          {g.overridden && (
            <span className="rounded-md border border-warning/30 bg-warning-soft px-1.5 py-0.5 text-[11.5px] font-semibold text-amber-800">
              {t("studentGradesView.teacherAdjustedBadge")}
            </span>
          )}
        </div>
      )}

      <Tabs
        className="mt-4"
        label={item.title}
        idBase={tabsId}
        value={tab}
        onChange={setTab}
        items={[
          { key: "feedback", label: t("studentGradesView.tabFeedback") },
          { key: "history", label: t("studentGradesView.tabHistory", { count: item.history.length }) },
        ]}
      />

      <TabPanel idBase={tabsId} tabKey="feedback" active={tab === "feedback"} className="pt-4">
        {g?.feedback ? (
          <div className="rounded-xl border border-line border-l-4 border-l-brand bg-white p-4">
            <RichContent html={g.feedback} className="rich-feedback !text-[13.5px] leading-relaxed text-slate-700" />
            <p className="mt-3 flex items-center gap-1.5 border-t border-slate-100 pt-2 text-[12px] text-slate-600">
              <UserRound className="h-3.5 w-3.5" aria-hidden />
              {g.gradedBy ?? (g.gradingMethod === "AUTO" ? t("studentGradesView.systemFallback") : t("studentGradesView.teacherFallback"))} ·{" "}
              {formatDateAndTime(g.gradedAt)}
            </p>
          </div>
        ) : (
          <EmptyNote icon={MessageSquareText} text={g ? t("studentGradesView.noFeedbackYet") : t("studentGradesView.itemUngradedNote")} />
        )}
      </TabPanel>
      <TabPanel idBase={tabsId} tabKey="history" active={tab === "history"} className="pt-4">
        <HistoryTimeline entries={item.history} />
      </TabPanel>
    </GradeModal>
  );
}

function InfoCell({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-line px-3 py-2.5">
      <p className="text-[11.5px] font-semibold text-slate-500">{label}</p>
      <p className="mt-0.5 tabular-nums">{children}</p>
    </div>
  );
}

/** Cách tính điểm tổng kết của khóa — các bước + điểm của học viên */
export function FormulaModal({ data, effA, effQ, onClose }: { data: MyCourseGradesResponse; effA: number; effQ: number; onClose: () => void }) {
  const { t } = useI18n();
  const { summary, config } = data;
  const parts: string[] = [];
  if (summary.assignmentAvg !== null && effA > 0) parts.push(`${summary.assignmentAvg} × ${weightPct(effA)}`);
  if (summary.quizAvg !== null && effQ > 0) parts.push(`${summary.quizAvg} × ${weightPct(effQ)}`);

  return (
    <GradeModal icon={Calculator} iconCls="bg-brand-soft text-brand" title={t("studentGradesView.formulaModalTitle")} subtitle={data.course.name} onClose={onClose}>
      <ol className="space-y-3 text-[13.5px] text-slate-700">
        <Step n={1} title={t("studentGradesView.step1Title")}>
          {t("studentGradesView.step1Body")}
        </Step>
        <Step n={2} title={t("studentGradesView.step2Title")}>
          {config.aggregation === "TOTAL_POINTS" ? t("studentGradesView.step2TotalPoints") : t("studentGradesView.step2MeanPercent")}{" "}
          {config.missingAsZero ? t("studentGradesView.step2MissingZero") : t("studentGradesView.step2GradedOnly")}
        </Step>
        <Step n={3} title={t("studentGradesView.step3Title")}>
          {t("studentGradesView.step3Body", { aWeight: weightPct(Number(config.assignmentWeight)), qWeight: weightPct(Number(config.quizWeight)) })}
        </Step>
      </ol>

      <div className="mt-4 rounded-xl border border-brand/30 bg-brand-soft/60 p-4">
        <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">{t("studentGradesView.yourScoreHeading")}</p>
        {summary.finalScore ? (
          <p className="mt-1 text-[15px] font-semibold tabular-nums text-slate-800">
            {parts.join(" + ")} = <span className="text-[20px] font-extrabold text-brand">{summary.finalScore}</span>
          </p>
        ) : (
          <p className="mt-1 text-[13.5px] text-slate-500">{t("studentGradesView.noGradedItemsYet")}</p>
        )}
        {summary.gradedCount < summary.itemCount && summary.finalScore && (
          <p className="mt-1 text-[12px] text-amber-800">{t("studentGradesView.remainingItemsHint", { count: summary.itemCount - summary.gradedCount })}</p>
        )}
      </div>
    </GradeModal>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand text-[12px] font-bold text-white" aria-hidden>
        {n}
      </span>
      <div>
        <p className="font-semibold text-slate-900">{title}</p>
        <p className="mt-0.5 text-[13px] text-slate-600">{children}</p>
      </div>
    </li>
  );
}
