import { Prisma } from '../../../generated/prisma/client.js';
import { ACTIVE } from '../../../common/soft-delete.js';
import {
  buildFinding,
  hasEnoughEvidence,
  isClassWide,
  rankFindings,
  skillScores,
  type Evidence,
  type LearningFinding,
  type Skill,
} from './learning-findings.js';
import {
  activityPhase,
  quizParticipation,
  summarizeScores,
} from './learning-analysis.js';
import {
  compareCohort,
  summarizeMember,
  summarizeRetake,
  type Assessment,
} from './member-analysis.js';

export interface LearningActivity {
  id: string;
  kind: 'lesson' | 'assignment' | 'quiz';
  title: string;
  phase: 'OPEN' | 'CLOSED' | 'OVERDUE' | null;
  participated: number;
  /**
   * Số học viên đủ điều kiện mà chưa nộp, chỉ tính khi bài đã quá hạn hoặc đã đóng (null khi còn mở / học liệu).
   * Đủ điều kiện = vào lớp trước hạn (hoặc trước lúc tính nếu bài đóng sớm) — không lấy sĩ số trừ số đã nộp,
   * để người vào lớp sau hạn không bị tính là thiếu bài.
   */
  missing: number | null;
  late: number;
  inProgress: number;
  awaitingGrade: number;
  scores: ReturnType<typeof summarizeScores>;
  overlap?: ReturnType<typeof compareCohort>;
}

export async function readLearningSnapshot(
  tx: Prisma.TransactionClient,
  courseId: bigint,
  now: Date,
) {
  const enrollments = await tx.enrollment.findMany({
    where: { courseId, status: 'ACTIVE' },
    orderBy: { studentId: 'asc' },
    select: {
      studentId: true,
      joinedAt: true,
      student: { select: { fullName: true } },
    },
  });
  const student = {
    enrollments: { some: { courseId, status: 'ACTIVE' as const } },
  };
  const gradeItem = {
    select: {
      maxScore: true,
      grades: {
        where: { student },
        select: { studentId: true, score: true, gradedAt: true },
      },
    },
  } as const;
  // NC-A5: bài tập / đề trong thùng rác không tính vào thống kê (giống sổ điểm)
  const visible = {
    courseId,
    ...ACTIVE,
    status: { in: ['PUBLISHED', 'CLOSED'] as ('PUBLISHED' | 'CLOSED')[] },
    openAt: { lte: now },
  };
  const activityFields = {
    id: true,
    title: true,
    status: true,
    dueAt: true,
    gradeItem,
  } as const;
  const modules = await tx.module.findMany({
    where: { courseId, ...ACTIVE },
    orderBy: { orderIndex: 'asc' },
    select: {
      id: true,
      title: true,
      lessons: {
        where: { status: 'PUBLISHED', type: { not: 'LABEL' }, ...ACTIVE },
        orderBy: [{ orderIndex: 'asc' }, { id: 'asc' }],
        select: {
          id: true,
          title: true,
          progresses: {
            where: { isCompleted: true, student },
            select: { studentId: true },
          },
        },
      },
      assignments: {
        where: visible,
        orderBy: [{ orderIndex: 'asc' }, { id: 'asc' }],
        select: {
          ...activityFields,
          submissions: {
            where: { student },
            select: { studentId: true, isLate: true },
          },
        },
      },
      quizzes: {
        where: visible,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: {
          ...activityFields,
          scoringEnabled: true,
          attempts: {
            where: { student },
            orderBy: { attemptNumber: 'asc' },
            select: {
              id: true,
              studentId: true,
              status: true,
              attemptNumber: true,
              submittedAt: true,
              totalScore: true,
              attemptQuestions: {
                select: {
                  maxScore: true,
                  questionSnapshot: true,
                  attemptAnswer: { select: { isCorrect: true } },
                },
              },
            },
          },
        },
      },
    },
  } satisfies Prisma.ModuleFindManyArgs);

  const totalStudents = enrollments.length;
  type Attempt = { number: number; at: string; percent: number };
  type ReviewableAttempt = Attempt & { id: string };
  type Retake = { title: string; first: Attempt; latest: Attempt };
  type Missed = { title: string; moduleTitle: string; moduleId: string; dueAt: string };
  type Pending = { title: string; moduleId: string; firstAttempt?: true };
  type Participation = Pending & { kind: 'lesson' | 'assignment' | 'quiz' };
  const members = new Map(
    enrollments.map(({ studentId, joinedAt, student: user }) => [
      studentId,
      {
        id: studentId.toString(),
        name: user.fullName,
        joinedAt,
        assessments: [] as Assessment[],
        retakes: [] as Retake[],
        missed: [] as Missed[],
        pending: [] as Pending[],
        participation: [] as Participation[],
      },
    ]),
  );
  const classParticipants = new Set<bigint>();
  const membersWithAnalysisScores = new Set<string>();
  let hasGrades = false;
  const findings: LearningFinding[] = [];
  /** Số học viên đủ điều kiện chưa nộp một bài đã quá hạn / đã đóng (xem LearningActivity.missing) */
  const missingAfterDeadline = (phase: LearningActivity['phase'], dueAt: Date, submitted: Set<bigint>) => {
    if (phase !== 'OVERDUE' && phase !== 'CLOSED') return null;
    const deadline = dueAt < now ? dueAt : now;
    let count = 0;
    for (const [id, member] of members) if (member.joinedAt <= deadline && !submitted.has(id)) count++;
    return count;
  };
  const sections = modules.map((module) => {
    const moduleId = module.id.toString();
    const scored: Evidence[] = [];
    const missing: Evidence[] = [];
    const eligibleForDeadline = new Set<bigint>();
    const skillEvidence = new Map<string, { skill: Skill; rows: Evidence[] }>();
    const completed = new Set(
      module.lessons.flatMap((lesson) =>
        lesson.progresses.map((row) => row.studentId),
      ),
    );
    const missingAssignments = new Set<bigint>();
    const overdueAssignments = module.assignments.filter(
      (assignment) => assignment.dueAt <= now,
    );
    for (const assignment of overdueAssignments) {
      const submitted = new Set(
        assignment.submissions.map((row) => row.studentId),
      );
      for (const [id, member] of members) {
        if (member.joinedAt <= assignment.dueAt) eligibleForDeadline.add(id);
        if (member.joinedAt <= assignment.dueAt && !submitted.has(id)) {
          missingAssignments.add(id);
          missing.push({
            memberId: member.id,
            activityId: `assignment-${assignment.id}`,
            at: assignment.dueAt.toISOString(),
            value: 0,
            overdueDays: Math.floor(
              (now.getTime() - assignment.dueAt.getTime()) / 86_400_000,
            ),
          });
          member.missed.push({
            moduleId,
            title: assignment.title,
            moduleTitle: module.title,
            dueAt: assignment.dueAt.toISOString(),
          });
        }
      }
    }
    const compareScores = (scores: { studentId: bigint; percent: number }[]) =>
      compareCohort(
        scores,
        module.lessons.length ? completed : null,
        overdueAssignments.length ? missingAssignments : null,
      );
    const recordGrades = (
      title: string,
      item: (typeof module.assignments)[number]['gradeItem'],
      activityId: string,
      review?: {
        quizId: string;
        byStudent: Map<bigint, ReviewableAttempt[]>;
        firstScores: Map<bigint, number | null>;
      },
    ) => {
      if (!item?.maxScore.gt(0) || !item.grades.length) return undefined;
      const scores = item.grades.map((grade) => {
        const percent = grade.score.times(100).div(item.maxScore).toNumber();
        if (!review) {
          scored.push({
            memberId: grade.studentId.toString(),
            activityId,
            at: grade.gradedAt.toISOString(),
            value: percent / 100,
          });
        }
        const attempts = review?.byStudent.get(grade.studentId);
        const firstAttempt = review?.firstScores.get(grade.studentId);
        members.get(grade.studentId)?.assessments.push({
          moduleId,
          moduleTitle: module.title,
          title,
          at: grade.gradedAt.toISOString(),
          percent,
          ...(firstAttempt !== undefined ? { firstAttempt } : {}),
          ...(review && attempts?.length ? {
            quizReview: { quizId: review.quizId, attempts: attempts.map(({ id, number }) => ({ id, number })) },
          } : {}),
        });
        return { studentId: grade.studentId, percent };
      });
      return review ? undefined : compareScores(scores);
    };
    const participants = new Set<bigint>();
    const register = (students: Iterable<bigint>) => {
      for (const id of students) {
        participants.add(id);
        classParticipants.add(id);
      }
    };
    const activities: LearningActivity[] = [];
    for (const lesson of module.lessons) {
      for (const { studentId } of lesson.progresses) {
        members.get(studentId)?.participation.push({ moduleId, title: lesson.title, kind: 'lesson' });
      }
      register(lesson.progresses.map((row) => row.studentId));
      activities.push({
        id: lesson.id.toString(),
        title: lesson.title,
        kind: 'lesson',
        phase: null,
        participated: lesson.progresses.length,
        missing: null,
        late: 0,
        inProgress: 0,
        awaitingGrade: 0,
        scores: null,
      });
    }
    for (const assignment of module.assignments) {
      const grades = assignment.gradeItem?.grades ?? [];
      const graded = new Set(grades.map((row) => row.studentId));
      for (const row of assignment.submissions) {
        members.get(row.studentId)?.participation.push({ moduleId, title: assignment.title, kind: 'assignment' });
        if (!graded.has(row.studentId)) {
          members.get(row.studentId)?.pending.push({ title: assignment.title, moduleId });
        }
      }
      register(assignment.submissions.map((row) => row.studentId));
      activities.push({
        id: assignment.id.toString(),
        title: assignment.title,
        kind: 'assignment',
        phase: activityPhase(assignment.status, assignment.dueAt, now),
        participated: assignment.submissions.length,
        missing: missingAfterDeadline(
          activityPhase(assignment.status, assignment.dueAt, now),
          assignment.dueAt,
          new Set(assignment.submissions.map((row) => row.studentId)),
        ),
        late: assignment.submissions.filter((row) => row.isLate).length,
        inProgress: 0,
        awaitingGrade: assignment.submissions.filter(
          (row) => !graded.has(row.studentId),
        ).length,
        scores: summarizeScores(
          assignment.gradeItem?.maxScore,
          grades.map((row) => row.score),
        ),
        overlap: recordGrades(
          assignment.title,
          assignment.gradeItem,
          `assignment-${assignment.id}`,
        ),
      });
    }
    for (const quiz of module.quizzes) {
      const { submitted, inProgress } = quizParticipation(quiz.attempts);
      register(submitted);
      const item = quiz.scoringEnabled ? quiz.gradeItem : null;
      for (const id of submitted) {
        members.get(id)?.participation.push({ moduleId, title: quiz.title, kind: 'quiz' });
      }
      if (quiz.dueAt <= now) {
        for (const [id, member] of members) {
          if (member.joinedAt <= quiz.dueAt) eligibleForDeadline.add(id);
          if (member.joinedAt <= quiz.dueAt && !submitted.has(id)) {
            missing.push({
              memberId: member.id,
              activityId: `quiz-${quiz.id}`,
              at: quiz.dueAt.toISOString(),
              value: 0,
              overdueDays: Math.floor(
                (now.getTime() - quiz.dueAt.getTime()) / 86_400_000,
              ),
            });
            member.missed.push({
              moduleId,
              title: quiz.title,
              moduleTitle: module.title,
              dueAt: quiz.dueAt.toISOString(),
            });
          }
        }
      }
      const attemptsByStudent = new Map<bigint, ReviewableAttempt[]>();
      const firstSubmitted = new Set<bigint>();
      const firstScores = new Map<bigint, number | null>();
      const quizScores: { studentId: bigint; percent: number }[] = [];
      const activityId = `quiz-${quiz.id}`;
      let awaitingGrade = 0;
      for (const attempt of quiz.attempts) {
        if (!quiz.scoringEnabled || !attempt.submittedAt || attempt.status === 'IN_PROGRESS') continue;
        // The query orders by attemptNumber, so consume the first submission before checking its grade.
        const first = !firstSubmitted.has(attempt.studentId);
        firstSubmitted.add(attempt.studentId);
        if (attempt.status !== 'GRADED' || attempt.totalScore === null) {
          if (first) {
            firstScores.set(attempt.studentId, null);
            awaitingGrade++;
            members.get(attempt.studentId)?.pending.push({ title: quiz.title, moduleId, firstAttempt: true });
          }
          continue;
        }
        const at = attempt.submittedAt.toISOString();
        if (first) {
          for (const score of skillScores(attempt.attemptQuestions)) {
            const group = skillEvidence.get(score.skill.id) ?? {
              skill: score.skill,
              rows: [],
            };
            group.rows.push({
              memberId: attempt.studentId.toString(),
              activityId,
              at,
              value: score.value,
              questions: score.total,
            });
            skillEvidence.set(score.skill.id, group);
          }
        }
        const max = attempt.attemptQuestions.reduce(
          (sum, question) => sum.plus(question.maxScore),
          new Prisma.Decimal(0),
        );
        if (!max.gt(0)) continue;
        const percent = attempt.totalScore.times(100).div(max).toNumber();
        if (first) {
          firstScores.set(attempt.studentId, percent);
          quizScores.push({ studentId: attempt.studentId, percent });
          scored.push({ memberId: attempt.studentId.toString(), activityId, at, value: percent / 100 });
        }
        const history = attemptsByStudent.get(attempt.studentId) ?? [];
        history.push({
          id: attempt.id.toString(),
          number: attempt.attemptNumber,
          at,
          percent,
        });
        attemptsByStudent.set(attempt.studentId, history);
      }
      for (const [id, attempts] of attemptsByStudent) {
        const comparison = summarizeRetake(attempts);
        if (comparison)
          members.get(id)?.retakes.push({ title: quiz.title, ...comparison });
      }
      recordGrades(quiz.title, item, activityId, {
        quizId: quiz.id.toString(),
        byStudent: attemptsByStudent,
        firstScores,
      });
      activities.push({
        id: quiz.id.toString(),
        title: quiz.title,
        kind: 'quiz',
        phase: activityPhase(quiz.status, quiz.dueAt, now),
        participated: submitted.size,
        missing: missingAfterDeadline(activityPhase(quiz.status, quiz.dueAt, now), quiz.dueAt, submitted),
        late: 0,
        inProgress,
        awaitingGrade,
        scores: summarizeScores(
          new Prisma.Decimal(100),
          quizScores.map(({ percent }) => new Prisma.Decimal(percent)),
        ),
        overlap: quizScores.length ? compareScores(quizScores) : undefined,
      });
    }
    hasGrades ||= activities.some((row) => row.scores !== null);
    const scoredMembers = new Set(scored.map((row) => row.memberId));
    for (const id of scoredMembers) membersWithAnalysisScores.add(id);
    findings.push(
      buildFinding(
        `score-${moduleId}`,
        `${module.title} · Kết quả dưới 50%`,
        moduleId,
        { kind: 'score', threshold: 0.5 },
        scored,
        scoredMembers.size,
      ),
      buildFinding(
        `submission-${moduleId}`,
        `${module.title} · Quá hạn chưa nộp`,
        moduleId,
        { kind: 'submission', threshold: 1 },
        missing,
        eligibleForDeadline.size,
      ),
    );
    for (const { skill, rows } of skillEvidence.values()) {
      const sufficient = rows.filter((row) => (row.questions ?? 0) >= 2);
      findings.push(
        buildFinding(
          `skill-${moduleId}-${skill.id}`,
          skill.name,
          moduleId,
          { kind: 'skill', threshold: 2 / 3, skillId: skill.id },
          sufficient.length ? sufficient : rows,
          new Set(
            (sufficient.length ? sufficient : rows).map((row) => row.memberId),
          ).size,
        ),
      );
    }
    return {
      id: module.id.toString(),
      title: module.title,
      participated: participants.size,
      activities,
    };
  });
  const eligibleFindings = findings.filter((finding) => finding.affected > 0 && hasEnoughEvidence(finding, totalStudents));
  const reasons = new Map<string, string[]>();
  for (const finding of eligibleFindings) {
    if (isClassWide(finding)) continue;
    for (const { id } of finding.members) {
      const titles = reasons.get(id) ?? [];
      titles.push(finding.title);
      reasons.set(id, titles);
    }
  }
  const supportCount = [...members.values()].filter(
    (member) => reasons.has(member.id) || member.missed.length > 0,
  ).length;
  const health = supportCount
    ? supportCount * 3 >= totalStudents && eligibleFindings.some(({ repeated }) => repeated > 0)
      ? 'SERIOUS'
      : 'ATTENTION'
    // Không ai cần hỗ trợ riêng nhưng cả lớp cùng hụt một phần → vẫn cần chú ý ở cấp lớp
    : eligibleFindings.some(isClassWide) ? 'ATTENTION'
    : hasGrades ? 'OK' : 'UNKNOWN';
  return {
    totalStudents,
    participated: classParticipants.size,
    hasEvidence: classParticipants.size > 0 || hasGrades,
    modules: sections,
    findings: rankFindings(eligibleFindings).map((finding) => ({ ...finding, classWide: isClassWide(finding) })),
    health,
    // Tín hiệu có thật nhưng chưa đủ căn cứ (ít câu cùng kỹ năng / quá ít học viên có điểm): chỉ hiện ở
    // "Chưa đủ dữ liệu để kết luận", không đưa vào ưu tiên, sức khỏe lớp hay prompt AI
    limitedFindings: findings
      .filter((finding) => finding.affected > 0 && !hasEnoughEvidence(finding, totalStudents))
      .map(({ key, title, evidenceIds }) => ({ key, title, evidenceIds })),
    members: [...members.values()].map((member) => ({
      id: member.id,
      name: member.name,
      hasAnalysisScore: membersWithAnalysisScores.has(member.id),
      retakes: member.retakes,
      pending: member.pending,
      participation: member.participation,
      supportReasons: reasons.get(member.id) ?? [],
      missed: member.missed.sort((a, b) => a.dueAt.localeCompare(b.dueAt)),
      ...summarizeMember(member.assessments),
    })),
  };
}

export type LearningSnapshot = Omit<
  Awaited<ReturnType<typeof readLearningSnapshot>>,
  'members' | 'findings' | 'limitedFindings' | 'health'
>;
