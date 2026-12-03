"use client";

import { FileUp, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { formatFileSize } from "@/lib/format-number";
import { cn } from "./cn";

/**
 * Tiến độ tải một tệp lên (NC-A8), dùng với `directUpload(..., { onProgress, signal })`:
 *
 *   <UploadProgress fileName={file.name} loaded={p.loaded} total={p.total} onCancel={() => controller.abort()} />
 */
export function UploadProgress({
  fileName,
  loaded,
  total,
  onCancel,
  retrying = false,
  className,
}: {
  fileName: string;
  loaded: number;
  total: number;
  onCancel?: () => void;
  /** Đang thử lại một khối lỗi (mạng chập chờn) */
  retrying?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const percent = total > 0 ? Math.min(100, Math.round((loaded / total) * 100)) : 0;
  return (
    <div className={cn("rounded-xl border border-line bg-white p-3", className)}>
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-brand-soft text-brand">
          <FileUp className="h-4 w-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[13.5px] font-semibold text-slate-800">{fileName}</p>
          <p className="text-[12px] text-muted" aria-live="polite">
            {retrying ? t("upload.retrying") : `${t("upload.progress", { percent })} · ${formatFileSize(loaded)} / ${formatFileSize(total)}`}
          </p>
        </div>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            aria-label={t("upload.cancel")}
            className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200"
          >
            <X className="h-4 w-4" aria-hidden />
          </button>
        )}
      </div>
      <div
        role="progressbar"
        aria-label={fileName}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-slate-100"
      >
        <div className="h-full rounded-full bg-brand transition-[width] duration-300" style={{ width: `${percent}%` }} />
      </div>
    </div>
  );
}
