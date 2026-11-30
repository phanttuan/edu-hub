"use client";

import { useRef, useState } from "react";
import { FileText, Paperclip, RefreshCw, Trash2, UploadCloud, X } from "lucide-react";
import type { SubmissionFileDto } from "@/lib/types/submission";
import { fileTypeLabel } from "@/lib/lesson-types";
import { formatFileSize } from "@/lib/format-number";
import { UploadProgress } from "@/components/ui/UploadProgress";
import { cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

export interface UploadState {
  fileName: string;
  loaded: number;
  total: number;
  retrying: boolean;
}

/**
 * Ô chọn tệp bài nộp (NC-C3, tách từ SubmissionEditor): tệp mới / tệp đã nộp / vùng kéo thả, kèm tiến độ tải thẳng
 * (NC-A8) và nút hủy khi đang tải.
 */
export default function SubmissionFileField({
  pendingFile,
  existingFile,
  previousFile,
  removedExisting,
  maxFileBytes,
  upload,
  onPick,
  onClearPending,
  onRemoveExisting,
  onKeepExisting,
  onCancelUpload,
}: {
  pendingFile: File | null;
  existingFile: SubmissionFileDto | null;
  /** Tệp của lần nộp trước (kể cả khi đang đánh dấu gỡ) */
  previousFile: SubmissionFileDto | null;
  removedExisting: boolean;
  maxFileBytes: number;
  upload: UploadState | null;
  onPick: (files: FileList | File[]) => void;
  onClearPending: () => void;
  onRemoveExisting: () => void;
  onKeepExisting: () => void;
  onCancelUpload: () => void;
}) {
  const { t } = useI18n();
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragOver, setDragOver] = useState(false);
  const choose = () => inputRef.current?.click();

  const body = upload ? (
    <UploadProgress fileName={upload.fileName} loaded={upload.loaded} total={upload.total} retrying={upload.retrying} onCancel={onCancelUpload} />
  ) : pendingFile ? (
    <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-success-soft px-3.5 py-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white text-success ring-1 ring-emerald-200">
        <Paperclip className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-semibold text-slate-800">{pendingFile.name}</span>
        <span className="text-[11.5px] text-muted">
          {fileTypeLabel(pendingFile.name, pendingFile.type)} · {formatFileSize(pendingFile.size)} · {t("submissionEditor.newFileMeta")}
          {previousFile ? t("submissionEditor.replaceOldFileSuffix") : ""}
        </span>
      </span>
      <button
        type="button"
        onClick={choose}
        title={t("submissionEditor.chooseAnotherFile")}
        aria-label={t("submissionEditor.chooseAnotherFile")}
        className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-800"
      >
        <RefreshCw className="h-4 w-4" aria-hidden />
      </button>
      <button
        type="button"
        onClick={onClearPending}
        title={t("submissionEditor.clearFile")}
        aria-label={t("submissionEditor.clearFile")}
        className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-white hover:text-danger"
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    </div>
  ) : existingFile ? (
    <div className="flex items-center gap-3 rounded-xl border border-line bg-slate-50/70 px-3.5 py-3">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-white text-brand ring-1 ring-slate-200">
        <FileText className="h-5 w-5" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-semibold text-slate-800">{existingFile.fileName}</span>
        <span className="text-[11.5px] text-muted">
          {fileTypeLabel(existingFile.fileName, existingFile.mimeType)} · {formatFileSize(existingFile.fileSizeBytes)} ·{" "}
          {t("submissionEditor.submittedFileMeta")}
        </span>
      </span>
      <button
        type="button"
        onClick={choose}
        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-slate-700 hover:bg-slate-50"
      >
        <RefreshCw className="h-3.5 w-3.5" aria-hidden /> {t("submissionEditor.replaceFileBtn")}
      </button>
      <button
        type="button"
        onClick={onRemoveExisting}
        title={t("submissionEditor.removeFileTitle")}
        aria-label={t("submissionEditor.removeFileTitle")}
        className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-white hover:text-danger"
      >
        <Trash2 className="h-4 w-4" aria-hidden />
      </button>
    </div>
  ) : (
    // Vùng thả tệp là một <button> thật: bấm / Enter để chọn tệp, kéo thả tệp vào cũng được
    <div className="text-center">
      <button
        type="button"
        onClick={choose}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          onPick(e.dataTransfer.files);
        }}
        className={cn(
          "flex w-full flex-col items-center gap-1.5 rounded-xl border-2 border-dashed px-4 py-8 transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft",
          dragOver ? "border-brand bg-brand-soft" : "border-slate-300 bg-slate-50/60 hover:border-brand hover:bg-brand-soft/40",
        )}
      >
        <UploadCloud className="h-8 w-8 text-brand" aria-hidden />
        <span className="text-[14px] font-semibold text-slate-800">{t("submissionEditor.dropzoneTitle")}</span>
        <span className="text-[12.5px] text-muted">{t("submissionEditor.dropzoneSub", { max: formatFileSize(maxFileBytes) })}</span>
      </button>
      {previousFile && removedExisting && (
        <button type="button" onClick={onKeepExisting} className="mt-2 text-[12.5px] font-semibold text-brand hover:underline">
          {t("submissionEditor.keepOldFile", { name: previousFile.fileName })}
        </button>
      )}
    </div>
  );

  return (
    <>
      {body}
      <input
        ref={inputRef}
        type="file"
        className="hidden"
        aria-label={t("submissionEditor.selectFileAria")}
        onChange={(e) => {
          if (e.target.files) onPick(e.target.files);
          e.target.value = "";
        }}
      />
    </>
  );
}
