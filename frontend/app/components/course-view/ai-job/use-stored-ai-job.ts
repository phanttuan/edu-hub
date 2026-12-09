"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useJob, extractJobId, type UseJobResult } from "@/lib/jobs";
import { unwrapData } from "@/lib/api/http-client";
import { translate } from "@/lib/i18n";
import { useRefreshAiQuota } from "@/app/components/common/AiQuotaBadge";
import { clearStoredJob, readStoredJob, storeJob } from "./ai-job-storage";

export interface StoredAiJobHandlers<T> {
  /** Việc xong — `result` có đúng hình dạng `data` của phản hồi đồng bộ trước đây */
  onSuccess: (result: T) => void;
  /** Việc thất bại / bị hủy. `restored` = việc tiếp tục theo dõi sau khi quay lại trang */
  onFailure?: (info: { message: string; cancelled: boolean; restored: boolean }) => void;
}

export interface StoredAiJob<T> {
  /** Trạng thái việc đang theo dõi (để vẽ `<JobProgress>`) */
  job: UseJobResult<T>;
  /** Có việc đang chờ / đang chạy */
  running: boolean;
  /**
   * Gọi API khởi chạy (trả 202 `{ jobId }`) rồi theo dõi việc. API trả kết quả ngay (không có jobId) → gọi `onSuccess` luôn.
   * Lỗi khởi chạy (409, 429, 400…) được ném lại cho nơi gọi xử lý.
   */
  start: (startFn: () => Promise<unknown>) => Promise<void>;
}

/**
 * NC-D1: theo dõi một yêu cầu AI chạy qua hàng đợi, nhớ `jobId` trong sessionStorage theo `storageKey`
 * để rời trang rồi quay lại vẫn thấy tiến độ / nhận kết quả. Sau mỗi lần chạy (thành công hay không) làm mới số lượt AI.
 */
export function useStoredAiJob<T>(storageKey: string, handlers: StoredAiJobHandlers<T>): StoredAiJob<T> {
  const [jobId, setJobId] = useState<string | null>(null);
  const job = useJob<T>(jobId);
  const refreshQuota = useRefreshAiQuota();
  const handled = useRef<string | null>(null);
  const restored = useRef<string | null>(null);
  const handlersRef = useRef(handlers);
  const refreshRef = useRef(refreshQuota);
  useEffect(() => {
    handlersRef.current = handlers;
    refreshRef.current = refreshQuota;
  });

  // Khôi phục việc đang chạy của tab này (chỉ đọc sessionStorage sau khi gắn vào trình duyệt)
  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      if (!active) return;
      const stored = readStoredJob(storageKey);
      restored.current = stored;
      handled.current = null;
      setJobId(stored);
    });
    return () => {
      active = false;
    };
  }, [storageKey]);

  useEffect(() => {
    if (!jobId || handled.current === jobId) return;
    const lost = !job.job && !!job.error; // 404 / không có quyền: việc đã hết hạn hoặc không còn
    if (!job.done && !lost) return;
    handled.current = jobId;
    clearStoredJob(storageKey, jobId);
    const wasRestored = restored.current === jobId;
    if (job.status === "SUCCEEDED") handlersRef.current.onSuccess(job.result as T);
    else if (!(lost && wasRestored)) {
      handlersRef.current.onFailure?.({
        message: job.error || translate(job.status === "CANCELLED" ? "jobs.CANCELLED" : "jobs.failedDefault"),
        cancelled: job.status === "CANCELLED",
        restored: wasRestored,
      });
    }
    refreshRef.current();
  }, [job.done, job.error, job.job, job.result, job.status, jobId, storageKey]);

  const start = useCallback(
    async (startFn: () => Promise<unknown>) => {
      let response: unknown;
      try {
        response = await startFn();
      } catch (error) {
        refreshRef.current();
        throw error;
      }
      const id = extractJobId(response);
      if (!id) {
        handlersRef.current.onSuccess(unwrapData<T>(response));
        refreshRef.current();
        return;
      }
      storeJob(storageKey, id);
      restored.current = null;
      handled.current = null;
      setJobId(id);
    },
    [storageKey],
  );

  const running = !!jobId && !job.done && !(!job.job && !!job.error);
  return { job, running, start };
}
