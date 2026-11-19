import { createHash } from 'node:crypto';
import type { Prisma } from '../../../generated/prisma/client.js';

const SCORE_THRESHOLD = 50;
export const ANALYSIS_PROMPT_VERSION = 'course-learning-analysis.v7';

export function summarizeScores(
  maxScore: Prisma.Decimal | undefined,
  scores: Prisma.Decimal[],
) {
  if (!maxScore?.gt(0) || scores.length === 0) return null;
  const total = scores.reduce((sum, score) => sum.plus(score));
  return {
    count: scores.length,
    averagePercent: total
      .times(100)
      .div(maxScore)
      .div(scores.length)
      .toNumber(),
    belowHalf: scores.filter((score) =>
      score.times(100).lt(maxScore.times(SCORE_THRESHOLD)),
    ).length,
  };
}

export function quizParticipation(
  attempts: { studentId: bigint; status: string }[],
) {
  const submitted = new Set<bigint>();
  const started = new Set<bigint>();
  for (const attempt of attempts) {
    if (attempt.status !== 'IN_PROGRESS') submitted.add(attempt.studentId);
    else started.add(attempt.studentId);
  }
  return {
    submitted,
    inProgress: [...started].filter((id) => !submitted.has(id)).length,
  };
}

export function fingerprintReport(
  report: unknown,
  provider: string,
  model: string,
) {
  return createHash('sha256')
    .update(
      JSON.stringify([1, ANALYSIS_PROMPT_VERSION, provider, model, report]),
    )
    .digest('hex');
}

export function activityPhase(status: string, dueAt: Date, now: Date) {
  if (dueAt <= now) return 'OVERDUE' as const;
  return status === 'CLOSED' ? ('CLOSED' as const) : ('OPEN' as const);
}
