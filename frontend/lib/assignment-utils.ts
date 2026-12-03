import type { AssignmentDto } from "./types/assignment";
import type { SubmissionBlockReason, SubmissionDto, SubmissionWindowDto } from "./types/submission";
import { translate } from "./i18n";
import { formatDateAndTime, formatDuration } from "./format-date";

/** NC-C6: định dạng ngày giờ / thời lượng / điểm đã gộp vào lib/format-date.ts, lib/format-number.ts — giữ tên cũ cho nơi gọi hiện có */
export { formatDateTimeLong, formatDuration } from "./format-date";
export { formatScore } from "./format-number";

/** "dd/MM/yyyy HH:mm"; rỗng → "—"; chuỗi không phải ngày → giữ nguyên chuỗi (như trước) */
export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  return formatDateAndTime(iso, "") || iso;
}

export function timeRemainingLabel(dueAt: string, submission: SubmissionDto | null, now = Date.now()) {
  const due = new Date(dueAt).getTime();
  if (submission) {
    const diff = new Date(submission.submittedAt).getTime() - due;
    return diff > 0
      ? { text: translate("assignment.submittedLateBy", { duration: formatDuration(diff) }), tone: "danger" as const }
      : { text: translate("assignment.submittedEarlyBy", { duration: formatDuration(diff) }), tone: "success" as const };
  }
  const diff = due - now;
  if (diff < 0) return { text: translate("assignment.overdueBy", { duration: formatDuration(diff) }), tone: "danger" as const };
  if (diff < 24 * 60 * 60 * 1000) {
    return { text: translate("assignment.remainingTime", { duration: formatDuration(diff) }), tone: "warning" as const };
  }
  return { text: translate("assignment.remainingTime", { duration: formatDuration(diff) }), tone: "neutral" as const };
}

export type SubmissionStateTone = "neutral" | "success" | "warning" | "danger" | "info";

export function submissionStateLabel(
  submission: Pick<SubmissionDto, "status" | "isLate"> | null | undefined,
  window?: Pick<SubmissionWindowDto, "isPastDue"> | null,
): { label: string; tone: SubmissionStateTone } {
  if (!submission) {
    return window?.isPastDue
      ? { label: translate("assignment.stateMissingOverdue"), tone: "danger" }
      : { label: translate("assignment.stateNotSubmitted"), tone: "neutral" };
  }
  if (submission.status === "GRADED") {
    return submission.isLate
      ? { label: translate("assignment.stateGradedLate"), tone: "info" }
      : { label: translate("assignment.stateGraded"), tone: "info" };
  }
  return submission.isLate
    ? { label: translate("assignment.stateSubmittedLate"), tone: "warning" }
    : { label: translate("assignment.stateSubmitted"), tone: "success" };
}

export const BLOCK_REASON_TEXT: Record<SubmissionBlockReason, string> = {
  get DRAFT() { return translate("assignment.block.DRAFT"); },
  get CLOSED() { return translate("assignment.block.CLOSED"); },
  get NOT_OPEN() { return translate("assignment.block.NOT_OPEN"); },
  get PAST_DUE() { return translate("assignment.block.PAST_DUE"); },
  get PAST_CUTOFF() { return translate("assignment.block.PAST_CUTOFF"); },
  get COURSE_ARCHIVED() { return translate("assignment.block.COURSE_ARCHIVED"); },
  get COURSE_CLOSED() { return translate("assignment.block.COURSE_CLOSED"); },
  get GRADED() { return translate("assignment.block.GRADED"); },
  get GRADE_RECORDED() { return translate("assignment.block.GRADE_RECORDED"); },
};

export function submissionTypesLabel(a: Pick<AssignmentDto, "allowTextSubmission" | "allowFileSubmission">): string {
  if (a.allowTextSubmission && a.allowFileSubmission) return translate("assignment.typeTextAndFile");
  if (a.allowTextSubmission) return translate("assignment.typeTextOnly");
  if (a.allowFileSubmission) return translate("assignment.typeFileOnly");
  return translate("assignment.typeNone");
}


// ===========================================================================
// NC-A2: chuyển bài trước / sau trên danh sách bài nộp phân trang (trang chấm bài)
// ===========================================================================

/** Vị trí (tính từ 0) của một dòng trong toàn danh sách: trang đánh số từ 1 */
export function absolutePosition(page: number, limit: number, index: number): number {
  return (page - 1) * limit + index;
}

/** Trang (từ 1) và chỉ số trong trang của vị trí tuyệt đối `position` */
export function pageOfPosition(position: number, limit: number): { page: number; index: number } {
  return { page: Math.floor(position / limit) + 1, index: position % limit };
}

/**
 * Bài liền trước (`dir = -1`) / liền sau (`dir = 1`) của vị trí hiện tại — có thể nằm ở trang khác.
 * null khi đã ở đầu / cuối danh sách hoặc vị trí không hợp lệ.
 */
export function neighborPosition(
  position: number,
  total: number,
  limit: number,
  dir: -1 | 1,
): { page: number; index: number } | null {
  if (position < 0 || limit <= 0) return null;
  const target = position + dir;
  if (target < 0 || target >= total) return null;
  return pageOfPosition(target, limit);
}

/**
 * Thứ tự quét các trang để tìm "bài chưa chấm kế tiếp": từ trang hiện tại tới cuối rồi vòng lại đầu
 * (giống hành vi cũ khi cả lớp nằm trên một trang).
 */
export function pageScanOrder(currentPage: number, totalPages: number): number[] {
  if (totalPages <= 0) return [];
  const start = Math.min(Math.max(1, currentPage), totalPages);
  const pages: number[] = [];
  for (let p = start; p <= totalPages; p++) pages.push(p);
  for (let p = 1; p < start; p++) pages.push(p);
  return pages;
}

/**
 * Bài chưa chấm kế tiếp trong các trang đã tải (theo `pageScanOrder`): trên trang đầu tiên chỉ xét các dòng sau
 * `fromIndex`; các trang sau xét toàn bộ; cuối cùng xét phần đầu của trang hiện tại (vòng lại). Bỏ qua `excludeId`.
 */
export function findNextUngraded<T extends { id: string; status: string }>(
  pages: T[][],
  fromIndex: number,
  excludeId: string,
): T | null {
  const ok = (s: T) => s.id !== excludeId && s.status !== "GRADED";
  const [first = [], ...rest] = pages;
  const after = first.slice(fromIndex + 1).find(ok);
  if (after) return after;
  for (const items of rest) {
    const hit = items.find(ok);
    if (hit) return hit;
  }
  return first.slice(0, Math.max(0, fromIndex)).find(ok) ?? null;
}

/** Khóa sessionStorage giữ mã việc nền tạo gói .zip bài nộp — quay lại trang vẫn theo dõi tiếp */
export const submissionsExportStorageKey = (assignmentId: string) => `submissions-export:${assignmentId}`;
