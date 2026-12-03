"use client";

import { AlertCircle, CheckCircle2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import type { JobStatus } from "@/lib/jobs/jobs-api";
import { cn } from "./cn";
import { Spinner } from "./Spinner";

/**
 * Tiến độ một công việc nền (NC-A3): nhãn trạng thái, thanh tiến độ (vô định khi máy chủ không báo %),
 * nút hủy khi việc còn chạy, thông báo lỗi khi thất bại. Đi cùng `useJob`:
 *
 *   const job = useJob(jobId);
 *   <JobProgress status={job.status} progress={job.progress} error={job.error}
 *                onCancel={job.cancel} cancelling={job.cancelling} label="Đang soạn kế hoạch giảng dạy" />
 */
export function JobProgress({
  status,
  progress,
  error,
  label,
  onCancel,
  cancelling = false,
  className,
}: {
  status: JobStatus | null;
  progress: number | null;
  error?: string | null;
  /** Mô tả việc đang làm (thay nhãn trạng thái mặc định khi đang chạy) */
  label?: string;
  /** Có → hiện nút Hủy khi việc chưa kết thúc */
  onCancel?: () => void;
  cancelling?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  if (!status) return null;

  const running = status === "PENDING" || status === "RUNNING";
  const failed = status === "FAILED";
  const statusText = running && label ? label : t(`jobs.${status}`);
  const percent = progress === null ? null : Math.min(100, Math.max(0, progress));

  return (
    <div className={cn("rounded-xl border border-line bg-white p-4", className)}>
      <div className="flex items-center gap-3">
        {running && <Spinner size="sm" />}
        {status === "SUCCEEDED" && <CheckCircle2 className="h-4 w-4 text-success" aria-hidden />}
        {(failed || status === "CANCELLED") && <AlertCircle className={cn("h-4 w-4", failed ? "text-danger" : "text-slate-500")} aria-hidden />}
        <p className="min-w-0 flex-1 text-[14px] font-semibold text-slate-800" role="status" aria-live="polite">
          {statusText}
          {running && percent !== null && <span className="ml-1.5 font-bold text-brand">{percent}%</span>}
        </p>
        {running && onCancel && (
          <button
            type="button"
            onClick={onCancel}
            disabled={cancelling}
            className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-slate-600 transition hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200 disabled:opacity-60"
          >
            <X className="h-3.5 w-3.5" aria-hidden />
            {cancelling ? t("jobs.cancelling") : t("jobs.cancel")}
          </button>
        )}
      </div>

      {running && (
        <div
          role="progressbar"
          aria-label={label ?? t("jobs.progressLabel")}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
        >
          {percent === null ? (
            <div className="h-full w-1/3 animate-pulse rounded-full bg-brand/70" />
          ) : (
            <div className="h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${percent}%` }} />
          )}
        </div>
      )}

      {failed && (
        <p role="alert" className="mt-2 text-[13px] leading-relaxed text-danger">
          {error || t("jobs.failedDefault")}
        </p>
      )}
    </div>
  );
}
