"use client";

import { Download, FolderDown, RotateCcw, X } from "lucide-react";
import { JobProgress } from "@/components/ui/JobProgress";
import { Button } from "@/components/ui";
import { formatDateTime } from "@/lib/assignment-utils";
import { useI18n } from "@/lib/i18n";
import type { SubmissionsExportState } from "./use-submissions-export";

/** NC-A3: tiến độ / kết quả việc nền tạo gói .zip bài nộp */
export default function SubmissionsExportPanel({ state }: { state: SubmissionsExportState }) {
  const { t } = useI18n();
  const { jobId, job } = state;
  if (!jobId || !job.status) return null;

  if (job.status === "SUCCEEDED") {
    const result = job.result;
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-200 bg-success-soft px-4 py-3" role="status">
        <FolderDown className="h-5 w-5 shrink-0 text-success" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-slate-800">{t("assignmentView.exportReadyTitle")}</p>
          {result && (
            <p className="text-[12.5px] text-muted">
              {t("assignmentView.exportReadyDesc", { count: result.fileCount, date: formatDateTime(result.expiresAt) })}
            </p>
          )}
        </div>
        <Button size="sm" icon={Download} loading={state.downloading} onClick={() => void state.download()}>
          {t("assignmentView.exportDownloadBtn")}
        </Button>
        <Button size="sm" variant="secondary" icon={RotateCcw} disabled={state.busy} onClick={() => void state.start()}>
          {t("assignmentView.exportRegenerateBtn")}
        </Button>
        <button
          type="button"
          onClick={state.dismiss}
          aria-label={t("assignmentView.exportDismissAria")}
          className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 hover:bg-white hover:text-slate-700"
        >
          <X className="h-4 w-4" aria-hidden />
        </button>
      </div>
    );
  }

  const finished = job.status === "FAILED" || job.status === "CANCELLED";
  return (
    <div className="space-y-2">
      <JobProgress
        status={job.status}
        progress={job.progress}
        error={job.error}
        label={t("assignmentView.exportRunning")}
        onCancel={() => void job.cancel()}
        cancelling={job.cancelling}
      />
      {finished && (
        <div className="flex justify-end gap-2">
          <Button size="sm" variant="secondary" icon={RotateCcw} disabled={state.busy} onClick={() => void state.start()}>
            {t("assignmentView.exportRegenerateBtn")}
          </Button>
          <Button size="sm" variant="ghost" icon={X} onClick={state.dismiss}>
            {t("common.close")}
          </Button>
        </div>
      )}
    </div>
  );
}
