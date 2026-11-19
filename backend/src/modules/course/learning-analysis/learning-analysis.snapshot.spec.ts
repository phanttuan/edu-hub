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
});
