import { apiFetch, unwrapData } from "../api/http-client";

/**
 * NC-A3: công việc nền — khớp `JobView` của backend (`backend/src/common/jobs/job-queue.ts`):
 * hình dạng của `GET /jobs/:id` và payload sự kiện Socket.IO `job:update`.
 */
export type JobQueueName = "ai" | "notify" | "mail" | "export" | "finalize" | "maintenance";
export type JobStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED" | "CANCELLED";

export interface JobView<TResult = unknown> {
  id: string;
  queue: JobQueueName;
  type: string;
  status: JobStatus;
  /** 0..100; null khi việc không báo tiến độ */
  progress: number | null;
  /** Kết quả khi SUCCEEDED (thân phản hồi của thao tác gốc) */
  result: TResult;
  /** Thông báo lỗi tiếng Việt, hiển thị được cho người dùng */
  error: string | null;
  attempts: number;
  createdAt: string;
  finishedAt: string | null;
}

/** Phản hồi 202 của API khởi chạy việc nền: `{ message, data: { jobId } }` */
export interface JobAccepted {
  jobId: string;
}

/** Trạng thái thông tin của một công việc (GET /jobs/:id). 404 khi không tồn tại hoặc không phải việc của mình. */
export async function fetchJob<TResult = unknown>(jobId: string, signal?: AbortSignal): Promise<JobView<TResult>> {
  const res = await apiFetch<unknown>(`/jobs/${encodeURIComponent(jobId)}`, { signal, skipAuthRedirect: false });
  return unwrapData<JobView<TResult>>(res);
}

/** Hủy công việc (DELETE /jobs/:id) — việc đang chạy dừng ở lần kiểm tra kế tiếp, việc đang chờ hủy ngay */
export async function cancelJob(jobId: string): Promise<void> {
  await apiFetch(`/jobs/${encodeURIComponent(jobId)}`, { method: "DELETE" });
}

/**
 * Lấy `jobId` từ phản hồi của API khởi chạy (có hoặc không có lớp vỏ `{ data }`).
 * Không có → null (API trả kết quả ngay, không qua hàng đợi).
 */
export function extractJobId(response: unknown): string | null {
  const body = unwrapData<unknown>(response);
  const id = (body as { jobId?: unknown } | null)?.jobId;
  if (typeof id === "string" && id) return id;
  if (typeof id === "number" && Number.isFinite(id)) return String(id);
  return null;
}
