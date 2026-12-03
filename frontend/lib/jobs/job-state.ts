import type { JobStatus, JobView } from "./jobs-api";

/** Khoảng thăm dò dự phòng khi chưa có sự kiện realtime (ms) */
export const JOB_POLL_INTERVAL_MS = 4_000;
/** Sự kiện realtime gần nhất cách đây chưa tới ngần này → tin vào socket, không thăm dò */
export const JOB_EVENT_FRESH_MS = 10_000;

const TERMINAL: ReadonlySet<JobStatus> = new Set(["SUCCEEDED", "FAILED", "CANCELLED"]);

/** Việc đã kết thúc (thành công / thất bại / bị hủy) — dừng chờ, dừng thăm dò */
export function isTerminalStatus(status: JobStatus | null | undefined): boolean {
  return !!status && TERMINAL.has(status);
}

/**
 * Gộp bản cập nhật mới vào trạng thái đang có. Sự kiện socket và kết quả thăm dò có thể tới lệch thứ tự:
 * - đã kết thúc thì không quay lại trạng thái đang chạy;
 * - cùng đang chạy thì tiến độ không lùi.
 * Khác id → bỏ qua bản cập nhật.
 */
export function mergeJobUpdate<T>(prev: JobView<T> | undefined, next: JobView<T>): JobView<T> {
  if (!prev) return next;
  if (prev.id !== next.id) return prev;
  if (isTerminalStatus(prev.status) && !isTerminalStatus(next.status)) return prev;
  if (!isTerminalStatus(next.status) && prev.status === next.status) {
    const progress = Math.max(prev.progress ?? 0, next.progress ?? 0);
    return { ...next, progress: next.progress === null && prev.progress === null ? null : progress };
  }
  return next;
}

/**
 * Khoảng thăm dò kế tiếp (ms), hoặc false nếu không cần:
 * - việc đã kết thúc → dừng;
 * - socket đang nối và vừa nhận sự kiện của việc này → dựa vào socket, chỉ hỏi lại thưa (10 giây) phòng khi socket im hẳn;
 * - còn lại (chưa có sự kiện nào, socket mất) → thăm dò mỗi 4 giây.
 */
export function jobPollInterval(
  status: JobStatus | null | undefined,
  opts: { connected: boolean; lastEventAt: number | null; now: number },
): number | false {
  if (isTerminalStatus(status)) return false;
  if (opts.connected && opts.lastEventAt !== null && opts.now - opts.lastEventAt < JOB_EVENT_FRESH_MS) return JOB_EVENT_FRESH_MS;
  return JOB_POLL_INTERVAL_MS;
}

/** Tiến độ hiển thị 0..100 (null → không xác định, thanh chạy vô định) */
export function clampProgress(progress: number | null | undefined): number | null {
  if (progress === null || progress === undefined || !Number.isFinite(progress)) return null;
  return Math.min(100, Math.max(0, Math.round(progress)));
}

/** Lỗi khi chờ một công việc không thành công (FAILED / CANCELLED) */
export class JobFailedError extends Error {
  constructor(
    message: string,
    readonly job: JobView,
  ) {
    super(message);
    this.name = "JobFailedError";
  }

  /** Việc bị người dùng hủy (không cần báo lỗi đỏ) */
  get cancelled(): boolean {
    return this.job.status === "CANCELLED";
  }
}
