export type Assessment = {
  moduleId: string;
  moduleTitle: string;
  title: string;
  at: string;
  percent: number;
  firstAttempt?: number | null;
  quizReview?: { quizId: string; attempts: { id: string; number: number }[] };
};

export function averagePercent(rows: Assessment[]) {
  return rows.length
    ? rows.reduce((sum, row) => sum + row.percent, 0) / rows.length
    : null;
}

export function summarizeMember(assessments: Assessment[]) {
  assessments.sort((a, b) => a.at.localeCompare(b.at));
  const modules = new Map<string, Assessment[]>();
  for (const row of assessments) {
    const group = modules.get(row.moduleId) ?? [];
    group.push(row);
    modules.set(row.moduleId, group);
  }
  const weakest =
    [...modules.values()]
      .map((rows) => ({
        title: rows[0].moduleTitle,
        average: averagePercent(rows)!,
        count: rows.length,
      }))
      .sort((a, b) => a.average - b.average)[0] ?? null;
  const recent = assessments.slice(-2);
  return {
    moduleAverages: Object.fromEntries(
      [...modules].map(([id, rows]) => [id, averagePercent(rows)]),
    ),
    average: averagePercent(assessments),
    weakest,
    firstLowAt: assessments.find((row) => row.percent < 50)?.at ?? null,
    change:
      recent.length === 2 && recent[1].at !== recent[0].at
        ? recent[1].percent - recent[0].percent
        : null,
    assessments,
  };
}

export function summarizeRetake<
  T extends { number: number; at: string; percent: number },
>(attempts: T[]) {
  if (attempts.length < 2) return null;
  attempts.sort((a, b) => a.number - b.number);
  return { first: attempts[0], latest: attempts[attempts.length - 1] };
}

export function compareCohort(
  scores: { studentId: bigint; percent: number }[],
  completed: Set<bigint> | null,
  missing: Set<bigint> | null,
) {
  const low = scores.filter((row) => row.percent < 50);
  const other = scores.filter((row) => row.percent >= 50);
  return {
    low: low.length,
    other: other.length,
    lowWithoutCompletion: completed
      ? low.filter((row) => !completed.has(row.studentId)).length
      : null,
    otherWithoutCompletion: completed
      ? other.filter((row) => !completed.has(row.studentId)).length
      : null,
    lowMissingAssignment: missing
      ? low.filter((row) => missing.has(row.studentId)).length
      : null,
    otherMissingAssignment: missing
      ? other.filter((row) => missing.has(row.studentId)).length
      : null,
  };
}
