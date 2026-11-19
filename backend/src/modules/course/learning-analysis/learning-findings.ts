import { createHash } from 'node:crypto';

export type Criterion = {
  kind: 'score' | 'skill' | 'submission';
  threshold: number;
  skillId?: string;
};
export type Evidence = {
  memberId: string;
  activityId: string;
  at: string;
  value: number;
  questions?: number;
  overdueDays?: number;
};
export type FindingMember = { id: string; value: number };
export type Skill = { id: string; name: string };

export function readSkill(snapshot: unknown): Skill | undefined {
  if (!snapshot || typeof snapshot !== 'object' || !('skill' in snapshot))
    return;
  const skill = snapshot.skill as Partial<Skill> | undefined;
  if (typeof skill?.id === 'string' && typeof skill.name === 'string')
    return { id: skill.id, name: skill.name };
}

export function skillScores(
  questions: {
    questionSnapshot: unknown;
    attemptAnswer: { isCorrect: boolean | null } | null;
  }[],
) {
  const scores = new Map<
    string,
    { skill: Skill; correct: number; total: number }
  >();
  for (const question of questions) {
    const skill = readSkill(question.questionSnapshot);
    if (!skill) continue;
    const score = scores.get(skill.id) ?? { skill, correct: 0, total: 0 };
    score.total++;
    if (question.attemptAnswer?.isCorrect === true) score.correct++;
    scores.set(skill.id, score);
  }
  return [...scores.values()].map((score) => ({
    ...score,
    value: score.correct / score.total,
  }));
}

export function buildFinding(
  key: string,
  title: string,
  moduleId: string,
  criterion: Criterion,
  observations: Evidence[],
  eligible: number,
) {
  const ordered = observations
    .slice()
    .sort(
      (a, b) =>
        b.at.localeCompare(a.at) || a.activityId.localeCompare(b.activityId),
    );
  const latest = new Map<string, Evidence>();
  for (const row of ordered)
    if (!latest.has(row.memberId)) latest.set(row.memberId, row);
  const members = [...latest.values()]
    .filter((row) => row.value < criterion.threshold)
    .map((row) => ({ id: row.memberId, value: row.value }))
    .sort((a, b) => a.id.localeCompare(b.id));
  const ids = new Set(members.map((member) => member.id));
  const evidence = ordered.filter(
    (row) => ids.has(row.memberId) && row.value < criterion.threshold,
  );
  const evidenceIds = [...new Set(evidence.map((row) => row.activityId))];
  const byMember = new Map<string, Evidence[]>();
  for (const row of evidence) {
    const rows = byMember.get(row.memberId) ?? [];
    rows.push(row);
    byMember.set(row.memberId, rows);
  }
  const repeated = [...byMember.values()].filter(
    (rows) =>
      new Set(rows.map((row) => row.activityId)).size > 1 &&
      new Set(rows.map((row) => row.at.slice(0, 10))).size > 1,
  ).length;
  const finding = {
    key,
    title,
    moduleId,
    criterion,
    eligible,
    members,
    evidenceIds,
    affected: members.length,
    assessments: evidenceIds.length,
    repeated,
    questions: evidence.length
      ? evidence.reduce(
          (min, row) => Math.min(min, row.questions ?? 0),
          Infinity,
        )
      : 0,
    severity: members.length
      ? members.reduce(
          (total, member) =>
            total +
            (criterion.kind === 'submission'
              ? (latest.get(member.id)?.overdueDays ?? 0)
              : criterion.threshold - member.value),
          0,
        ) / members.length
      : 0,
    updatedAt: evidence[0]?.at ?? '',
  };
  return {
    ...finding,
    revision: createHash('sha256')
      .update(JSON.stringify(finding))
      .digest('hex'),
  };
}

export type LearningFinding = ReturnType<typeof buildFinding>;

export function rankFindings(findings: LearningFinding[]) {
  const candidates = findings.filter((finding) => finding.affected > 0);
  const ranked = candidates.filter(
    (finding) =>
      finding.criterion.kind !== 'score' ||
      !candidates.some(
        (specific) =>
          specific.criterion.kind === 'skill' &&
          specific.moduleId === finding.moduleId &&
          specific.members.map(({ id }) => id).join(',') ===
            finding.members.map(({ id }) => id).join(',') &&
          specific.evidenceIds.some((id) => finding.evidenceIds.includes(id)),
      ),
  );
  const primary = (a: LearningFinding, b: LearningFinding) =>
    b.affected - a.affected || b.repeated - a.repeated;
  const newest = (a: LearningFinding, b: LearningFinding) =>
    b.updatedAt.localeCompare(a.updatedAt) || a.key.localeCompare(b.key);
  const byKind = (['score', 'skill', 'submission'] as const).map((kind) =>
    ranked
      .filter((item) => item.criterion.kind === kind)
      .sort((a, b) => primary(a, b) || b.severity - a.severity || newest(a, b)),
  );
  const top: LearningFinding[] = [];
  while (top.length < 3) {
    const queue = byKind
      .filter((items) => items.length)
      .sort((a, b) => primary(a[0], b[0]) || newest(a[0], b[0]))[0];
    if (!queue) break;
    top.push(queue.shift()!);
  }
  return top;
}
