"use client";

import { ClipboardList, Plus, Sparkles } from "lucide-react";
import { Button } from "@/components/ui";
import { AiQuotaBadge } from "@/app/components/common/AiQuotaBadge";
import type { TeachingPlanInput } from "@/lib/types/teaching-plan";
import { useI18n } from "@/lib/i18n";
import { RequiredMark, planButton, planControl } from "./plan-ui";

/** Thông tin khóa học dùng để đề xuất khung (bằng AI hoặc soạn tay) */
export default function PlanInputForm({
  input,
  hasPreview,
  locked,
  busy,
  aiRunning,
  onChange,
  onSuggest,
  onManual,
}: {
  input: TeachingPlanInput;
  hasPreview: boolean;
  locked: boolean;
  busy: boolean;
  aiRunning: boolean;
  onChange: (patch: Partial<TeachingPlanInput>) => void;
  onSuggest: (refresh: boolean) => void;
  onManual: () => void;
}) {
  const { t } = useI18n();
  return (
    <fieldset disabled={locked} className="grid gap-5 rounded-2xl border border-line bg-white p-6 shadow-sm sm:grid-cols-2">
      <legend className="sr-only">{t("teachingPlan.courseInfoHeading")}</legend>
      <div className="flex items-center gap-3 border-b border-slate-100 pb-4 sm:col-span-2">
        <ClipboardList className="h-5 w-5 text-brand" aria-hidden />
        <h2 className="font-bold">{t("teachingPlan.courseInfoHeading")}</h2>
      </div>
      <label className="text-sm font-medium">
        {t("teachingPlan.subjectNameField")}
        <RequiredMark />
        <input
          className={planControl}
          required
          maxLength={255}
          value={input.subjectName}
          onChange={(e) => onChange({ subjectName: e.target.value })}
        />
      </label>
      <label className="text-sm font-medium">
        {t("teachingPlan.moduleCountField")}
        <RequiredMark />
        <input
          className={planControl}
          required
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          readOnly={hasPreview}
          title={hasPreview ? t("teachingPlan.moduleCountReadonlyTitle") : undefined}
          value={Number.isFinite(input.moduleCount) ? input.moduleCount : ""}
          onChange={(e) =>
            /^\d*$/.test(e.target.value) &&
            onChange({ moduleCount: e.target.value === "" ? NaN : Number(e.target.value) })
          }
        />
      </label>
      <label className="text-sm font-medium">
        {t("teachingPlan.audienceField")}
        <input
          className={planControl}
          maxLength={500}
          value={input.audience}
          onChange={(e) => onChange({ audience: e.target.value })}
        />
      </label>
      <label className="text-sm font-medium">
        {t("teachingPlan.descriptionField")}
        <textarea
          className={planControl}
          maxLength={2000}
          value={input.description}
          onChange={(e) => onChange({ description: e.target.value })}
        />
      </label>
      <label className="text-sm font-medium">
        {t("teachingPlan.objectivesField")}
        <RequiredMark />
        <textarea
          className={planControl}
          required
          rows={4}
          maxLength={2000}
          placeholder={t("teachingPlan.objectivesPlaceholder")}
          value={input.learningObjectives}
          onChange={(e) => onChange({ learningObjectives: e.target.value })}
        />
        <span className="mt-1 block text-xs text-muted">
          {t("teachingPlan.charLimit2000", { count: input.learningObjectives.length })}
        </span>
      </label>
      <label className="text-sm font-medium">
        {t("teachingPlan.mainTopicsField")}
        <RequiredMark />
        <textarea
          className={planControl}
          required
          rows={4}
          maxLength={2000}
          placeholder={t("teachingPlan.mainTopicsPlaceholder")}
          value={input.mainTopics}
          onChange={(e) => onChange({ mainTopics: e.target.value })}
        />
        <span className="mt-1 block text-xs text-muted">{t("teachingPlan.mainTopicsHint", { count: input.mainTopics.length })}</span>
      </label>
      <label className="text-sm font-medium sm:col-span-2">
        {t("teachingPlan.syllabusField")}
        <RequiredMark />
        <textarea
          className={planControl}
          required
          rows={7}
          maxLength={12000}
          placeholder={t("teachingPlan.syllabusPlaceholder")}
          value={input.syllabus}
          onChange={(e) => onChange({ syllabus: e.target.value })}
        />
        <span className="mt-1 block text-xs text-muted">{t("teachingPlan.syllabusHint", { count: input.syllabus.length })}</span>
      </label>
      <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-5 sm:col-span-2">
        <Button variant="ai" icon={Sparkles} loading={aiRunning} disabled={busy} onClick={() => onSuggest(hasPreview)}>
          {aiRunning
            ? t("teachingPlan.aiSuggestingBtn")
            : hasPreview
              ? t("teachingPlan.aiResuggestBtn")
              : t("teachingPlan.aiSuggestBtn")}
        </Button>
        <button type="button" className={planButton} disabled={busy} onClick={onManual}>
          <Plus className="h-4 w-4" aria-hidden />
          {t("teachingPlan.manualFrameBtn")}
        </button>
        <AiQuotaBadge />
      </div>
    </fieldset>
  );
}
