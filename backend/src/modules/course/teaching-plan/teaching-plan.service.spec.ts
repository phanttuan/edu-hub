import { beforeEach, describe, expect, it, vi } from 'vitest';
import { JwtService } from '@nestjs/jwt';
import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client.js';
import { TeachingPlanService } from './teaching-plan.service.js';
import { teachingPlanOperation } from './teaching-plan.operation.js';
import { validatePlanInput } from './teaching-plan.validation.js';

const input = validatePlanInput({
  subjectName: 'Toán',
  startDate: '2028-02-26',
  weekCount: 1,
  sessionsPerWeek: 2,
});
const weeks = [
  {
    title: 'Đại số',
    isReviewWeek: false,
    items: [
      {
        clientKey: 'lesson-1',
        kind: 'LESSON',
        title: 'Bài học',
        summary: '<script>alert(1)</script>',
        sessionNumber: 1,
      },
    ],
  },
];
const key = '57f39c79-8230-4b62-9f04-e1c737b7ea79';
const payload = () => ({
  input,
  weeks,
  createCalendarEvents: false,
  applyKey: key,
});

describe('TeachingPlanService (isolated mocks, no database)', () => {
  let service: TeachingPlanService;
  let db: any,
    learning: any,
    assignments: any,
    quizzes: any,
    calendar: any,
    notifications: any,
    ai: any;
  beforeEach(() => {
    db = {
      course: {
        findUnique: vi.fn().mockResolvedValue({
          id: 2n,
          ownerId: 1n,
          name: 'Toán',
          status: 'ACTIVE',
          startDate: null,
          endDate: null,
          weekCount: null,
        }),
        update: vi.fn(),
      },
      teachingPlan: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockImplementation(({ data }) => ({
          ...data,
          id: 10n,
          createdAt: new Date('2028-01-01'),
        })),
      },
      module: { update: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      lesson: { findMany: vi.fn().mockResolvedValue([]) },
      assignment: { findMany: vi.fn().mockResolvedValue([]) },
      quiz: { findMany: vi.fn().mockResolvedValue([]) },
      calendarEvent: { findMany: vi.fn().mockResolvedValue([]) },
      aiRequestLog: { findFirst: vi.fn().mockResolvedValue({ id: 5n }) },
      $queryRaw: vi.fn(),
    };
    db.$transaction = vi.fn().mockImplementation((callback) => callback(db));
    learning = {
      createModule: vi.fn().mockResolvedValue({ id: 20n }),
      createLesson: vi.fn().mockResolvedValue({ id: 21n }),
      invalidateCourseCache: vi.fn(),
    };
    assignments = { create: vi.fn().mockResolvedValue({ id: '22' }) };
    quizzes = { create: vi.fn().mockResolvedValue({ id: '23' }) };
    calendar = { createEvent: vi.fn().mockResolvedValue({ id: '24' }) };
    notifications = { notifyCourseStudents: vi.fn() };
    ai = {
      generateStructured: vi
        .fn()
        .mockResolvedValue({ requestId: '5', data: weeks }),
    };
    service = new TeachingPlanService(
      db,
      ai,
      new ConfigService({ JWT_SECRET: 'test-only-secret' }),
      new JwtService(),
      learning,
      assignments,
      quizzes,
      calendar,
      notifications,
    );
  });

  it('creates only drafts using the same transaction, escapes AI text and appends planned modules', async () => {
    const result = await service.apply(1n, 2n, payload());
    expect(result.replayed).toBe(false);
    expect(db.$queryRaw).toHaveBeenCalled();
    expect(learning.createLesson).toHaveBeenCalledWith(
      1n,
      'TEACHER',
      20n,
      expect.objectContaining({
        status: 'DRAFT',
        type: 'PAGE',
        content: '<p>&lt;script&gt;alert(1)&lt;/script&gt;</p>',
      }),
      db,
    );
    expect(db.module.update).toHaveBeenCalledWith({
      where: { id: 20n },
      data: { plannedWeek: 1 },
    });
    expect(db.course.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: {
          startDate: new Date('2028-02-26'),
          endDate: new Date('2028-03-03'),
          weekCount: 1,
        },
      }),
    );
    expect(calendar.createEvent).not.toHaveBeenCalled();
    expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    expect(ai.generateStructured).not.toHaveBeenCalled();
  });

  it('uses the lesson title as draft placeholder when a manual summary is empty', async () => {
    await service.apply(1n, 2n, {
      ...payload(),
      weeks: [{ ...weeks[0], items: [{ ...weeks[0].items[0], summary: '' }] }],
    });
    expect(learning.createLesson).toHaveBeenCalledWith(
      1n,
      'TEACHER',
      20n,
      expect.objectContaining({ content: '<p>Bài học</p>', status: 'DRAFT' }),
      db,
    );
  });

  it('replays an identical request even after archive, rejects changed content/key', async () => {
    await service.apply(1n, 2n, payload());
    const stored = await db.teachingPlan.create.mock.results[0].value;
    db.teachingPlan.findUnique.mockResolvedValue(stored);
    db.course.findUnique.mockResolvedValue({
      id: 2n,
      ownerId: 1n,
      status: 'ARCHIVED',
    });
    expect((await service.apply(1n, 2n, payload())).replayed).toBe(true);
    expect(learning.createModule).toHaveBeenCalledTimes(1);
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        input: { ...input, subjectName: 'Khác' },
      }),
    ).rejects.toThrow(ConflictException);
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        applyKey: '67f39c79-8230-4b62-9f04-e1c737b7ea79',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('checks ownership again after locking and rejects inactive courses before creation', async () => {
    db.course.findUnique
      .mockResolvedValueOnce({ id: 2n, ownerId: 1n })
      .mockResolvedValue({ id: 2n, ownerId: 3n });
    await expect(service.apply(1n, 2n, payload())).rejects.toThrow(
      ForbiddenException,
    );
    db.course.findUnique.mockResolvedValue({
      id: 2n,
      ownerId: 1n,
      status: 'CLOSED',
    });
    await expect(service.apply(1n, 2n, payload())).rejects.toThrow(
      BadRequestException,
    );
    expect(learning.createModule).not.toHaveBeenCalled();
  });

  it('does not save baseline or dispatch when a child fails; post-commit cache failure does not fail apply', async () => {
    learning.createLesson.mockRejectedValueOnce(new Error('insert failed'));
    await expect(service.apply(1n, 2n, payload())).rejects.toThrow(
      'insert failed',
    );
    expect(db.teachingPlan.create).not.toHaveBeenCalled();
    expect(learning.invalidateCourseCache).not.toHaveBeenCalled();
    expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    learning.invalidateCourseCache.mockRejectedValue(
      new Error('cache unavailable'),
    );
    await expect(service.apply(1n, 2n, payload())).resolves.toHaveProperty(
      'replayed',
      false,
    );
  });

  it('creates quiz, assignment and opt-in event with the shared transaction', async () => {
    const dates = {
      openAt: '2028-02-26T00:00:00+07:00',
      dueAt: '2028-03-03T23:59:00+07:00',
    };
    const data = {
      ...payload(),
      createCalendarEvents: true,
      weeks: [
        {
          ...weeks[0],
          items: [
            {
              ...weeks[0].items[0],
              ...dates,
              kind: 'ASSIGNMENT',
              maxScore: 10,
            },
            {
              ...weeks[0].items[0],
              ...dates,
              clientKey: 'quiz-1',
              kind: 'QUIZ',
              scoringEnabled: true,
              milestoneStartAt: '2028-02-28T09:00:00+07:00',
              milestoneEndAt: '2028-02-28T10:00:00+07:00',
            },
          ],
        },
      ],
    };
    await service.apply(1n, 2n, data);
    expect(assignments.create).toHaveBeenCalledWith(
      1n,
      2n,
      expect.objectContaining({ maxScore: 10, moduleId: '20' }),
      db,
    );
    expect(quizzes.create).toHaveBeenCalledWith(
      1n,
      2n,
      expect.objectContaining({ scoringEnabled: true }),
      db,
    );
    expect(calendar.createEvent).toHaveBeenCalledWith(
      { id: 1n, role: 'TEACHER' },
      expect.objectContaining({
        linkedType: 'QUIZ',
        linkedId: '23',
        scope: 'COURSE',
      }),
      db,
    );
    expect(db.teachingPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          createdMappings: expect.arrayContaining([
            expect.objectContaining({ eventId: '24' }),
          ]),
        }),
      }),
    );
  });

  it('signs provenance without saving content; prevents forged/tampered/cross-course tokens', async () => {
    const provenance = await service.suggest(1n, 2n, input);
    expect(learning.createModule).not.toHaveBeenCalled();
    expect(db.teachingPlan.create).not.toHaveBeenCalled();
    await expect(
      new JwtService().verifyAsync(provenance.proposalToken, {
        secret: 'test-only-secret',
      }),
    ).rejects.toThrow();
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        provenance: {
          ...provenance,
          input: { ...input, subjectName: 'Forged' },
        },
      }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.apply(1n, 3n, { ...payload(), provenance }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.apply(1n, 2n, { ...payload(), provenance }),
    ).resolves.toHaveProperty('plan.origin', 'AI');
  });

  it('rejects expired provenance for a new apply but replays a saved baseline after expiry', async () => {
    const provenance = await service.suggest(1n, 2n, input);
    const jwt = new JwtService();
    const claims = jwt.decode(provenance.proposalToken);
    const expired = {
      ...provenance,
      proposalToken: await jwt.signAsync(
        { ...claims, exp: 1 },
        {
          secret: createHmac('sha256', 'test-only-secret')
            .update('teaching-plan-proposal:v1')
            .digest('hex'),
          algorithm: 'HS256',
        },
      ),
    };
    await expect(
      service.apply(1n, 2n, { ...payload(), provenance: expired }),
    ).rejects.toThrow(BadRequestException);
    await service.apply(1n, 2n, { ...payload(), provenance });
    db.teachingPlan.findUnique.mockResolvedValue(
      await db.teachingPlan.create.mock.results[0].value,
    );
    await expect(
      service.apply(1n, 2n, { ...payload(), provenance: expired }),
    ).resolves.toHaveProperty('replayed', true);
  });

  it('requires successful AI log and allows edited preview with intact provenance', async () => {
    const provenance = await service.suggest(1n, 2n, input);
    db.aiRequestLog.findFirst.mockResolvedValueOnce(null);
    await expect(
      service.apply(1n, 2n, { ...payload(), provenance }),
    ).rejects.toThrow(BadRequestException);
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        provenance,
        weeks: [{ ...weeks[0], title: 'Giáo viên sửa' }],
      }),
    ).resolves.toHaveProperty('plan.origin', 'AI');
  });

  it('retries a transaction conflict twice at most', async () => {
    const conflict = new Prisma.PrismaClientKnownRequestError('conflict', {
      code: 'P2034',
      clientVersion: 'test',
    });
    db.$transaction.mockRejectedValue(conflict);
    await expect(service.apply(1n, 2n, payload())).rejects.toThrow(
      ConflictException,
    );
    expect(db.$transaction).toHaveBeenCalledTimes(3);
  });

  it('returns immutable snapshot with missing-content markers, never reconstructs it from current content', async () => {
    await service.apply(1n, 2n, payload());
    db.teachingPlan.findUnique.mockResolvedValue(
      await db.teachingPlan.create.mock.results[0].value,
    );
    const result = await service.get(1n, 2n);
    expect(result.plan?.mappings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ clientKey: 'lesson-1', exists: false }),
      ]),
    );
    expect(result.plan?.snapshot).toEqual({
      version: 1,
      weeks,
      createCalendarEvents: false,
    });
    expect(result.plan).not.toHaveProperty('proposedSnapshot');
  });
});

describe('teachingPlanOperation', () => {
  const response = {
    weeks: [
      {
        title: 'Tuần 1',
        isReviewWeek: false,
        items: [
          {
            kind: 'QUIZ',
            title: 'Kiểm tra',
            summary: 'Nội dung',
            sessionNumber: 1,
          },
        ],
      },
    ],
  };
  it('normalizes AI output with server-generated keys, dates and scoring defaults', () => {
    const result = teachingPlanOperation(input).validateOutput(response);
    expect(result[0].items[0]).toMatchObject({
      kind: 'QUIZ',
      scoringEnabled: true,
      openAt: '2028-02-25T17:00:00.000Z',
    });
    expect(result[0].items[0].clientKey).toMatch(/^[a-f0-9-]{36}$/);
  });
  it('rejects wrong counts and hidden publication fields', () => {
    expect(() =>
      teachingPlanOperation(input).validateOutput({ weeks: [] }),
    ).toThrow();
    expect(() =>
      teachingPlanOperation(input).validateOutput({
        weeks: [{ ...response.weeks[0], status: 'PUBLISHED' }],
      }),
    ).toThrow();
  });
});
