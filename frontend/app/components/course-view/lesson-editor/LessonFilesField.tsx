"use client";

import { useRef, useState } from "react";
import { FileText, Trash2, UploadCloud, X } from "lucide-react";
import { LESSON_FILE_MAX_MB } from "@/lib/lesson-files";
import { formatFileSize } from "@/lib/format-number";
import { cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { Field, Fieldset } from "../form-controls";
import type { LessonEditorState } from "./useLessonEditor";

/** Chọn tệp cho học liệu Tệp (một tệp) / Thư mục (nhiều tệp): kéo thả hoặc bấm chọn, đánh dấu xóa tệp cũ */
export default function LessonFilesField({ lesson, error }: { lesson: LessonEditorState; error?: string }) {
  const { t } = useI18n();
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const single = lesson.type === "FILE";
  const { existingFiles, pendingFiles, removedFileIds } = lesson;

  return (
    <Fieldset title={single ? t("lessonEditor.sectionPickFile") : t("lessonEditor.sectionFolderContent")}>
      <Field
        label={single ? t("lessonEditor.singleFileField") : t("lessonEditor.multiFilesField")}
        required
        error={error}
        hint={single ? t("lessonEditor.singleFileHint") : t("lessonEditor.multiFilesHint")}
      >
        <button
          type="button"
          onDragOver={(e) => {
            e.preventDefault();
            setDragOver(true);
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragOver(false);
            lesson.addFiles(e.dataTransfer.files);
          }}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "flex w-full cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-6 py-8 text-center transition",
            "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20",
            dragOver ? "border-brand bg-brand-soft" : "border-slate-300 bg-slate-50/50 hover:border-brand hover:bg-brand-soft/40",
          )}
        >
          <UploadCloud className="h-9 w-9 text-brand" aria-hidden />
          <span className="mt-2 text-[14px] font-semibold text-slate-800">{t("lessonEditor.dropzoneTitle")}</span>
          <span className="mt-0.5 text-[12.5px] text-slate-600">{t("lessonEditor.dropzoneHint", { maxMb: LESSON_FILE_MAX_MB })}</span>
        </button>
        <input
          ref={inputRef}
          type="file"
          hidden
          multiple={!single}
          onChange={(e) => {
            if (e.target.files) lesson.addFiles(e.target.files);
            e.target.value = "";
          }}
        />

        {(existingFiles.length > 0 || pendingFiles.length > 0) && (
          <ul className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200">
            {existingFiles.map((r) => {
              const replaced = single && pendingFiles.length > 0;
              const removed = removedFileIds.includes(r.id);
              return (
                <li key={r.id} className={cn("flex items-center gap-3 px-4 py-2.5", (replaced || removed) && "opacity-50")}>
                  <FileText className="h-5 w-5 shrink-0 text-sky-600" aria-hidden />
                  <span className={cn("min-w-0 flex-1 truncate text-[13.5px]", (replaced || removed) && "line-through")}>{r.fileName}</span>
                  <span className="text-[12px] text-slate-600">{formatFileSize(r.fileSizeBytes)}</span>
                  {replaced ? (
                    <span className="text-[11.5px] text-amber-700">{t("lessonEditor.willReplace")}</span>
                  ) : removed ? (
                    <>
                      <span className="text-[11.5px] text-red-600">{t("lessonEditor.willDeleteOnSave")}</span>
                      <button type="button" onClick={() => lesson.undoRemoveFile(r)} className="text-[11.5px] font-semibold text-brand hover:underline">
                        {t("lessonEditor.undo")}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => lesson.removeExistingFile(r)}
                      aria-label={t("lessonEditor.deleteFileAria", { name: r.fileName })}
                      className="grid h-7 w-7 place-items-center rounded-md text-slate-500 hover:bg-danger-soft hover:text-red-600"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </button>
                  )}
                </li>
              );
            })}
            {pendingFiles.map((f, i) => (
              <li key={`${f.name}-${i}`} className="flex items-center gap-3 bg-brand-soft/40 px-4 py-2.5">
                <FileText className="h-5 w-5 shrink-0 text-brand" aria-hidden />
                <span className="min-w-0 flex-1 truncate text-[13.5px]">{f.name}</span>
                <span className="text-[12px] text-slate-600">{formatFileSize(f.size)}</span>
                <span className="rounded-full bg-brand-soft px-2 py-0.5 text-[11px] font-semibold text-brand">{t("lessonEditor.newFileBadge")}</span>
                <button
                  type="button"
                  onClick={() => lesson.removePendingFile(i)}
                  aria-label={t("lessonEditor.removePendingAria", { name: f.name })}
                  className="grid h-7 w-7 place-items-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-700"
                >
                  <X className="h-4 w-4" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
      </Field>
    </Fieldset>
  );
}
