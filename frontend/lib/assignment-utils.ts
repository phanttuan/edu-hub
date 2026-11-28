import type { AssignmentDto } from "./types/assignment";
import type { SubmissionBlockReason, SubmissionDto, SubmissionWindowDto } from "./types/submission";
import { getIntlLocale, translate } from "./i18n";

const pad = (n: number) => String(n).padStart(2, "0");

export function formatDateTime(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function formatDateTimeLong(iso?: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const weekday = d.toLocaleDateString(getIntlLocale(), { weekday: "long" });
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)}, ${formatDateTime(iso)}`;
}

export function formatDuration(ms: number): string {
  const abs = Math.abs(ms);
  const minutes = Math.floor(abs / 60_000);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days >= 1) {
    return hours % 24
      ? translate("assignment.durationDaysHours", { days, hours: hours % 24 })
      : translate("assignment.durationDays", { days });
  }
  if (hours >= 1) {
    return minutes % 60
      ? translate("assignment.durationHoursMinutes", { hours, minutes: minutes % 60 })
      : translate("assignment.durationHours", { hours });
  }
  return translate("assignment.durationMinutes", { minutes: Math.max(1, minutes) });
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

export function formatScore(score?: string | number | null): string {
  if (score === null || score === undefined || score === "") return "—";
  const n = Number(score);
  return Number.isFinite(n) ? String(Number(n.toFixed(2))) : String(score);
}
