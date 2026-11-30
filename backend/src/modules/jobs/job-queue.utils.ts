import { HttpException } from '@nestjs/common';
import {
  type JobStatusValue,
  type JobView,
  PermanentJobError,
  type QueueName,
} from '../../common/jobs/job-queue.js';

export const QUEUE_NAMES: readonly QueueName[] = ['ai', 'notify', 'mail', 'export', 'finalize', 'maintenance'];

/** Số việc chạy đồng thời tối đa của MỘT tiến trình worker theo hàng đợi (ghi đè bằng JOB_CONCURRENCY) */
export const DEFAULT_CONCURRENCY: Readonly<Record<QueueName, number>> = {
  ai: 2,
  notify: 4,
  mail: 4,
  export: 1,
  finalize: 4,
  maintenance: 1,
};

/** Thông báo hiển thị khi lỗi không có câu tiếng Việt an toàn (lỗi lập trình, lỗi mạng, lỗi DB…) */
export const GENERIC_JOB_ERROR = 'Công việc gặp lỗi khi xử lý. Vui lòng thử lại sau.';
export const STALE_JOB_ERROR = 'Công việc bị gián đoạn do máy chủ khởi động lại.';
export const MISSING_HANDLER_ERROR = 'Hệ thống chưa hỗ trợ loại công việc này.';

const RETRY_BASE_MS = 5_000;
const RETRY_MAX_MS = 10 * 60_000;

/**
 * Thời gian chờ trước lần thử lại thứ `attempt + 1` (attempt = số lần đã chạy, từ 1): lùi theo hàm mũ
 * 5s → 10s → 20s… tối đa 10 phút, kèm jitter nửa khoảng (50–100%) để nhiều việc lỗi cùng lúc không dồn lại một nhịp.
 */
export function computeRetryDelayMs(attempt: number, random: () => number = Math.random): number {
  const exp = Math.min(RETRY_MAX_MS, RETRY_BASE_MS * 2 ** Math.max(0, attempt - 1));
  return Math.round(exp / 2 + random() * (exp / 2));
}

/** Câu tiếng Việt an toàn để hiển thị cho người dùng — không bao giờ lộ chi tiết nội bộ */
export function publicErrorMessage(error: unknown): string {
  if (error instanceof PermanentJobError) return oneLine(error.message) || GENERIC_JOB_ERROR;
  if (error instanceof HttpException && error.getStatus() < 500) {
    const res = error.getResponse();
    const message = typeof res === 'string' ? res : (res as { message?: unknown })?.message;
    if (typeof message === 'string' && message.trim()) return oneLine(message);
  }
  return GENERIC_JOB_ERROR;
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, ' ').trim().slice(0, 500);
}

/** Lỗi không nên thử lại: lỗi nghiệp vụ tường minh hoặc lỗi 4xx (dữ liệu sai thì chạy lại vẫn sai) */
export function isPermanentError(error: unknown): boolean {
  return error instanceof PermanentJobError || (error instanceof HttpException && error.getStatus() < 500);
}

/**
 * Cột `last_error` lưu dòng đầu là câu an toàn cho người dùng, các dòng sau là chi tiết nội bộ (chỉ để gỡ lỗi).
 * `JobView.error` chỉ đọc dòng đầu.
 */
export function formatLastError(error: unknown): string {
  const detail =
    error instanceof Error ? `${error.name}: ${error.message}\n${error.stack ?? ''}` : safeStringify(error);
  return `${publicErrorMessage(error)}\n${detail}`.slice(0, 8_000);
}

export function publicPartOfLastError(lastError: string | null | undefined): string | null {
  if (!lastError) return null;
  return lastError.split('\n', 1)[0] || GENERIC_JOB_ERROR;
}

function safeStringify(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

export type FailureDecision =
  | { status: 'FAILED' }
  | { status: 'PENDING'; delayMs: number };

/** Lượt chạy lỗi: thất bại hẳn (lỗi vĩnh viễn / hết lượt) hay hẹn thử lại */
export function decideFailure(
  error: unknown,
  attempt: number,
  maxAttempts: number,
  random: () => number = Math.random,
): FailureDecision {
  if (isPermanentError(error) || attempt >= maxAttempts) return { status: 'FAILED' };
  return { status: 'PENDING', delayMs: computeRetryDelayMs(attempt, random) };
}

/** Payload / kết quả → JSON thuần: BigInt thành chuỗi, Date thành ISO, bỏ `undefined` */
export function toJsonValue<T = unknown>(value: unknown): T {
  if (value === undefined) return null as T;
  return JSON.parse(JSON.stringify(value, (_key, v: unknown) => (typeof v === 'bigint' ? v.toString() : v))) as T;
}

/** "ai=1,export=2" → ghi đè giới hạn đồng thời; giá trị sai bị bỏ qua */
export function parseConcurrency(raw: string | undefined): Record<QueueName, number> {
  const result: Record<QueueName, number> = { ...DEFAULT_CONCURRENCY };
  for (const part of (raw ?? '').split(',')) {
    const [name, value] = part.split('=').map((s) => s.trim());
    const n = Number(value);
    if ((QUEUE_NAMES as readonly string[]).includes(name) && Number.isInteger(n) && n >= 0 && n <= 50) {
      result[name as QueueName] = n;
    }
  }
  return result;
}

/** "ai, notify" → danh sách hàng đợi hợp lệ; bỏ trống → mọi hàng đợi */
export function parseQueues(raw: string | undefined): QueueName[] {
  const wanted = (raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!wanted.length) return [...QUEUE_NAMES];
  return QUEUE_NAMES.filter((q) => wanted.includes(q));
}

export interface JobRow {
  id: bigint;
  queue: string;
  type: string;
  status: string;
  progress: number | null;
  result: unknown;
  lastError: string | null;
  attempts: number;
  createdAt: Date;
  finishedAt: Date | null;
}

export function toJobView(row: JobRow): JobView {
  const status = row.status as JobStatusValue;
  return {
    id: row.id.toString(),
    queue: row.queue as QueueName,
    type: row.type,
    status,
    progress: row.progress,
    result: status === 'SUCCEEDED' ? (row.result ?? null) : null,
    error: status === 'FAILED' ? publicPartOfLastError(row.lastError) : null,
    attempts: row.attempts,
    createdAt: row.createdAt.toISOString(),
    finishedAt: row.finishedAt ? row.finishedAt.toISOString() : null,
  };
}

