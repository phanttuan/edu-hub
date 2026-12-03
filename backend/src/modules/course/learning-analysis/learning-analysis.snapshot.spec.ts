import { describe, expect, it } from 'vitest';
import { Prisma } from '../../../generated/prisma/client.js';
import { readLearningSnapshot } from './learning-analysis.snapshot.js';

describe('readLearningSnapshot', () => {
  const now = new Date('2026-11-20');
  const joinedAt = new Date('2026-11-01');
  const dueAt = new Date('2026-11-18');
  const enrollments = [1n, 2n, 3n].map((studentId) => ({
    studentId,
    joinedAt,
    student: { fullName: `Học viên ${studentId}` },
  }));
  const module = {
    id: 8n,
    title: 'Module A',
    lessons: [{ id: 1n, title: 'Học liệu', progresses: [{ studentId: 2n }] }],
    quizzes: [],
    assignments: [],
  };
  const assignment = (id: bigint, gradedAt: Date, submitted: bigint[]) => ({
    id,
    title: `Bài tập ${id}`,
    status: 'PUBLISHED',
    dueAt,
    gradeItem: {
      maxScore: new Prisma.Decimal(10),
      grades: [
        { studentId: 1n, score: new Prisma.Decimal(0), gradedAt },
        { studentId: 2n, score: new Prisma.Decimal(8), gradedAt },
      ],
    },
    submissions: submitted.map((studentId) => ({ studentId, isLate: false })),
  });
  const first = assignment(1n, new Date('2026-11-17'), [1n, 2n]);
  const second = assignment(2n, dueAt, [1n, 2n]);
  const read = (assignments: ReturnType<typeof assignment>[], roster = enrollments, quizzes: unknown[] = []) => {
    const tx = {
      enrollment: { findMany: async () => roster },
      module: { findMany: async () => [{ ...module, assignments, quizzes }] },
    } as unknown as Prisma.TransactionClient;
    return readLearningSnapshot(tx, 42n, now);
  };

  it('leaves trashed modules, lessons, assignments and quizzes out of the statistics (NC-A5)', async () => {
    let args: { where: unknown; select: Record<string, { where: unknown }> } | undefined;
    const tx = {
      enrollment: { findMany: async () => enrollments },
      module: { findMany: async (query: typeof args) => { args = query; return []; } },
    } as unknown as Prisma.TransactionClient;
    await readLearningSnapshot(tx, 42n, now);
    expect(args!.where).toEqual({ courseId: 42n, deletedAt: null });
    for (const relation of ['lessons', 'assignments', 'quizzes']) {
      expect(args!.select[relation].where).toMatchObject({ deletedAt: null });
    }
  });

  it('distinguishes a zero from missing scores and keeps pending submissions separate', async () => {
    const report = await read([first, second]);
    expect(report.health).toBe('SERIOUS');
    expect(report.members[0]).toMatchObject({ moduleAverages: { '8': 0 }, missed: [] });
    expect(report.members[2]).toMatchObject({ moduleAverages: {}, pending: [] });
    expect(report.members[2].missed).toHaveLength(2);
    const submitted = { ...first, submissions: [...first.submissions, { studentId: 3n, isLate: true }] };
    const updated = await read([submitted, second]);
    expect(updated.members[2].pending).toEqual([{ title: first.title, moduleId: '8' }]);
    expect(updated.members[2].missed).toHaveLength(1);
  });

  it('counts missing work only among learners who joined before the deadline', async () => {
    const late = { studentId: 4n, joinedAt: new Date('2026-11-19'), student: { fullName: 'Học viên vào sau hạn' } };
    const report = await read([first], [...enrollments, late]);
    const activity = report.modules[0].activities.find(({ kind }) => kind === 'assignment');
    // 4 học viên, 2 đã nộp, 1 vào lớp sau hạn → chỉ 1 người thật sự thiếu bài (không phải 4 − 2 = 2)
    expect(activity).toMatchObject({ participated: 2, missing: 1 });
    expect(report.modules[0].activities.find(({ kind }) => kind === 'lesson')?.missing).toBeNull();
  });

  it('keeps a result finding based on a single learner out of the priorities', async () => {
    const one = { ...first, gradeItem: { ...first.gradeItem, grades: [first.gradeItem.grades[0]] }, submissions: [{ studentId: 1n, isLate: false }, { studentId: 2n, isLate: false }, { studentId: 3n, isLate: false }] };
    const report = await read([one]);
    expect(report.findings.some(({ criterion }) => criterion.kind === 'score')).toBe(false);
    expect(report.limitedFindings.some(({ key }) => key === 'score-8')).toBe(true);
  });

  it('keeps empty and lesson-only classes in the insufficient-evidence state', async () => {
    expect((await read([], [])).health).toBe('UNKNOWN');
    const report = await read([]);
    expect(report.health).toBe('UNKNOWN');
    expect(report.members[1].participation).toEqual([{ title: 'Học liệu', moduleId: '8', kind: 'lesson' }]);
  });

  it('attaches only the graded attempts of each learner to their quiz grade', async () => {
    const attempt = {
      id: 17n,
      studentId: 1n,
      status: 'GRADED',
      attemptNumber: 1,
      submittedAt: dueAt,
      totalScore: new Prisma.Decimal(0),
      attemptQuestions: [{ maxScore: new Prisma.Decimal(10), questionSnapshot: {}, attemptAnswer: null }],
    };
    const quiz = {
      id: 4n,
      title: 'Kiểm tra',
      status: 'PUBLISHED',
      dueAt,
      scoringEnabled: true,
      gradeItem: first.gradeItem,
      attempts: [
        attempt,
        { ...attempt, id: 18n, studentId: 2n },
        { ...attempt, id: 19n, status: 'IN_PROGRESS', attemptNumber: 2, submittedAt: null, totalScore: null },
      ],
    };

    const report = await read([first], enrollments, [quiz]);
    expect(report.members[0].assessments.find(({ title }) => title === quiz.title)?.quizReview).toEqual({
      quizId: '4',
      attempts: [{ id: '17', number: 1 }],
    });
    expect(report.members[1].assessments.find(({ title }) => title === quiz.title)?.quizReview?.attempts).toEqual([
      { id: '18', number: 1 },
    ]);
    expect(report.members[0].assessments.find(({ title }) => title === first.title)?.quizReview).toBeUndefined();
    expect(JSON.stringify(report.modules)).not.toContain('quizReview');
  });

  it('uses the first submitted attempt for scores, skills and waiting status independently from the gradebook', async () => {
    const skill = { id: '9', name: 'Broadcast' };
    const gradedAttempt = (studentId: bigint, attemptNumber: number, score: number) => ({
      id: studentId * 10n + BigInt(attemptNumber),
      studentId,
      attemptNumber,
      status: 'GRADED',
      submittedAt: dueAt,
      totalScore: new Prisma.Decimal(score),
      attemptQuestions: [5, 5].map((maxScore) => ({
        maxScore: new Prisma.Decimal(maxScore),
        questionSnapshot: { skill },
        attemptAnswer: { isCorrect: score >= 5 },
      })),
    });
    const quiz = {
      id: 4n,
      title: 'Kiểm tra',
      status: 'PUBLISHED',
      dueAt,
      scoringEnabled: true,
      gradeItem: {
        maxScore: new Prisma.Decimal(10),
        grades: enrollments.map(({ studentId }) => ({ studentId, score: new Prisma.Decimal(9), gradedAt: dueAt })),
      },
      attempts: [
        gradedAttempt(1n, 1, 3.5),
        { ...gradedAttempt(2n, 1, 0), status: 'SUBMITTED', totalScore: null },
        { ...gradedAttempt(3n, 1, 0), status: 'IN_PROGRESS', submittedAt: null, totalScore: null },
        gradedAttempt(1n, 2, 9),
        gradedAttempt(2n, 2, 9),
        gradedAttempt(3n, 2, 8),
      ],
    };

    const report = await read([], enrollments, [quiz]);
    expect(report.modules[0].activities.find(({ kind }) => kind === 'quiz')).toMatchObject({
      participated: 3,
      awaitingGrade: 1,
      scores: { count: 2, averagePercent: 57.5, belowHalf: 1 },
      overlap: { low: 1, other: 1 },
    });
    expect(report.findings.find(({ criterion }) => criterion.kind === 'skill')).toMatchObject({
      eligible: 2,
      members: [{ id: '1', value: 0 }],
    });
    expect(report.members.map(({ assessments, hasAnalysisScore }) => [assessments[0].firstAttempt, assessments[0].percent, hasAnalysisScore])).toEqual([
      [35, 90, true],
      [null, 90, false],
      [80, 90, true],
    ]);
    expect(report.members[1].pending).toEqual([{ title: quiz.title, moduleId: '8', firstAttempt: true }]);
  });
});
