import { randomUUID } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readAiConfig } from '../../../config/ai.config.js';
import { PrismaService } from '../../../database/prisma.service.js';
import type { AiService } from '../../ai/ai.service.js';
import { LearningAnalysisService } from './learning-analysis.service.js';
import { LearningFollowUpService } from './learning-follow-up.service.js';

// Vitest sets this URL after validating the dedicated test database name.
const isolatedUrl = process.env.LEARNING_ANALYSIS_TEST_DATABASE_URL || process.env.DATABASE_URL;

describe.skipIf(!isolatedUrl)('learning analysis PostgreSQL', () => {
  let db: PrismaService;
  let courseId: bigint | undefined;
  let teacherId: bigint | undefined;
  let studentId: bigint | undefined;
  let lessonId: bigint;
  const config = readAiConfig({ AI_PROVIDER: 'mock' });
  const service = () =>
    new LearningAnalysisService(
      db,
      { generateStructured: generate } as unknown as AiService,
      config,
    );
  const output = {
    data: { summary: 'Lớp đã học.', priorities: [] },
    requestId: 'mock',
  };
  const generate = vi.fn<() => Promise<typeof output>>();

  beforeAll(async () => {
    const target = new URL(isolatedUrl!);
    if (
      !['localhost', '127.0.0.1', '[::1]'].includes(target.hostname) ||
      !decodeURIComponent(target.pathname).endsWith('_test')
    ) {
      throw new Error('Use a dedicated localhost database ending in _test');
    }
    db = new PrismaService(new ConfigService({ DATABASE_URL: isolatedUrl }));
    await db.$connect();
    const user = (role: 'TEACHER' | 'STUDENT') =>
      db.user.create({
        data: {
          email: `${randomUUID()}@example.test`,
          fullName: role,
          passwordHash: 'test-only',
          role,
          status: 'ACTIVE',
        },
      });
    teacherId = (await user('TEACHER')).id;
    studentId = (await user('STUDENT')).id;
    const course = await db.course.create({
      data: {
        ownerId: teacherId,
        courseCode: randomUUID(),
        name: 'Learning analysis test',
        enrollments: { create: { studentId } },
        modules: {
          create: {
            title: 'Module',
            orderIndex: 0,
            lessons: {
              create: { title: 'Học liệu', orderIndex: 0, status: 'PUBLISHED' },
            },
          },
        },
      },
      include: { modules: { include: { lessons: true } } },
    });
    courseId = course.id;
    lessonId = course.modules[0].lessons[0].id;
  });

  afterAll(async () => {
    if (!db) return;
    try {
      if (courseId !== undefined) {
        await db.quizAttempt.deleteMany({ where: { quiz: { courseId }, studentId } });
        await db.course.deleteMany({
          where: { id: courseId, ownerId: teacherId },
        });
      }
      const ids = [teacherId, studentId].filter((id) => id !== undefined);
      await db.user.deleteMany({ where: { id: { in: ids } } });
    } finally {
      await db.$disconnect();
    }
  });

  it('claims once across service instances and reuses the saved result until data changes', async () => {
    const analysis = service();
    expect(
      (await analysis.interpret(courseId!, teacherId!)).snapshot.hasEvidence,
    ).toBe(false);
    expect(generate).not.toHaveBeenCalled();
    await db.lessonProgress.create({
      data: { lessonId, studentId: studentId!, isCompleted: true },
    });
    const firstSnapshot = await analysis.get(courseId!);
    expect(firstSnapshot.snapshot.participated).toBe(1);
    expect(firstSnapshot.members).toMatchObject([
      { id: studentId!.toString(), name: 'STUDENT', average: null },
    ]);
    let entered!: () => void;
    const providerEntered = new Promise<void>((resolve) => {
      entered = resolve;
    });
    let finish!: () => void;
    const wait = new Promise<void>((resolve) => {
      finish = resolve;
    });
    generate.mockImplementationOnce(async () => {
      entered();
      await wait;
      return output;
    });
    const first = analysis.interpret(courseId!, teacherId!);
    try {
      await Promise.race([providerEntered, first]);
      expect(
        (await service().interpret(courseId!, teacherId!)).processing,
      ).toBe(true);
    } finally {
      finish();
      await first;
    }
    expect(
      (await service().interpret(courseId!, teacherId!)).interpretation,
    ).toEqual(output.data);
    expect(generate).toHaveBeenCalledTimes(1);
    await db.user.update({
      where: { id: studentId },
      data: { fullName: 'Tên đã đổi' },
    });
    const renamed = await analysis.interpret(courseId!, teacherId!);
    expect(renamed.members[0].name).toBe('Tên đã đổi');
    expect(renamed.fingerprint).toBe(firstSnapshot.fingerprint);
    expect(generate).toHaveBeenCalledTimes(1);

    await db.lesson.update({
      where: { id: lessonId },
      data: { title: 'Học liệu cập nhật' },
    });
    const updated = await analysis.get(courseId!);
    expect(updated.fingerprint).not.toBe(firstSnapshot.fingerprint);
    expect(updated.interpretation).toBeNull();
    generate.mockResolvedValueOnce(output);
    expect(
      (await analysis.interpret(courseId!, teacherId!)).interpretation,
    ).toEqual(output.data);
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('saves a module group, measures a later submission and keeps the original membership', async () => {
    const lesson = await db.lesson.findUniqueOrThrow({
      where: { id: lessonId },
      select: { moduleId: true },
    });
    const course = courseId!;
    await db.enrollment.updateMany({
      where: { courseId: course, studentId },
      data: { joinedAt: new Date('2025-01-01') },
    });
    await db.assignment.create({
      data: {
        courseId: course,
        moduleId: lesson.moduleId,
        createdBy: teacherId!,
        title: 'Bài quá hạn',
        status: 'PUBLISHED',
        maxScore: 10,
        openAt: new Date('2025-01-02'),
        dueAt: new Date('2025-01-03'),
      },
    });
    const initial = await service().get(course);
    const finding = initial.findings.find(
      (item) => item.criterion.kind === 'submission',
    )!;
    expect(finding.members).toEqual([{ id: studentId!.toString(), value: 0 }]);
    const followUps = new LearningFollowUpService(db, {} as AiService);
    await expect(
      followUps.create(course, {
        key: finding.key,
        revision: 'stale',
        action: 'Nhắc nộp',
      }),
    ).rejects.toThrow();
    const group = await followUps.create(course, {
      key: finding.key,
      revision: finding.revision,
      action: 'Nhắc nộp',
    });
    const createdAt = (
      await db.learningFollowUp.findUniqueOrThrow({ where: { id: group.id } })
    ).createdAt;
    const openAt = new Date(createdAt.getTime() + 1000);
    const quiz = await db.quiz.create({
      data: {
        courseId: course,
        moduleId: lesson.moduleId,
        createdBy: teacherId!,
        title: 'Bài đo lại',
        status: 'PUBLISHED',
        openAt,
        dueAt: new Date(openAt.getTime() + 60000),
      },
    });
    await followUps.link(course, group.id, quiz.id.toString());
    expect((await followUps.list(course)).groups[0].members[0].status).toBe(
      'MISSING',
    );
    await db.quizAttempt.create({
      data: {
        quizId: quiz.id,
        studentId: studentId!,
        status: 'SUBMITTED',
        submittedAt: openAt,
      },
    });
    await db.enrollment.updateMany({
      where: { courseId: course, studentId },
      data: { status: 'REMOVED' },
    });
    expect((await followUps.list(course)).groups[0].members).toMatchObject([
      { id: studentId!.toString(), value: 0, status: 'MET' },
    ]);
  });
});
