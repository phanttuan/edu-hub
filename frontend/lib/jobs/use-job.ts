"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "../query/keys";
import { isRealtimeConnected, onRealtimeEvent } from "../notifications/notification-store";
import { clampProgress, isTerminalStatus, jobPollInterval, mergeJobUpdate } from "./job-state";
import { cancelJob, fetchJob, type JobStatus, type JobView } from "./jobs-api";

export interface UseJobResult<TResult> {
  /** Toàn bộ thông tin việc (undefined khi chưa tải lần đầu / không có jobId) */
  job: JobView<TResult> | undefined;
  status: JobStatus | null;
  /** 0..100, null = không xác định */
  progress: number | null;
  /** Kết quả khi SUCCEEDED */
  result: TResult | undefined;
  /** Thông báo lỗi tiếng Việt (việc thất bại, hoặc không tải được trạng thái) */
  error: string | null;
  /** Đã kết thúc (thành công / thất bại / hủy) */
  done: boolean;
  /** Hủy việc trên máy chủ (DELETE /jobs/:id) */
  cancel: () => Promise<void>;
  cancelling: boolean;
}

/**
 * Theo dõi một công việc nền (NC-A3): nghe sự kiện `job:update` trên kết nối Socket.IO dùng chung của
 * kho thông báo (không mở kết nối thứ hai) và thăm dò `GET /jobs/:id` mỗi 4 giây khi chưa có sự kiện
 * (socket mất / sự kiện tới trước khi kịp nghe). Dừng thăm dò khi việc kết thúc.
 *
 *   const { status, progress, result, error, cancel } = useJob<TeachingPlan>(jobId);
 *
 * `jobId` null / undefined → không làm gì (chưa bắt đầu việc).
 */
export function useJob<TResult = unknown>(jobId: string | null | undefined): UseJobResult<TResult> {
  const client = useQueryClient();
  const lastEventAt = useRef<number | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const key = queryKeys.jobs.detail(jobId ?? "");

  const query = useQuery({
    queryKey: key,
    enabled: !!jobId,
    queryFn: async ({ signal }) => {
      const fresh = await fetchJob<TResult>(jobId as string, signal);
      // Sự kiện socket mới hơn có thể đã tới trong lúc chờ phản hồi → gộp, không ghi đè lùi
      return mergeJobUpdate(client.getQueryData<JobView<TResult>>(key), fresh);
    },
    staleTime: 0,
    refetchInterval: (q) =>
      jobPollInterval(q.state.data?.status, { connected: isRealtimeConnected(), lastEventAt: lastEventAt.current, now: Date.now() }),
    refetchIntervalInBackground: true,
  });

  useEffect(() => {
    if (!jobId) return;
    lastEventAt.current = null;
    return onRealtimeEvent<JobView<TResult>>("job:update", (job) => {
      if (job?.id !== jobId) return;
      lastEventAt.current = Date.now();
      client.setQueryData<JobView<TResult>>(queryKeys.jobs.detail(jobId), (prev) => mergeJobUpdate(prev, job));
    });
  }, [client, jobId]);

  const cancel = useCallback(async () => {
    if (!jobId) return;
    setCancelling(true);
    try {
      await cancelJob(jobId);
      await client.invalidateQueries({ queryKey: queryKeys.jobs.detail(jobId) });
    } finally {
      setCancelling(false);
    }
  }, [client, jobId]);

  const job = jobId ? query.data : undefined;
  const status = job?.status ?? null;
  return {
    job,
    status,
    progress: clampProgress(job?.progress),
    result: status === "SUCCEEDED" ? job?.result : undefined,
    error: job?.error ?? (query.error ? (query.error as Error).message : null),
    done: isTerminalStatus(status),
    cancel,
    cancelling,
  };
}
