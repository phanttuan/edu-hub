import { translate } from "../i18n";
import { isRealtimeConnected, onRealtimeEvent } from "../notifications/notification-store";
import { JOB_POLL_INTERVAL_MS, JobFailedError, isTerminalStatus, mergeJobUpdate } from "./job-state";
import { cancelJob, extractJobId, fetchJob, type JobView } from "./jobs-api";

/** Phụ thuộc bên ngoài của `waitForJob` — tách ra để kiểm thử không cần mạng / socket */
export interface JobWaitDeps {
  fetchJob: (jobId: string, signal?: AbortSignal) => Promise<JobView>;
  subscribe: (listener: (job: JobView) => void) => () => void;
  isConnected: () => boolean;
  cancelJob: (jobId: string) => Promise<void>;
}

const defaultDeps: JobWaitDeps = {
  fetchJob,
  subscribe: (listener) => onRealtimeEvent<JobView>("job:update", listener),
  isConnected: isRealtimeConnected,
  cancelJob,
};

export interface WaitForJobOptions {
  /** Ngừng chờ (rời trang / người dùng bấm hủy). Promise bị từ chối với AbortError. */
  signal?: AbortSignal;
  /** Mỗi khi trạng thái / tiến độ đổi */
  onUpdate?: (job: JobView) => void;
  /** Hủy luôn công việc trên máy chủ khi `signal` hủy (mặc định false: chỉ ngừng chờ, việc vẫn chạy) */
  cancelOnAbort?: boolean;
  /** Khoảng thăm dò dự phòng (ms), mặc định 4000 */
  pollIntervalMs?: number;
  /** Ghi đè phụ thuộc (kiểm thử) */
  deps?: Partial<JobWaitDeps>;
}

function abortError(): DOMException {
  return new DOMException("Đã ngừng chờ công việc", "AbortError");
}

/**
 * Chờ một công việc nền kết thúc: nghe `job:update` trên kết nối Socket.IO dùng chung, kèm thăm dò
 * `GET /jobs/:id` mỗi 4 giây khi socket im lặng (mất kết nối, sự kiện tới trước khi kịp đăng ký…).
 * SUCCEEDED → trả `result`; FAILED / CANCELLED → ném `JobFailedError` (thông điệp tiếng Việt của máy chủ).
 */
export function waitForJob<TResult = unknown>(jobId: string, options: WaitForJobOptions = {}): Promise<TResult> {
  const deps: JobWaitDeps = { ...defaultDeps, ...options.deps };
  const { signal, onUpdate, cancelOnAbort = false, pollIntervalMs = JOB_POLL_INTERVAL_MS } = options;

  return new Promise<TResult>((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    let current: JobView | undefined;
    let lastEventAt = 0;
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pollAbort = new AbortController();
    let unsubscribe: () => void = () => {};

    const cleanup = () => {
      settled = true;
      if (timer) clearTimeout(timer);
      unsubscribe();
      pollAbort.abort();
      signal?.removeEventListener("abort", onAbort);
    };

    const apply = (job: JobView) => {
      if (settled || job.id !== jobId) return;
      const merged = mergeJobUpdate(current, job);
      if (merged === current) return;
      current = merged;
      onUpdate?.(merged);
      if (!isTerminalStatus(merged.status)) return;
      cleanup();
      if (merged.status === "SUCCEEDED") resolve(merged.result as TResult);
      else
        reject(
          new JobFailedError(
            merged.error || (merged.status === "CANCELLED" ? translate("jobs.CANCELLED") : translate("jobs.failedDefault")),
            merged,
          ),
        );
    };

    unsubscribe = deps.subscribe((job) => {
      if (job?.id !== jobId) return;
      lastEventAt = Date.now();
      apply(job);
    });
    // Sự kiện tới đồng bộ ngay trong lúc đăng ký đã kết thúc việc → gỡ luôn bộ nghe vừa gắn
    if (settled) unsubscribe();

    const poll = async () => {
      if (settled) return;
      // Socket đang nối và vừa có sự kiện → bỏ qua lượt thăm dò này
      const quiet = !deps.isConnected() || Date.now() - lastEventAt >= pollIntervalMs * 2;
      if (quiet || !current) {
        try {
          apply(await deps.fetchJob(jobId, pollAbort.signal));
        } catch (err) {
          if (settled || (err as Error)?.name === "AbortError") return;
          // 4xx (không tồn tại / không có quyền) → không thử nữa; lỗi mạng → thử lại ở lượt sau
          const status = (err as { status?: unknown })?.status;
          if (typeof status === "number" && status >= 400 && status < 500) {
            cleanup();
            reject(err);
            return;
          }
        }
      }
      if (!settled) timer = setTimeout(poll, pollIntervalMs);
    };

    function onAbort() {
      if (settled) return;
      cleanup();
      if (cancelOnAbort) void deps.cancelJob(jobId).catch(() => {});
      reject(abortError());
    }
    signal?.addEventListener("abort", onAbort);

    // Lấy trạng thái ngay một lần: việc có thể đã xong trước khi kịp đăng ký nghe socket
    void poll();
  });
}

export interface RunJobOptions<TResult> extends WaitForJobOptions {
  /** Nhận `jobId` ngay khi máy chủ nhận việc (vd. để lưu, hiện nút hủy) */
  onStart?: (jobId: string) => void;
  /** Ép kiểu kết quả (vd. bóc lớp vỏ) */
  mapResult?: (result: unknown) => TResult;
}

/**
 * Mẫu "gọi API trả 202 { jobId } rồi chờ kết quả" trong một lời gọi:
 *
 *   const plan = await runJob(() => apiFetch(`/courses/${id}/teaching-plan/generate`, { method: "POST", body }), {
 *     onUpdate: (job) => setProgress(job.progress),
 *     signal: controller.signal,
 *   });
 *
 * API vẫn trả kết quả ngay (200, không có `jobId`) → trả nguyên phản hồi đó (đã bóc `{ data }`), nên nơi gọi không phải
 * biết thao tác đã chuyển sang hàng đợi hay chưa.
 */
export async function runJob<TResult = unknown>(
  startFn: () => Promise<unknown>,
  options: RunJobOptions<TResult> = {},
): Promise<TResult> {
  const response = await startFn();
  const jobId = extractJobId(response);
  const map = options.mapResult ?? ((r: unknown) => r as TResult);
  if (!jobId) {
    const body = response && typeof response === "object" && "data" in response ? (response as { data: unknown }).data : response;
    return map(body);
  }
  options.onStart?.(jobId);
  return map(await waitForJob<unknown>(jobId, options));
}
