import type { AttemptBlockReason, AttemptGradingMethod, AttemptStatus, AttemptSummaryDto } from "./types/quiz";
import { translate, type TranslationKey } from "./i18n";

function gradingOption(
  value: AttemptGradingMethod,
  labelKey: TranslationKey,
  hintKey: TranslationKey,
): { value: AttemptGradingMethod; label: string; hint: string } {
  return {
    value,
    get label() {
      return translate(labelKey);
    },
    get hint() {
      return translate(hintKey);
    },
  };
}

export const ATTEMPT_GRADING_OPTIONS: { value: AttemptGradingMethod; label: string; hint: string }[] = [
  gradingOption("HIGHEST", "quiz.gradingHighest", "quiz.gradingHighestHint"),
  gradingOption("LATEST", "quiz.gradingLatest", "quiz.gradingLatestHint"),
  gradingOption("AVERAGE", "quiz.gradingAverage", "quiz.gradingAverageHint"),
];

export const ATTEMPT_GRADING_LABEL: Record<AttemptGradingMethod, string> = {
  get HIGHEST() { return translate("quiz.gradingHighest"); },
  get LATEST() { return translate("quiz.gradingLatest"); },
  get AVERAGE() { return translate("quiz.gradingAverage"); },
};

export const ATTEMPT_BLOCK_TEXT: Record<AttemptBlockReason, string> = {
  get DRAFT() { return translate("quiz.block.DRAFT"); },
  get CLOSED() { return translate("quiz.block.CLOSED"); },
  get NOT_OPEN() { return translate("quiz.block.NOT_OPEN"); },
  get PAST_DUE() { return translate("quiz.block.PAST_DUE"); },
  get COURSE_ARCHIVED() { return translate("quiz.block.COURSE_ARCHIVED"); },
  get COURSE_CLOSED() { return translate("quiz.block.COURSE_CLOSED"); },
  get NO_QUESTIONS() { return translate("quiz.block.NO_QUESTIONS"); },
  get NO_ATTEMPTS_LEFT() { return translate("quiz.block.NO_ATTEMPTS_LEFT"); },
};

function statusEntry(
  labelKey: TranslationKey,
  tone: "neutral" | "success" | "warning" | "info",
): { label: string; tone: "neutral" | "success" | "warning" | "info" } {
  return {
    tone,
    get label() {
      return translate(labelKey);
    },
  };
}

export const ATTEMPT_STATUS_LABEL: Record<AttemptStatus, { label: string; tone: "neutral" | "success" | "warning" | "info" }> = {
  IN_PROGRESS: statusEntry("quiz.statusInProgress", "warning"),
  SUBMITTED: statusEntry("quiz.statusSubmitted", "success"),
  GRADED: statusEntry("quiz.statusGraded", "info"),
};

export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatMinutes(minutes?: number | null): string {
  if (!minutes) return translate("common.unlimited");
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (h && m) return translate("quiz.minutesHours", { hours: h, minutes: m });
  if (h) return translate("quiz.hoursOnly", { hours: h });
  return translate("quiz.minutesOnly", { minutes: m });
}

export function attemptDuration(a: Pick<AttemptSummaryDto, "startedAt" | "submittedAt">): string {
  if (!a.startedAt || !a.submittedAt) return "—";
  const ms = new Date(a.submittedAt).getTime() - new Date(a.startedAt).getTime();
  if (ms < 60_000) return translate("quiz.secondsOnly", { seconds: Math.max(1, Math.round(ms / 1000)) });
  return translate("quiz.minutesOnly", { minutes: Math.round(ms / 60_000) });
}

export function scoreToneClass(score?: string | number | null, max?: string | number | null): string {
  const r = scoreRatio(score, max);
  if (r === null) return "text-slate-800";
  if (r >= 0.8) return "text-emerald-700";
  if (r >= 0.5) return "text-amber-700";
  return "text-red-600";
}

export function scoreRatio(score?: string | number | null, max?: string | number | null): number | null {
  if (score === null || score === undefined || score === "") return null;
  const s = Number(score);
  const m = Number(max);
  if (!Number.isFinite(s) || !Number.isFinite(m) || m <= 0) return null;
  return Math.min(1, Math.max(0, s / m));
}
