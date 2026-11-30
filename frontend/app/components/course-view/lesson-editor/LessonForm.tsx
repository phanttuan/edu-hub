"use client";

import { useId, useState } from "react";
import { ExternalLink } from "lucide-react";
import type { LessonDisplayMode, ModuleDto } from "@/lib/types/learning-content";
import { DISPLAY_OPTIONS } from "@/lib/lesson-types";
import RichTextEditor from "@/components/editor/LazyRichTextEditor";
import { UploadProgress } from "@/components/ui/UploadProgress";
import { uploadContentAttachment, uploadContentImage } from "@/lib/api/learning-content-api";
import { cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { Checkbox, Field, Fieldset } from "../form-controls";
import { ModeSwitch, PreviewBox, inputClass, selectClass } from "./editor-shared";
import FormFooter from "./FormFooter";
import LessonFilesField from "./LessonFilesField";
import type { EditorCore } from "./useEditorCore";
import type { LessonEditorState } from "./useLessonEditor";

/** Form soạn học liệu: trang, tệp, thư mục, liên kết ngoài, nhãn */
export default function LessonForm({
  courseId,
  core,
  lesson,
  modules,
  moduleValue,
  isEdit,
  onCancel,
}: {
  courseId: string;
  core: EditorCore;
  lesson: LessonEditorState;
  modules: ModuleDto[] | null;
  moduleValue: string;
  isEdit: boolean;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  const id = useId();
  const [preview, setPreview] = useState(false);
  const { errors, clearError, markDirty } = core;
  const type = lesson.type;
  const uploadImage = (file: File, options?: Parameters<typeof uploadContentImage>[2]) => uploadContentImage(courseId, file, options);
  const uploadAttachment = (file: File) => uploadContentAttachment(courseId, file);
  const editContent = (html: string) => {
    lesson.setContent(html);
    clearError("content");
    markDirty();
  };

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void lesson.save("course");
      }}
      className="min-w-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
    >
      <Fieldset title={t("lessonEditor.sectionGeneral")}>
        {type !== "LABEL" && (
          <Field label={t("lessonEditor.nameFieldLabel")} required error={errors.title} htmlFor={`${id}-title`}>
            <input
              id={`${id}-title`}
              value={core.title}
              onChange={(e) => {
                core.setTitle(e.target.value);
                clearError("title");
                markDirty();
              }}
              maxLength={255}
              placeholder={
                type === "URL"
                  ? t("lessonEditor.urlNamePlaceholder")
                  : type === "FILE"
                    ? t("lessonEditor.fileNamePlaceholder")
                    : t("lessonEditor.pageNamePlaceholder")
              }
              className={inputClass}
            />
          </Field>
        )}

        {type === "LABEL" ? (
          <Field label={t("lessonEditor.labelContentField")} required error={errors.content}>
            <ModeSwitch preview={preview} onChange={setPreview} />
            {preview ? (
              <PreviewBox html={lesson.content} minHeight={260} />
            ) : (
              <RichTextEditor
                ariaLabel={t("lessonEditor.labelContentField")}
                value={lesson.content}
                onChange={editContent}
                onUploadImage={uploadImage}
                onUploadAttachment={uploadAttachment}
                placeholder={t("lessonEditor.labelContentPlaceholder")}
                minHeight={260}
              />
            )}
          </Field>
        ) : (
          <Field label={t("lessonEditor.descFieldLabel")}>
            <RichTextEditor
              ariaLabel={t("lessonEditor.descFieldLabel")}
              value={core.description}
              onChange={(html) => {
                core.setDescription(html);
                markDirty();
              }}
              placeholder={t("lessonEditor.shortDescPlaceholder")}
              minHeight={110}
              compact
            />
            <div className="mt-2.5">
              <Checkbox
                checked={!!lesson.settings.showDescription}
                onChange={(v) => lesson.updateSetting("showDescription", v)}
                label={t("lessonEditor.showDescOnCourse")}
              />
            </div>
          </Field>
        )}
      </Fieldset>

      {type === "PAGE" && (
        <Fieldset title={t("lessonEditor.sectionContent")}>
          <Field label={t("lessonEditor.pageContentField")} required error={errors.content}>
            <ModeSwitch preview={preview} onChange={setPreview} />
            {preview ? (
              <PreviewBox html={lesson.content} minHeight={420} />
            ) : (
              <RichTextEditor
                ariaLabel={t("lessonEditor.pageContentField")}
                value={lesson.content}
                onChange={editContent}
                onUploadImage={uploadImage}
                onUploadAttachment={uploadAttachment}
                placeholder={t("lessonEditor.pageContentPlaceholder")}
                minHeight={520}
              />
            )}
          </Field>
        </Fieldset>
      )}

      {type === "URL" && (
        <Fieldset title={t("lessonEditor.sectionUrl")}>
          <Field
            label={t("lessonEditor.externalUrlField")}
            required
            error={errors.externalUrl}
            hint={t("lessonEditor.externalUrlHint")}
            htmlFor={`${id}-url`}
          >
            <div className="flex gap-2">
              <input
                id={`${id}-url`}
                value={lesson.externalUrl}
                onChange={(e) => {
                  lesson.setExternalUrl(e.target.value);
                  clearError("externalUrl");
                  markDirty();
                }}
                placeholder="https://..."
                className={cn(inputClass, "font-mono")}
              />
              <a
                href={/^https?:\/\//i.test(lesson.externalUrl) ? lesson.externalUrl : `https://${lesson.externalUrl}`}
                target="_blank"
                rel="noopener noreferrer"
                aria-disabled={!lesson.externalUrl.trim()}
                tabIndex={lesson.externalUrl.trim() ? undefined : -1}
                className={cn(
                  "flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-300 px-3 text-[13px] font-semibold text-slate-700 hover:bg-slate-50",
                  !lesson.externalUrl.trim() && "pointer-events-none opacity-50",
                )}
              >
                <ExternalLink className="h-4 w-4" aria-hidden /> {t("lessonEditor.testOpenBtn")}
              </a>
            </div>
          </Field>
        </Fieldset>
      )}

      {lesson.isFileType && <LessonFilesField lesson={lesson} error={errors.files} />}

      {(type === "FILE" || type === "URL") && (
        <Fieldset title={t("lessonEditor.sectionAppearance")} defaultOpen={false}>
          <Field label={t("lessonEditor.displayModeField")} hint={t("lessonEditor.displayModeHint")} htmlFor={`${id}-display`}>
            <select
              id={`${id}-display`}
              value={lesson.settings.display ?? "AUTO"}
              onChange={(e) => lesson.updateSetting("display", e.target.value as LessonDisplayMode)}
              className={selectClass}
            >
              {DISPLAY_OPTIONS[type].map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
          {type === "FILE" && (
            <Field label={t("lessonEditor.fileMetaField")}>
              <div className="space-y-2 pt-2">
                <Checkbox
                  checked={lesson.settings.showSize !== false}
                  onChange={(v) => lesson.updateSetting("showSize", v)}
                  label={t("lessonEditor.showFileSize")}
                />
                <Checkbox
                  checked={lesson.settings.showType !== false}
                  onChange={(v) => lesson.updateSetting("showType", v)}
                  label={t("lessonEditor.showFileType")}
                />
              </div>
            </Field>
          )}
        </Fieldset>
      )}
      {type === "FOLDER" && (
        <Fieldset title={t("lessonEditor.sectionAppearance")} defaultOpen={false}>
          <Field label={t("lessonEditor.folderDisplayField")} htmlFor={`${id}-folder`}>
            <select
              id={`${id}-folder`}
              value={lesson.settings.folderDisplay ?? "PAGE"}
              onChange={(e) => lesson.updateSetting("folderDisplay", e.target.value as "PAGE" | "INLINE")}
              className={selectClass}
            >
              <option value="PAGE">{t("lessonEditor.folderOnSeparatePage")}</option>
              <option value="INLINE">{t("lessonEditor.folderInlineOnCourse")}</option>
            </select>
          </Field>
        </Fieldset>
      )}

      <Fieldset title={t("lessonEditor.sectionCommonSettings")}>
        <Field label={t("lessonEditor.visibilityField")} htmlFor={`${id}-visible`}>
          <select
            id={`${id}-visible`}
            value={core.visible ? "show" : "hide"}
            onChange={(e) => {
              core.setVisible(e.target.value === "show");
              markDirty();
            }}
            className={selectClass}
          >
            <option value="show">{t("lessonEditor.visibleToStudents")}</option>
            <option value="hide">{t("lessonEditor.hiddenFromStudents")}</option>
          </select>
        </Field>
        {!isEdit && modules && (
          <Field label={t("lessonEditor.topicLabel")} htmlFor={`${id}-module`}>
            <select id={`${id}-module`} value={moduleValue} onChange={(e) => core.setModuleId(e.target.value)} className={selectClass}>
              {modules.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.title}
                </option>
              ))}
            </select>
          </Field>
        )}
      </Fieldset>

      <FormFooter
        saving={core.saving}
        submitError={core.submitError}
        primaryMode="course"
        primaryLabel={t("lessonEditor.saveAndReturnBtn")}
        secondary={{ mode: "draft", label: t("lessonEditor.saveDraftBtn"), title: t("lessonEditor.saveDraftTitle"), onClick: () => void lesson.save("draft") }}
        onCancel={onCancel}
      >
        {core.saving && lesson.pendingFiles.length > 0 && (
          <div className="w-full max-w-md">
            {lesson.upload ? (
              <UploadProgress
                fileName={
                  lesson.upload.count > 1
                    ? t("lessonEditor.uploadFileOf", { index: lesson.upload.index, count: lesson.upload.count, name: lesson.upload.fileName })
                    : lesson.upload.fileName
                }
                loaded={lesson.upload.loaded}
                total={lesson.upload.total}
                retrying={lesson.upload.retrying}
                onCancel={lesson.cancelUpload}
              />
            ) : (
              <span className="flex items-center justify-center gap-2 text-[12.5px] text-slate-600" role="status">
                {t("lessonEditor.uploadingFilesStatus", { count: lesson.pendingFiles.length })}
                {lesson.multipartProgress !== null && (
                  <>
                    <span className="inline-block h-1.5 w-28 overflow-hidden rounded-full bg-slate-200" aria-hidden>
                      <span className="block h-full bg-brand transition-all" style={{ width: `${Math.round(lesson.multipartProgress * 100)}%` }} />
                    </span>
                    {Math.round(lesson.multipartProgress * 100)}%
                  </>
                )}
              </span>
            )}
          </div>
        )}
      </FormFooter>
    </form>
  );
}
