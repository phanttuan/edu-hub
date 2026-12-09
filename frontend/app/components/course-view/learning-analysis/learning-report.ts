import { ApiError, apiFetch, unwrapData } from "@/lib/api/http-client";
import { translate } from "@/lib/i18n";
import type { LearningMember } from "../LearningMembers";
import type { LearningFinding } from "../LearningFollowUps";

export interface LearningActivity {
  id: string;
  title: string;
  kind: "lesson" | "assignment" | "quiz";
  phase: "OPEN" | "CLOSED" | "OVERDUE" | null;
  participated: number;
  missing?: number | null;
  late: number;
  inProgress: number;
  awaitingGrade: number;
  scores: { count: number; averagePercent: number; belowHalf: number } | null;
  overlap?: {
    low: number; other: number;
    lowWithoutCompletion: number | null; otherWithoutCompletion: number | null;
    lowMissingAssignment: number | null; otherMissingAssignment: number | null;
  };
}

export interface LearningReport {
  health: "OK" | "ATTENTION" | "SERIOUS" | "UNKNOWN";
  fingerprint: string;
  processing: boolean;
  completedAt: string | null;
  members: LearningMember[];
  findings: LearningFinding[];
  limitedFindings: { key: string; title: string; evidenceIds: string[] }[];
  snapshot: {
    totalStudents: number;
    participated: number;
    hasEvidence: boolean;
    modules: { id: string; title: string; participated: number; activities: LearningActivity[] }[];
  };
  interpretation: {
    summary: string;
    priorities: { evidenceId: string; finding: string; reason: string; action: string; measure: string }[];
  } | null;
}

export function evidenceKey(activity: Pick<LearningActivity, "kind" | "id">) {
  return `${activity.kind}-${activity.id}`;
}

const endpoint = (courseId: string) => `/courses/${courseId}/learning-analysis`;

/** Báo cáo tình hình học tập hiện có (không gọi AI) */
export async function fetchLearningReport(courseId: string, signal?: AbortSignal): Promise<LearningReport> {
  return unwrapData<LearningReport>(
    await apiFetch(endpoint(courseId), { signal, skipAuthRedirect: true, cache: "no-store" }),
  );
}

/** NC-D1: xếp phần diễn giải AI vào hàng đợi → 202 `{ jobId }`; `job.result` có hình dạng `LearningReport` */
export function requestLearningInterpretation(courseId: string): Promise<unknown> {
  return apiFetch(`${endpoint(courseId)}/interpret`, { method: "POST", skipAuthRedirect: true, cache: "no-store" });
}

export function reportError(error: unknown) {
  if (error instanceof ApiError && error.status !== 429 && error.retryAfterSeconds) {
    return translate("learningAnalysis.rateLimitedError", { seconds: error.retryAfterSeconds });
  }
  if (error instanceof ApiError && error.status === 429) {
    return error.message || translate("learningAnalysis.rateLimitedError", { seconds: error.retryAfterSeconds ?? 60 });
  }
  return error instanceof Error ? error.message : translate("learningAnalysis.loadReportFailed");
}

/**
 * Thông báo khi báo cáo đang xử lý vừa được cập nhật: dữ liệu lớp đã đổi, hoặc phân tích kết thúc mà chưa có diễn giải.
 * Trả "" khi không cần báo.
 */
export function processingNotice(previous: LearningReport | null | undefined, next: LearningReport): "" | "newData" | "incomplete" {
  if (!previous?.processing || previous === next) return "";
  if (previous.fingerprint !== next.fingerprint) return "newData";
  if (!next.processing && !next.interpretation) return "incomplete";
  return "";
}
