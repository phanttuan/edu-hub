"use client";

import { useEffect, useRef, useState } from "react";
import { downloadSubmissionsExport, exportAllSubmissions } from "@/lib/api/submission-api";
import { ApiError, isAbortError } from "@/lib/api/http-client";
import { JobFailedError, useJob } from "@/lib/jobs";
import { submissionsExportStorageKey } from "@/lib/assignment-utils";
import type { SubmissionExportResult } from "@/lib/types/submission";
import { toast } from "@/components/ui/Toast";
import { translate } from "@/lib/i18n";

function readStoredJob(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStoredJob(key: string, jobId: string | null) {
  try {
    if (jobId) window.sessionStorage.setItem(key, jobId);
    else window.sessionStorage.removeItem(key);
  } catch {
    // Trình duyệt chặn sessionStorage → chỉ mất khả năng theo dõi tiếp khi quay lại trang
  }
}

/**
 * NC-A3: tải toàn bộ bài nộp dạng .zip qua việc nền. `start()` gửi `POST …/submissions/export` rồi chờ việc xong và
 * tự tải gói về; mã việc lưu theo bài tập trong sessionStorage nên rời trang rồi quay lại vẫn thấy tiến độ / nút tải.
 */
export function useSubmissionsExport(courseId: string, assignmentId: string) {
  const storageKey = submissionsExportStorageKey(assignmentId);
  const [jobId, setJobIdState] = useState<string | null>(() => readStoredJob(storageKey));
  const [starting, setStarting] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const job = useJob<SubmissionExportResult>(jobId);
  const waitRef = useRef<AbortController | null>(null);

  // Rời trang → chỉ ngừng chờ, việc nền vẫn chạy tiếp trên máy chủ
  useEffect(() => () => waitRef.current?.abort(), []);

  const setJobId = (id: string | null) => {
    setJobIdState(id);
    writeStoredJob(storageKey, id);
  };

  const download = async (id: string, result?: SubmissionExportResult) => {
    setDownloading(true);
    try {
      const count = await downloadSubmissionsExport(courseId, assignmentId, id, result?.fileName);
      toast.success(translate("assignmentView.downloadingZipToast"), translate("assignmentView.downloadingZipDesc", { count }));
    } catch (err) {
      const status = err instanceof ApiError ? err.status : 0;
      if (status === 404 || status === 409) toast.warning(translate("assignmentView.exportNotReady"));
      else if (status === 410) {
        toast.error(translate("assignmentView.exportExpired"));
        setJobId(null);
      } else {
        toast.error(translate("assignmentView.downloadZipFailedToast"), (err as Error)?.message || translate("assignmentView.tryLater"));
      }
    } finally {
      setDownloading(false);
    }
  };

  const start = async () => {
    waitRef.current?.abort();
    const controller = new AbortController();
    waitRef.current = controller;
    setStarting(true);
    let startedId: string | null = null;
    try {
      const result = await exportAllSubmissions(courseId, assignmentId, {
        signal: controller.signal,
        onStart: (id) => {
          startedId = id;
          setJobId(id);
          setStarting(false);
        },
      });
      if (startedId) await download(startedId, result);
    } catch (err) {
      if (isAbortError(err) || (err instanceof JobFailedError && err.cancelled)) return;
      // Việc thất bại: khung tiến độ đã hiện lỗi; chỉ báo toast khi chưa kịp tạo việc
      if (!startedId) {
        toast.error(translate("assignmentView.exportFailedToast"), (err as Error)?.message || translate("assignmentView.tryLater"));
      }
    } finally {
      setStarting(false);
    }
  };

  const running = job.status === "PENDING" || job.status === "RUNNING";
  return {
    jobId,
    job,
    /** Đang gửi yêu cầu hoặc việc nền đang chạy */
    busy: starting || running,
    downloading,
    start,
    download: () => (jobId ? download(jobId, job.result) : Promise.resolve()),
    dismiss: () => {
      waitRef.current?.abort();
      setJobId(null);
    },
  };
}

export type SubmissionsExportState = ReturnType<typeof useSubmissionsExport>;
