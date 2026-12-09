import { JobFailedError } from "@/lib/jobs/job-state";

/** Phân loại lỗi của một yêu cầu AI chạy qua hàng đợi (NC-D1) để giao diện báo đúng cách */
export type AiErrorKind =
  /** Người dùng hủy / rời trang — không báo lỗi đỏ */
  | "cancelled"
  /** 429 AI_QUOTA_EXCEEDED hoặc bị giới hạn tần suất */
  | "quota"
  /** 409: đang có một yêu cầu AI khác cho cùng nội dung */
  | "conflict"
  /** Việc nền thất bại (thông điệp tiếng Việt từ máy chủ) */
  | "failed"
  | "other";

export interface AiErrorInfo {
  kind: AiErrorKind;
  message: string;
  /** Số giây nên chờ trước khi thử lại (429) */
  retryAfterSeconds?: number;
}

/**
 * Câu tiếng Việt an toàn cho người dùng: ưu tiên thông điệp của máy chủ (ApiError / JobFailedError đã là tiếng Việt),
 * thiếu thì dùng `fallback` của nơi gọi.
 */
export function describeAiError(error: unknown, fallback: string): AiErrorInfo {
  const text = error instanceof Error ? error.message.trim() : "";
  if (error instanceof JobFailedError) {
    return { kind: error.cancelled ? "cancelled" : "failed", message: text || fallback };
  }
  if ((error as { name?: unknown } | null)?.name === "AbortError") return { kind: "cancelled", message: text || fallback };
  const status = (error as { status?: unknown } | null)?.status;
  const retryAfter = (error as { retryAfterSeconds?: unknown } | null)?.retryAfterSeconds;
  if (status === 429) {
    return {
      kind: "quota",
      message: text || fallback,
      ...(typeof retryAfter === "number" && retryAfter > 0 ? { retryAfterSeconds: retryAfter } : {}),
    };
  }
  if (status === 409) return { kind: "conflict", message: text || fallback };
  return { kind: "other", message: text || fallback };
}
