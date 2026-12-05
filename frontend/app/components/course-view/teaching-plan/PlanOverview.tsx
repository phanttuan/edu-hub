"use client";

import { useState } from "react";
import { DateTimeInput } from "@/components/ui";
import { StatTile } from "../shared";
import { useI18n } from "@/lib/i18n";
import type { PlanItemCounts } from "./plan-model";
import { planButton, planControl } from "./plan-ui";

export interface PlanSchedule {
  startDate: string;
  daysPerModule: number;
  dueAfterDays: number;
  overwrite: boolean;
}

/** Tổng quan bản đề xuất / kế hoạch đã áp dụng + đặt lịch hàng loạt cho bài tập, đề */
export default function PlanOverview({
  moduleCount,
  counts,
  applied,
  legacy,
  activityCount,
  locked,
  hasProvenance,
  onApplySchedule,
  onUnlinkAi,
}: {
  moduleCount: number;
  counts: PlanItemCounts;
  applied: boolean;
  legacy: boolean;
  activityCount: number;
  locked: boolean;
  hasProvenance: boolean;
  onApplySchedule: (schedule: PlanSchedule) => void;
  onUnlinkAi: () => void;
}) {
  const { t } = useI18n();
  const [schedule, setSchedule] = useState<PlanSchedule>({
    startDate: "",
    daysPerModule: 7,
    dueAfterDays: 7,
    overwrite: false,
  });

  return (
    <section className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-sm">
      <h2 className="font-bold">{t("teachingPlan.overviewHeading")}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={t("teachingPlan.tileModules")} value={moduleCount} tone="slate" />
        <StatTile label={t("teachingPlan.tileLessons")} value={counts.LESSON} tone="sky" />
        <StatTile label={t("teachingPlan.tileAssignments")} value={counts.ASSIGNMENT} tone="amber" />
        <StatTile label={t("teachingPlan.tileQuizzes")} value={counts.QUIZ} tone="violet" />
      </div>
      {!applied && <p className="text-sm text-muted">{t("teachingPlan.overviewHint")}</p>}
      {!applied && activityCount > 0 && (
        <fieldset className="rounded-xl border border-line bg-slate-50/70 p-4" disabled={locked}>
          <legend className="px-1 text-sm font-bold text-slate-800">{t("teachingPlan.bulkScheduleLegend")}</legend>
          <div className="grid gap-3 sm:grid-cols-4">
            <label className="text-sm font-medium">
              {t("teachingPlan.firstModuleDate")}
              <DateTimeInput
                className={planControl}
                value={schedule.startDate}
                onChange={(startDate) => setSchedule((s) => ({ ...s, startDate }))}
              />
            </label>
            <label className="text-sm font-medium">
              {t("teachingPlan.daysPerModuleField")}
              <input
                className={planControl}
                type="number"
                min={0}
                max={60}
                value={schedule.daysPerModule}
                onChange={(e) => setSchedule((s) => ({ ...s, daysPerModule: Number(e.target.value) || 0 }))}
              />
            </label>
            <label className="text-sm font-medium">
              {t("teachingPlan.dueAfterDaysField")}
              <input
                className={planControl}
                type="number"
                min={0}
                max={120}
                value={schedule.dueAfterDays}
                onChange={(e) => setSchedule((s) => ({ ...s, dueAfterDays: Number(e.target.value) || 0 }))}
              />
            </label>
            <label className="flex items-end gap-2 pb-2 text-sm">
              <input
                type="checkbox"
                checked={schedule.overwrite}
                onChange={(e) => setSchedule((s) => ({ ...s, overwrite: e.target.checked }))}
              />
              {t("teachingPlan.overwriteSchedule")}
            </label>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button
              type="button"
              className={planButton}
              disabled={!/^\d{4}-\d{2}-\d{2}$/.test(schedule.startDate)}
              onClick={() => onApplySchedule(schedule)}
            >
              {t("teachingPlan.applyScheduleBtn", { count: activityCount })}
            </button>
            <span className="text-xs text-muted">{t("teachingPlan.scheduleTimezoneHint")}</span>
          </div>
        </fieldset>
      )}
      {legacy && <p className="text-sm text-amber-700">{t("teachingPlan.legacyPlanNotice")}</p>}
      {hasProvenance && !applied && (
        <button type="button" className={planButton} disabled={locked} onClick={onUnlinkAi}>
          {t("teachingPlan.unlinkAiBtn")}
        </button>
      )}
    </section>
  );
}
