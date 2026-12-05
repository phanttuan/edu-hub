"use client";

import { useId } from "react";
import type { ModuleDto } from "@/lib/types/learning-content";
import RichTextEditor from "@/components/editor/LazyRichTextEditor";
import { DateTimeInput } from "@/components/ui";
import { uploadContentAttachment, uploadContentImage } from "@/lib/api/learning-content-api";
import { useI18n } from "@/lib/i18n";
import { Checkbox, Field, Fieldset } from "../form-controls";
import { FormBanner, dateInputClass, inputClass, selectClass } from "./editor-shared";
import FormFooter from "./FormFooter";
import type { AssignmentEditor } from "./useAssignmentEditor";
import type { EditorCore } from "./useEditorCore";

/** Form soạn bài tập: thông tin chung, thời gian & điểm, hình thức nộp, nộp muộn, công bố điểm */
export default function AssignmentForm({
  courseId,
  core,
  assignment,
  modules,
  moduleValue,
  isEdit,
  onCancel,
}: {
  courseId: string;
  core: EditorCore;
  assignment: AssignmentEditor;
  modules: ModuleDto[] | null;
  moduleValue: string;
  isEdit: boolean;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const { errors, clearError, markDirty } = core;
  const edit = <T,>(setter: (v: T) => void, ...errorKeys: string[]) => (value: T) => {
    setter(value);
    if (errorKeys.length) clearError(...errorKeys);
    markDirty();
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void assignment.save("course");
      }}
      className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
    >
      {assignment.status === "PUBLISHED" && (
        <FormBanner tone="info">
          {t("lessonEditor.publishedAssignBannerPrefix")} <b>{t("lessonEditor.publishedAssignBannerStrong")}</b>{" "}
          {t("lessonEditor.publishedAssignBannerSuffix")}
        </FormBanner>
      )}
      <Fieldset title={t("lessonEditor.sectionGeneral")}>
        <Field label={t("lessonEditor.assignNameLabel")} required error={errors.title} htmlFor={`${id}-title`}>
          <input
            id={`${id}-title`}
            value={core.title}
            onChange={(e) => edit(core.setTitle, "title")(e.target.value)}
            maxLength={255}
            placeholder={t("lessonEditor.assignNamePlaceholder")}
            className={inputClass}
          />
        </Field>

        {modules && (
          <Field label={t("lessonEditor.topicLabel")} required htmlFor={`${id}-module`}>
            <select id={`${id}-module`} value={moduleValue} onChange={(e) => edit(core.setModuleId)(e.target.value)} className={selectClass}>
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </Field>
        )}

        <Field label={t("lessonEditor.descAndGuideLabel")}>
          <RichTextEditor
            ariaLabel={t("lessonEditor.descAndGuideLabel")}
            value={core.description}
            onChange={edit(core.setDescription)}
            onUploadImage={(file, options) => uploadContentImage(courseId, file, options)}
            onUploadAttachment={(file) => uploadContentAttachment(courseId, file)}
            placeholder={t("lessonEditor.assignDescPlaceholder")}
            minHeight={180}
          />
        </Field>
      </Fieldset>

      <Fieldset title={t("lessonEditor.sectionTimeAndScore")}>
        <Field label={t("lessonEditor.maxScoreLabel")} required error={errors.maxScore} hint={t("lessonEditor.maxScoreHint")} htmlFor={`${id}-score`}>
          <input
            id={`${id}-score`}
            type="number"
            step="any"
            min="0.01"
            value={assignment.maxScore}
            onChange={(e) => edit(assignment.setMaxScore, "maxScore")(e.target.value)}
            className={inputClass}
          />
        </Field>

        <Field label={t("lessonEditor.submissionWindowLabel")} required error={errors.openAt || errors.dueAt}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.openTimeLabel")}</span>
              <DateTimeInput
                type="datetime-local"
                value={core.openAt}
                onChange={edit(core.setOpenAt, "openAt")}
                className={dateInputClass(!!errors.openAt)}
              />
              <span className="mt-1.5 block text-[12.5px] text-slate-600">{t("lessonEditor.openTimeHint")}</span>
            </label>
            <label className="block">
              <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.dueTimeLabel")}</span>
              <DateTimeInput
                type="datetime-local"
                value={core.dueAt}
                onChange={edit(core.setDueAt, "dueAt")}
                className={dateInputClass(!!errors.dueAt)}
              />
              <span className="mt-1.5 block text-[12.5px] text-slate-600">{t("lessonEditor.dueTimeHint")}</span>
            </label>
          </div>
        </Field>
      </Fieldset>

      <Fieldset title={t("lessonEditor.sectionSubmissionOpts")}>
        <Field label={t("lessonEditor.submissionTypesLabel")} required error={errors.submissionTypes}>
          <p className="mb-2.5 text-[12.5px] text-slate-600">{t("lessonEditor.submissionTypesLead")}</p>
          <div className="space-y-3">
            <Checkbox
              checked={assignment.allowTextSubmission}
              onChange={edit(assignment.setAllowTextSubmission, "submissionTypes")}
              label={t("lessonEditor.textSubLabel")}
              hint={t("lessonEditor.textSubHint")}
            />
            <Checkbox
              checked={assignment.allowFileSubmission}
              onChange={edit(assignment.setAllowFileSubmission, "submissionTypes")}
              label={t("lessonEditor.fileSubLabel")}
              hint={t("lessonEditor.fileSubHint")}
            />
          </div>
        </Field>

        <Field label={t("lessonEditor.lateSubSectionLabel")}>
          <Checkbox
            checked={assignment.allowLateSubmission}
            onChange={edit(assignment.setAllowLateSubmission)}
            label={t("lessonEditor.allowLateLabel")}
            hint={t("lessonEditor.allowLateHint")}
          />
          {assignment.allowLateSubmission && (
            <label className="mt-3 block max-w-sm">
              <span className="text-[13px] font-medium text-slate-600">{t("lessonEditor.cutoffLabel")}</span>
              <DateTimeInput
                type="datetime-local"
                value={assignment.cutoffAt}
                min={core.dueAt || undefined}
                onChange={edit(assignment.setCutoffAt, "cutoffAt")}
                className={dateInputClass(!!errors.cutoffAt)}
              />
              <span className={`mt-1.5 block text-[12.5px] ${errors.cutoffAt ? "text-red-600" : "text-slate-600"}`}>
                {errors.cutoffAt || t("lessonEditor.cutoffHint")}
              </span>
            </label>
          )}
        </Field>

        <Field label={t("lessonEditor.gradeReleaseSection")}>
          <Checkbox
            checked={assignment.manualGradeRelease}
            onChange={edit(assignment.setManualGradeRelease)}
            label={t("lessonEditor.manualReleaseLabel")}
            hint={t("lessonEditor.manualReleaseHint")}
          />
        </Field>
      </Fieldset>

      <FormFooter
        saving={core.saving}
        submitError={core.submitError}
        primaryMode="course"
        primaryLabel={isEdit ? t("lessonEditor.saveChangesBtn") : t("lessonEditor.saveAndPublishBtn")}
        secondary={
          !isEdit
            ? { mode: "draft", label: t("lessonEditor.saveDraftBtn"), title: t("lessonEditor.saveDraftTitle"), onClick: () => void assignment.save("draft") }
            : undefined
        }
        onCancel={onCancel}
      />
    </form>
  );
}
