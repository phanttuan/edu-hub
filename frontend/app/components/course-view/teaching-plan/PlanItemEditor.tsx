"use client";

import { Trash2 } from "lucide-react";
import { Button, DateTimeInput, Dialog } from "@/components/ui";
import { UploadProgress } from "@/components/ui/UploadProgress";
import RichTextEditor from "@/components/editor/LazyRichTextEditor";
import { LESSON_TYPE_META } from "@/lib/lesson-types";
import { localPlanTime } from "@/lib/teaching-plan-utils";
import { uploadContentAttachment, uploadContentImage } from "@/lib/api/learning-content-api";
import type { StagedPlanFile, TeachingPlanItem } from "@/lib/types/teaching-plan";
import type { LessonTypeKey } from "@/lib/types/learning-content";
import { useI18n } from "@/lib/i18n";
import { LESSON_TYPE_KEYS, RequiredMark, planButton, planControl, planKinds } from "./plan-ui";

/** Tiến độ tải tệp nguồn đang chạy (NC-A8) */
export interface PlanUploadState {
  fileName: string;
  loaded: number;
  total: number;
  retrying: boolean;
}

/** Hộp thoại soạn chi tiết một mục của bản đề xuất (học liệu / bài tập / đề) */
export default function PlanItemEditor({
  courseId,
  item,
  files,
  locked,
  upload,
  onChange,
  onClose,
  onUpload,
  onCancelUpload,
  onRemoveFile,
  onEditorUploadStateChange,
  error,
}: {
  courseId: string;
  item: TeachingPlanItem;
  files: StagedPlanFile[];
  locked: boolean;
  upload: PlanUploadState | null;
  onChange: (patch: Partial<TeachingPlanItem>) => void;
  onClose: () => void;
  onUpload: (files: File[]) => Promise<void>;
  onCancelUpload: () => void;
  onRemoveFile: (file: StagedPlanFile) => Promise<void>;
  onEditorUploadStateChange: (uploading: boolean) => void;
  error: string;
}) {
  const { t, locale } = useI18n();
  const kinds = planKinds(t);
  const fileType = item.lessonType === "FILE" || item.lessonType === "FOLDER";

  return (
    <Dialog
      open
      size="xl"
      dismissible={!locked}
      onClose={onClose}
      title={t("teachingPlan.editorTitle", { kind: kinds[item.kind].toLocaleLowerCase(locale) })}
      footer={
        <Button disabled={locked} onClick={onClose}>
          {t("teachingPlan.doneEditingBtn")}
        </Button>
      }
    >
      <fieldset disabled={locked} className="min-w-0 space-y-5">
        <legend className="sr-only">{t("teachingPlan.contentInfoLegend")}</legend>
        {error && (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        )}
        <label className="block text-sm font-medium">
          {t("teachingPlan.titleField")}
          <RequiredMark />
          <input
            className={planControl}
            required
            maxLength={255}
            value={item.title}
            onChange={(e) => onChange({ title: e.target.value })}
          />
        </label>
        <label className="block text-sm font-medium">
          {t("teachingPlan.summaryField")}
          <textarea
            className={planControl}
            maxLength={2000}
            rows={3}
            value={item.summary}
            onChange={(e) => onChange({ summary: e.target.value })}
          />
        </label>
        {item.kind === "LESSON" ? (
          <>
            <label className="block text-sm font-medium">
              {t("teachingPlan.lessonTypeField")}
              <RequiredMark />
              <select
                className={planControl}
                value={item.lessonType ?? "PAGE"}
                disabled={locked || files.length > 0}
                onChange={(e) =>
                  onChange({
                    lessonType: e.target.value as LessonTypeKey,
                    content: "",
                    externalUrl: "",
                    fileTokens: [],
                  })
                }
              >
                {LESSON_TYPE_KEYS.map((key) => (
                  <option key={key} value={key}>
                    {LESSON_TYPE_META[key].label}
                  </option>
                ))}
              </select>
              {files.length > 0 && (
                <span className="mt-1 block text-xs text-muted">{t("teachingPlan.removeFilesBeforeTypeChange")}</span>
              )}
            </label>
            {(item.lessonType === "PAGE" || item.lessonType === "LABEL") && (
              <div>
                <p className="mb-2 text-sm font-medium">
                  {t("teachingPlan.contentField")}
                  <RequiredMark />
                </p>
                <div className={locked ? "pointer-events-none opacity-50" : ""}>
                  <RichTextEditor
                    ariaLabel={t("teachingPlan.contentField")}
                    onUploadStateChange={onEditorUploadStateChange}
                    value={item.content ?? ""}
                    onChange={(content) => onChange({ content })}
                    onUploadImage={(file) => uploadContentImage(courseId, file)}
                    onUploadAttachment={(file) => uploadContentAttachment(courseId, file)}
                  />
                </div>
              </div>
            )}
            {item.lessonType === "URL" && (
              <label className="block text-sm font-medium">
                {t("teachingPlan.urlField")}
                <RequiredMark />
                <input
                  className={planControl}
                  required
                  maxLength={2048}
                  placeholder="https://…"
                  value={item.externalUrl ?? ""}
                  onChange={(e) => onChange({ externalUrl: e.target.value })}
                />
              </label>
            )}
            {fileType && (
              <div className="space-y-3">
                <label className="block text-sm font-medium">
                  {item.lessonType === "FILE" ? t("teachingPlan.singleFileField") : t("teachingPlan.multiFilesField")}
                  <RequiredMark />
                  <input
                    className={`${planControl} file:mr-3 file:rounded-lg file:border-0 file:bg-brand-soft file:px-3 file:py-1 file:text-brand`}
                    type="file"
                    multiple={item.lessonType === "FOLDER"}
                    disabled={locked || (item.lessonType === "FILE" && files.length > 0) || files.length >= 50}
                    onChange={(e) => {
                      const list = Array.from(e.target.files ?? []);
                      e.target.value = "";
                      if (list.length) void onUpload(item.lessonType === "FILE" ? list.slice(0, 1) : list);
                    }}
                  />
                </label>
                <p className="text-xs text-muted">{t("teachingPlan.stagedFileHint")}</p>
                {files.map((file) => (
                  <div key={file.token} className="flex items-center justify-between gap-3 rounded-xl border border-line p-3 text-sm">
                    <span className="break-all">{file.fileName}</span>
                    <button type="button" className={planButton} disabled={locked} onClick={() => void onRemoveFile(file)}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                      {t("teachingPlan.removeFileBtn")}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              {(["openAt", "dueAt"] as const).map((field) => (
                <label key={field} className="text-sm font-medium">
                  {field === "openAt" ? t("teachingPlan.openAtField") : t("teachingPlan.dueAtField")}
                  <RequiredMark />
                  <DateTimeInput
                    className={planControl}
                    type="datetime-local"
                    required
                    value={localPlanTime(item[field])}
                    onChange={(value) =>
                      onChange({
                        [field]: value ? `${value}:00+07:00` : undefined,
                      })
                    }
                  />
                </label>
              ))}
            </div>
            {item.kind === "ASSIGNMENT" ? (
              <label className="block text-sm font-medium">
                {t("teachingPlan.maxScoreField")}
                <RequiredMark />
                <input
                  className={planControl}
                  type="number"
                  min={0.01}
                  max={1000}
                  step={0.01}
                  value={item.maxScore ?? 10}
                  onChange={(e) => onChange({ maxScore: Number(e.target.value) })}
                />
              </label>
            ) : (
              <>
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={item.scoringEnabled ?? true}
                    onChange={(e) => onChange({ scoringEnabled: e.target.checked })}
                  />
                  {t("teachingPlan.scoringEnabledLabel")}
                </label>
                <p className="rounded-xl bg-warning-soft p-3 text-sm text-amber-800">{t("teachingPlan.quizDraftNote")}</p>
              </>
            )}
          </>
        )}
        <label className="block text-sm font-medium">
          {t("teachingPlan.initialStatusField")}
          <RequiredMark />
          <select
            className={planControl}
            value={item.status}
            disabled={locked || item.kind === "QUIZ"}
            onChange={(e) => onChange({ status: e.target.value as TeachingPlanItem["status"] })}
          >
            <option value="DRAFT">{t("teachingPlan.optionDraft")}</option>
            <option value="PUBLISHED">{t("teachingPlan.optionPublished")}</option>
          </select>
        </label>
        {item.status === "PUBLISHED" && <p className="text-sm text-amber-800">{t("teachingPlan.publishNotice")}</p>}
      </fieldset>
      {/* Ngoài fieldset (đang khóa khi tải) để nút hủy tải vẫn bấm được */}
      {upload && (
        <UploadProgress
          className="mt-4"
          fileName={upload.fileName}
          loaded={upload.loaded}
          total={upload.total}
          retrying={upload.retrying}
          onCancel={onCancelUpload}
        />
      )}
    </Dialog>
  );
}
