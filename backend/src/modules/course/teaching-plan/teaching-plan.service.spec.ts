import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RedisLockService } from '../../../common/redis/redis-lock.service.js';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { createHmac } from 'node:crypto';
import { Prisma } from '../../../generated/prisma/client.js';
import { TeachingPlanService } from './teaching-plan.service.js';
import { teachingPlanOperation } from './teaching-plan.operation.js';
import { validatePlanInput } from './teaching-plan.validation.js';
import { CacheService } from '../../../common/redis/cache.service.js';
import { AiException } from '../../ai/ai.errors.js';
import { readAiConfig, type AiConfig } from '../../../config/ai.config.js';
import { AiJobRunner } from '../../ai/ai-job.helper.js';
import { FakeJobQueue } from '../../ai/testing/fake-job-queue.js';
const input = validatePlanInput({
  subjectName: 'Math',
  learningObjectives:
    'Solve algebra problems and explain geometric relationships.',
  mainTopics: 'Algebra\nGeometry\nPractice and assessment',
  syllabus:
    'Course outline covering algebra, geometry, practice exercises and final assessment.',
  moduleCount: 1,
});
const lesson = {
  clientKey: 'lesson',
  kind: 'LESSON',
  title: 'Lesson',
  summary: 'Outline',
  lessonType: 'PAGE',
  content: '<p>Content</p>',
  status: 'DRAFT',
};
const modules = [{ title: 'Module', items: [lesson] }];
const key = '57f39c79-8230-4b62-9f04-e1c737b7ea79';
const payload = () => ({ input, modules, applyKey: key });
/** Tệp multer giả — prepareLessonFiles đã được mock */
const multerFile = {} as Express.Multer.File;
describe('TeachingPlanService module plans (no DB/network)', () => {
  let cache: CacheService, aiConfig: AiConfig;
  let service: TeachingPlanService,
    db: any,
    learning: any,
    assignments: any,
    quizzes: any,
    uploads: any,
    cloud: any,
    ai: any,
    notifications: any;
  beforeEach(() => {
    const findMany = () => vi.fn().mockResolvedValue([]);
    db = {
      course: {
        findUnique: vi.fn().mockResolvedValue({
          id: 2n,
          ownerId: 1n,
          name: 'Math',
          status: 'ACTIVE',
          startDate: new Date('2028-01-01'),
          endDate: null,
          weekCount: 8,
        }),
        update: vi.fn(),
      },
      teachingPlan: {
        findUnique: vi.fn().mockResolvedValue(null),
        create: vi.fn(({ data }) => ({
          ...data,
          id: 10n,
          createdAt: new Date(),
        })),
      },
      module: { findMany: findMany() },
      lesson: {
        findMany: findMany(),
        update: vi.fn(),
        findFirst: vi.fn().mockResolvedValue({
          id: 21n,
          type: 'PAGE',
          title: 'Lesson',
          status: 'PUBLISHED',
          module: { title: 'Module' },
        }),
      },
      assignment: {
        findMany: findMany(),
        findFirst: vi.fn().mockResolvedValue({
          id: 22n,
          title: 'Assignment',
          status: 'PUBLISHED',
          openAt: new Date('2028-01-01'),
          dueAt: new Date('2028-02-01'),
        }),
      },
      quiz: { findMany: findMany() },
      aiRequestLog: { findFirst: vi.fn().mockResolvedValue({ id: 5n }) },
      resource: { create: vi.fn(({ data }) => ({ ...data, id: 51n })) },
      teachingPlanFile: {
        create: vi.fn(({ data }) => ({ ...data, id: 50n })),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        findFirst: vi.fn().mockResolvedValue({
          id: 50n,
          storageKey: 'private-key',
          fileName: 'file.pdf',
          fileSizeBytes: 10n,
          mimeType: 'application/pdf',
        }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      $queryRaw: vi.fn(),
    };
    db.$transaction = vi.fn((fn) => fn(db));
    learning = {
      createModule: vi.fn().mockResolvedValue({ id: 20n }),
      createLesson: vi.fn().mockResolvedValue({ id: 21n }),
      invalidateCourseCache: vi.fn(),
    };
    assignments = {
      create: vi.fn().mockResolvedValue({ id: '22' }),
      publish: vi.fn(),
    };
    quizzes = { create: vi.fn().mockResolvedValue({ id: '23' }) };
    uploads = {
      prepareLessonFiles: vi.fn().mockResolvedValue([
        {
          storageKey: 'private-key',
          fileName: 'file.pdf',
          size: 10,
          mimeType: 'application/pdf',
        },
      ]),
    };
    cloud = { destroyMany: vi.fn(), destroy: vi.fn() };
    ai = {
      generateStructured: vi
        .fn()
        .mockResolvedValue({ requestId: '5', data: modules }),
    };
    notifications = { notifyCourseStudents: vi.fn() };
    cache = new CacheService();
    aiConfig = readAiConfig({ AI_PROVIDER: 'mock' });
    service = new TeachingPlanService(
      db,
      ai,
      new ConfigService({ JWT_SECRET: 'test-only' }),
      new JwtService(),
      learning,
      assignments,
      quizzes,
      uploads,
      cloud,
      notifications,
      cache,
      aiConfig,
      new RedisLockService(),
    );
  });
  it('validates, checks AI availability and queues the suggestion; identical requests share one job (NC-D1)', async () => {
    const queue = new FakeJobQueue();
    ai.preflight = vi.fn().mockResolvedValue(undefined);
    const queued = new TeachingPlanService(
      db, ai, new ConfigService({ JWT_SECRET: 'test-only' }), new JwtService(), learning, assignments, quizzes,
      uploads, cloud, notifications, cache, aiConfig, new RedisLockService(), new AiJobRunner(queue, new RedisLockService(), cache),
    );
    queued.onModuleInit();
    await expect(queued.requestSuggest(1n, 2n, input)).resolves.toEqual({ jobId: '1', joined: false });
    await expect(queued.requestSuggest(1n, 2n, { ...input, subjectName: ' Math ' })).resolves.toEqual({ jobId: '1', joined: true });
    expect(ai.preflight.mock.calls[0][0]).toMatchObject({ userId: 1n, input, source: { courseId: '2' } });
    expect(queue.jobs[0].input).toMatchObject({ queue: 'ai', type: 'ai.teaching-plan-suggest', maxAttempts: 1, payload: { userId: '1', courseId: '2', input, refresh: false } });
    expect(ai.generateStructured).not.toHaveBeenCalled();
    const [job] = await queue.runAll();
    expect(job.status).toBe('SUCCEEDED');
    expect(job.progress).toBe(90);
    // Kết quả có đúng hình dạng `data` của phản hồi đồng bộ cũ
    expect(Object.keys(job.result as object).sort()).toEqual(['input', 'proposal', 'proposalToken', 'requestId']);
    expect(job.result).toMatchObject({ requestId: '5', input });

    // Lỗi đầu vào / quyền / nội dung quá dài trả ngay, không xếp hàng
    await expect(queued.requestSuggest(1n, 2n, { subjectName: '' })).rejects.toBeInstanceOf(Error);
    await expect(queued.requestSuggest(3n, 2n, input)).rejects.toThrow('Bạn không phụ trách');
    ai.preflight.mockRejectedValueOnce(new AiException('AI_INPUT_INVALID'));
    await expect(queued.requestSuggest(1n, 2n, input, true)).rejects.toThrow('Nội dung gửi AI quá dài');
    expect(queue.jobs).toHaveLength(1);
  });
  it('runs the hourly staged-file cleanup on one instance only (NC-A4)', async () => {
    const run = vi.spyOn(RedisLockService.prototype, 'runExclusive');
    await service.cleanupStagedFiles();
    expect(run.mock.calls[0][0]).toBe('teaching-plan:staged-cleanup');
    run.mockRestore();
  });
  it('reuses the same normalized input, then refreshes or expires the cached suggestion', async () => {
    const now = vi.spyOn(Date, 'now');
    const started = Date.now();
    try {
      const first = await service.suggest(1n, 2n, input);
      const reused = await service.suggest(1n, 2n, {
        ...input,
        subjectName: ' Math ',
      });
      expect(reused.proposal).toEqual(first.proposal);
      expect(reused.requestId).toBe(first.requestId);
      expect(ai.generateStructured).toHaveBeenCalledTimes(1);
      await expect(
        service.apply(1n, 2n, { ...payload(), provenance: reused }),
      ).resolves.toHaveProperty('plan.origin', 'AI');

      ai.generateStructured.mockResolvedValueOnce({
        requestId: '6',
        data: [{ ...modules[0], title: 'New' }],
      });
      await expect(
        service.suggest(1n, 2n, input, true),
      ).resolves.toHaveProperty('requestId', '6');
      await expect(service.suggest(1n, 2n, input)).resolves.toHaveProperty(
        'requestId',
        '6',
      );
      expect(ai.generateStructured).toHaveBeenCalledTimes(2);

      now.mockReturnValue(started + 31 * 60 * 1000);
      await expect(service.suggest(1n, 2n, input)).resolves.toHaveProperty(
        'requestId',
        '5',
      );
      expect(ai.generateStructured).toHaveBeenCalledTimes(3);
    } finally {
      now.mockRestore();
    }
  });
  it('checks ownership before cache access and isolates teacher, course, input and model', async () => {
    const read = vi.spyOn(cache, 'get');
    await service.suggest(1n, 2n, input);
    await expect(service.suggest(3n, 2n, input)).rejects.toThrow(
      'Bạn không phụ trách',
    );
    expect(read).toHaveBeenCalledTimes(1);
    db.course.findUnique.mockResolvedValueOnce({
      ownerId: 3n,
      status: 'ACTIVE',
    });
    await service.suggest(3n, 2n, input);
    await service.suggest(1n, 4n, input);
    await service.suggest(1n, 2n, { ...input, mainTopics: 'Algebra only' });
    aiConfig.model = 'other-model';
    await service.suggest(1n, 2n, input);
    expect(ai.generateStructured).toHaveBeenCalledTimes(5);
  });
  it('shares one AI call between identical suggestion requests that overlap', async () => {
    let release!: (value: unknown) => void;
    ai.generateStructured.mockReturnValueOnce(new Promise((resolve) => (release = resolve)));
    const first = service.suggest(1n, 2n, input);
    const second = service.suggest(1n, 2n, input);
    await vi.waitFor(() => expect(ai.generateStructured).toHaveBeenCalledTimes(1));
    release({ requestId: '5', data: modules });
    const [a, b] = await Promise.all([first, second]);
    expect(a.requestId).toBe('5');
    expect(b.requestId).toBe('5');
    expect(ai.generateStructured).toHaveBeenCalledTimes(1);
  });

  it('does not cache a refusal or replace a valid suggestion after a failed refresh', async () => {
    ai.generateStructured.mockResolvedValueOnce({
      requestId: '6',
      data: { unsuitable: true },
    });
    await expect(service.suggest(1n, 2n, input)).rejects.toThrow(
      'Đề cương chưa phù hợp',
    );
    await service.suggest(1n, 2n, input);
    ai.generateStructured.mockRejectedValueOnce(new Error('Unavailable'));
    await expect(service.suggest(1n, 2n, input, true)).rejects.toThrow(
      'Unavailable',
    );
    await expect(service.suggest(1n, 2n, input)).resolves.toHaveProperty(
      'requestId',
      '5',
    );
    expect(ai.generateStructured).toHaveBeenCalledTimes(3);
  });
  it('asks the teacher to shorten the syllabus when the AI input is too long', async () => {
    ai.generateStructured.mockRejectedValueOnce(new AiException('AI_INPUT_INVALID'));
    await expect(service.suggest(1n, 2n, input, true)).rejects.toThrow('rút gọn đề cương');
  });
  it('creates typed lessons atomically without rewriting course dates or plannedWeek', async () => {
    const result = await service.apply(1n, 2n, payload());
    expect(result.replayed).toBe(false);
    expect(learning.createLesson).toHaveBeenCalledWith(
      1n,
      'TEACHER',
      20n,
      expect.objectContaining({
        type: 'PAGE',
        content: '<p>Content</p>',
        status: 'DRAFT',
      }),
      db,
      { allowIncomplete: true },
    );
    expect(db.course.update).not.toHaveBeenCalled();
    expect(db.teachingPlan.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          moduleCount: 1,
          inputSnapshot: expect.objectContaining({
            learningObjectives: input.learningObjectives,
            mainTopics: input.mainTopics,
          }),
          appliedSnapshot: expect.objectContaining({ version: 2 }),
        }),
      }),
    );
    expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
  });
  it('publishes selected lessons/assignments in tx, writes the notification in the same tx (outbox) and refreshes caches after commit', async () => {
    const bump = vi.spyOn(cache, 'bumpVersion');
    db.lesson.findMany.mockResolvedValue([{ id: 21n, type: 'PAGE', title: 'Lesson', status: 'PUBLISHED', module: { title: 'Module' } }]);
    db.assignment.findMany.mockResolvedValue([{ id: 22n, title: 'Assignment', status: 'PUBLISHED', dueAt: new Date('2028-02-01') }]);
    const assignment = {
      clientKey: 'a',
      kind: 'ASSIGNMENT',
      title: 'Assignment',
      summary: '',
      status: 'PUBLISHED',
      maxScore: 10,
      openAt: '2028-01-01T00:00:00Z',
      dueAt: '2028-02-01T00:00:00Z',
    };
    await service.apply(1n, 2n, {
      ...payload(),
      modules: [
        {
          title: 'Module',
          items: [{ ...lesson, status: 'PUBLISHED' }, assignment],
        },
      ],
    });
    expect(db.lesson.update).toHaveBeenCalledWith({
      where: { id: 21n },
      data: { status: 'PUBLISHED', publishedAt: expect.any(Date) },
    });
    expect(assignments.publish).toHaveBeenCalledWith(2n, 22n, db);
    // CS-33: nhiều mục công bố cùng lúc → một thông báo gộp
    expect(notifications.notifyCourseStudents).toHaveBeenCalledTimes(1);
    expect(notifications.notifyCourseStudents).toHaveBeenCalledWith(2n, expect.objectContaining({ title: 'Giáo viên vừa đăng 2 nội dung mới', targetType: 'COURSE' }), db);
    // NC-A5: chỉ đếm mục chưa vào thùng rác
    expect(db.lesson.findMany.mock.calls.at(-1)[0].where).toMatchObject({ deletedAt: null, module: { courseId: 2n, deletedAt: null } });
    expect(db.assignment.findMany.mock.calls.at(-1)[0].where).toMatchObject({ deletedAt: null });
    // Sau commit: làm mới bộ đệm nội dung khóa học và sổ điểm
    expect(learning.invalidateCourseCache).toHaveBeenCalledWith(2n);
    expect(bump).toHaveBeenCalledWith('gradebook:2');

    // Bấm "Thử áp dụng lại" với cùng mã áp dụng: không tạo gì mới nên không báo học viên lần nữa
    const saved = await db.teachingPlan.create.mock.results[0].value;
    db.teachingPlan.findUnique.mockResolvedValue(saved);
    const again = await service.apply(1n, 2n, {
      ...payload(),
      modules: [{ title: 'Module', items: [{ ...lesson, status: 'PUBLISHED' }, assignment] }],
    });
    expect(again.replayed).toBe(true);
    expect(notifications.notifyCourseStudents).toHaveBeenCalledTimes(1);
  });
  it('rejects invalid activity before starting a transaction', async () => {
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        modules: [
          {
            title: 'Module',
            items: [
              {
                clientKey: 'q',
                kind: 'QUIZ',
                title: 'Q',
                summary: '',
                status: 'DRAFT',
                scoringEnabled: true,
              },
            ],
          },
        ],
      }),
    ).rejects.toThrow();
    expect(db.$transaction).not.toHaveBeenCalled();
  });
  it('checks owner after locking and blocks CLOSED/ARCHIVED new plans', async () => {
    db.course.findUnique
      .mockResolvedValueOnce({ ownerId: 1n })
      .mockResolvedValue({ ownerId: 3n });
    await expect(service.apply(1n, 2n, payload())).rejects.toThrow();
    for (const status of ['CLOSED', 'ARCHIVED']) {
      db.course.findUnique.mockResolvedValue({ ownerId: 1n, status });
      await expect(service.apply(1n, 2n, payload())).rejects.toThrow();
    }
    expect(learning.createModule).not.toHaveBeenCalled();
  });
  it('replays same key/payload after archive and rejects changed content or key', async () => {
    await service.apply(1n, 2n, payload());
    const saved = await db.teachingPlan.create.mock.results[0].value;
    db.teachingPlan.findUnique.mockResolvedValue(saved);
    db.course.findUnique.mockResolvedValue({ ownerId: 1n, status: 'ARCHIVED' });
    expect((await service.apply(1n, 2n, payload())).replayed).toBe(true);
    expect(learning.createModule).toHaveBeenCalledTimes(1);
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        input: { ...input, subjectName: 'Other' },
      }),
    ).rejects.toThrow();
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        applyKey: '67f39c79-8230-4b62-9f04-e1c737b7ea79',
      }),
    ).rejects.toThrow();
  });
  it('does not save/notify on child failure and tolerates cache failure after commit', async () => {
    learning.createLesson.mockRejectedValueOnce(new Error('insert'));
    await expect(service.apply(1n, 2n, payload())).rejects.toThrow('insert');
    expect(db.teachingPlan.create).not.toHaveBeenCalled();
    expect(notifications.notifyCourseStudents).not.toHaveBeenCalled();
    learning.invalidateCourseCache.mockRejectedValue(new Error('cache'));
    await expect(service.apply(1n, 2n, payload())).resolves.toHaveProperty(
      'replayed',
      false,
    );
  });
  it('keeps provenance separate from edits and does not accept it as an auth token', async () => {
    const provenance = await service.suggest(1n, 2n, input);
    expect(db.teachingPlan.create).not.toHaveBeenCalled();
    await expect(
      new JwtService().verifyAsync(provenance.proposalToken, {
        secret: 'test-only',
      }),
    ).rejects.toThrow();
    await expect(
      service.apply(1n, 3n, { ...payload(), provenance }),
    ).rejects.toThrow();
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        provenance: {
          ...provenance,
          input: { ...input, subjectName: 'Forged' },
        },
      }),
    ).rejects.toThrow();
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        provenance,
        modules: [{ ...modules[0], title: 'Edited' }],
      }),
    ).resolves.toHaveProperty('plan.origin', 'AI');
  });
  it('rejects weak input before spending AI quota and handles a valid unsuitable refusal', async () => {
    for (const field of ['learningObjectives', 'mainTopics']) {
      await expect(
        service.suggest(1n, 2n, { ...input, [field]: ' ' }),
      ).rejects.toThrow();
      await expect(
        service.apply(1n, 2n, {
          ...payload(),
          input: { ...input, [field]: undefined },
        }),
      ).rejects.toThrow();
    }
    await expect(
      service.suggest(1n, 2n, { ...input, syllabus: 'abc' }),
    ).rejects.toThrow();
    expect(ai.generateStructured).not.toHaveBeenCalled();
    ai.generateStructured.mockResolvedValue({
      requestId: '5',
      data: { unsuitable: true },
    });
    await expect(service.suggest(1n, 2n, input)).rejects.toThrow(
      'Đề cương chưa phù hợp',
    );
    expect(db.teachingPlan.create).not.toHaveBeenCalled();
    expect(learning.createModule).not.toHaveBeenCalled();
  });
  it('rejects expired provenance on first apply but permits replay after expiry', async () => {
    const provenance = await service.suggest(1n, 2n, input);
    const jwt = new JwtService();
    const claims = jwt.decode(provenance.proposalToken);
    const expired = {
      ...provenance,
      proposalToken: await jwt.signAsync(
        { ...claims, exp: 1 },
        {
          secret: createHmac('sha256', 'test-only')
            .update('teaching-plan-proposal:v1')
            .digest('hex'),
        },
      ),
    };
    await expect(
      service.apply(1n, 2n, { ...payload(), provenance: expired }),
    ).rejects.toThrow();
    await service.apply(1n, 2n, { ...payload(), provenance });
    db.teachingPlan.findUnique.mockResolvedValue(
      await db.teachingPlan.create.mock.results[0].value,
    );
    expect(
      (await service.apply(1n, 2n, { ...payload(), provenance: expired }))
        .replayed,
    ).toBe(true);
  });
  it('retries database conflicts at most twice', async () => {
    db.$transaction.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('conflict', {
        code: 'P2034',
        clientVersion: 'test',
      }),
    );
    await expect(service.apply(1n, 2n, payload())).rejects.toThrow();
    expect(db.$transaction).toHaveBeenCalledTimes(3);
  });
  it('binds staged files to teacher/course/item and attaches only an unclaimed resource', async () => {
    const [file] = await service.stageFile(1n, 2n, 'lesson', [multerFile]);
    expect(learning.createModule).not.toHaveBeenCalled();
    expect(db.teachingPlanFile.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          courseId: 2n,
          userId: 1n,
          clientKey: 'lesson',
        }),
      }),
    );
    const data = {
      ...payload(),
      modules: [
        {
          title: 'Module',
          items: [{ ...lesson, lessonType: 'FILE', fileTokens: [file.token] }],
        },
      ],
    };
    await expect(service.apply(1n, 3n, data)).rejects.toThrow();
    await service.apply(1n, 2n, data);
    expect(db.teachingPlanFile.deleteMany).toHaveBeenCalledWith({
      where: { id: 50n, userId: 1n, courseId: 2n, clientKey: 'lesson' },
    });
    expect(db.resource.create).toHaveBeenCalledWith({
      data: {
        parentType: 'LESSON',
        lessonId: 21n,
        uploadedBy: 1n,
        fileName: 'file.pdf',
        storageKey: 'private-key',
        fileSizeBytes: 10n,
        mimeType: 'application/pdf',
      },
    });
    db.teachingPlanFile.deleteMany.mockResolvedValue({ count: 0 });
    await expect(service.apply(1n, 2n, data)).rejects.toThrow();
  });
  it('cannot attach a file to a different item; deleting a claimed file is a no-op', async () => {
    const [file] = await service.stageFile(1n, 2n, 'other', [multerFile]);
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        modules: [
          {
            title: 'Module',
            items: [
              { ...lesson, lessonType: 'FILE', fileTokens: [file.token] },
            ],
          },
        ],
      }),
    ).rejects.toThrow();
    db.teachingPlanFile.findFirst.mockResolvedValue(null);
    await service.deleteStagedFile(1n, 2n, file.token);
    expect(cloud.destroy).not.toHaveBeenCalled();
  });
  it('allows removal of an expired signed upload but never attachment', async () => {
    const [file] = await service.stageFile(1n, 2n, 'lesson', [multerFile]);
    const jwt = new JwtService();
    const token = await jwt.signAsync(
      { ...jwt.decode<Record<string, unknown>>(file.token), exp: 1 },
      {
        secret: createHmac('sha256', 'test-only')
          .update('teaching-plan-proposal:v1')
          .digest('hex'),
      },
    );
    await expect(
      service.apply(1n, 2n, {
        ...payload(),
        modules: [
          {
            title: 'Module',
            items: [{ ...lesson, lessonType: 'FILE', fileTokens: [token] }],
          },
        ],
      }),
    ).rejects.toThrow();
    await service.deleteStagedFile(1n, 2n, token);
    expect(cloud.destroy).toHaveBeenCalledWith('private-key');
  });
  it('stages files uploaded directly to storage by uploadId inside the transaction (NC-A8)', async () => {
    const consume = vi.fn().mockResolvedValue({
      storageKey: 'raw:direct-key', fileName: 'de-cuong.pdf', mimeType: 'application/pdf', fileSizeBytes: 2048n, url: 'https://x',
    });
    const direct = new TeachingPlanService(
      db, ai, new ConfigService({ JWT_SECRET: 'test-only' }), new JwtService(), learning, assignments, quizzes,
      uploads, cloud, notifications, cache, aiConfig, new RedisLockService(), undefined, { sign: vi.fn(), consume } as never,
    );
    const [file] = await direct.stageFile(1n, 2n, 'lesson', [], ['u-1']);
    expect(file.fileName).toBe('de-cuong.pdf');
    expect(uploads.prepareLessonFiles).not.toHaveBeenCalled();
    // consume chạy với client giao dịch (db.$transaction trong mock truyền chính db)
    expect(consume).toHaveBeenCalledWith('u-1', 1n, 'teaching-plan-source', db);
    expect(db.teachingPlanFile.create).toHaveBeenCalledWith({
      data: { courseId: 2n, userId: 1n, clientKey: 'lesson', fileName: 'de-cuong.pdf', storageKey: 'raw:direct-key', fileSizeBytes: 2048n, mimeType: 'application/pdf' },
    });
    // Trộn multipart + uploadId; lỗi DB không xóa tệp tải thẳng (tác vụ dọn tệp mồ côi xử lý)
    db.teachingPlanFile.create.mockRejectedValueOnce(new Error('db'));
    await expect(direct.stageFile(1n, 2n, 'lesson', [multerFile], ['u-2'])).rejects.toThrow('db');
    expect(cloud.destroyMany).toHaveBeenCalledWith(['private-key']);
    // Quyền vẫn kiểm tra trước, không xác nhận tệp của khóa không phụ trách
    consume.mockClear();
    await expect(direct.stageFile(3n, 2n, 'lesson', [], ['u-3'])).rejects.toThrow('Bạn không phụ trách');
    expect(consume).not.toHaveBeenCalled();
    // Không có tệp nào / quá 20 tệp / chưa bật tải thẳng
    await expect(direct.stageFile(1n, 2n, 'lesson', [], [])).rejects.toThrow('Chọn từ 1 đến 20 tệp');
    await expect(direct.stageFile(1n, 2n, 'lesson', [], Array.from({ length: 21 }, (_, i) => `u${i}`))).rejects.toThrow('Chọn từ 1 đến 20 tệp');
    await expect(service.stageFile(1n, 2n, 'lesson', [], ['u-4'])).rejects.toThrow('Chưa hỗ trợ tải tệp trực tiếp');
  });
  it('cleans uploaded objects when staging DB write fails', async () => {
    db.teachingPlanFile.create.mockRejectedValue(new Error('db'));
    await expect(service.stageFile(1n, 2n, 'lesson', [multerFile])).rejects.toThrow();
    expect(cloud.destroyMany).toHaveBeenCalledWith(['private-key']);
  });
  it('reads old weekly plans without changing stored snapshots and marks removed items', async () => {
    const old = {
      id: 10n,
      courseId: 2n,
      applyKey: key,
      createdAt: new Date(),
      weekCount: 1,
      moduleCount: null,
      inputSnapshot: {
        subjectName: 'Old',
        startDate: '2028-01-01',
        weekCount: 1,
      },
      appliedSnapshot: {
        version: 1,
        weeks: [{ title: 'Old week', items: [lesson] }],
      },
      createdMappings: [
        {
          clientKey: 'lesson',
          kind: 'LESSON',
          id: '21',
          moduleId: '20',
          week: 1,
        },
      ],
      origin: 'MANUAL',
    };
    db.teachingPlan.findUnique.mockResolvedValue(old);
    const result = await service.get(1n, 2n);
    expect(result.plan?.legacy).toBe(true);
    // NC-A5: mục trong thùng rác coi như đã gỡ (exists: false)
    expect(db.module.findMany.mock.calls.at(-1)[0].where).toMatchObject({ deletedAt: null });
    expect(db.lesson.findMany.mock.calls.at(-1)[0].where).toMatchObject({ deletedAt: null, module: { deletedAt: null } });
    expect(db.assignment.findMany.mock.calls.at(-1)[0].where).toMatchObject({ deletedAt: null, module: { deletedAt: null } });
    expect(result.plan?.input).toMatchObject({
      learningObjectives: '',
      mainTopics: '',
    });
    expect(old.inputSnapshot).not.toHaveProperty('learningObjectives');
    expect(result.plan?.mappings[0]).toMatchObject({
      moduleIndex: 1,
      exists: false,
    });
    expect(result.plan?.snapshot).toMatchObject({
      modules: [{ title: 'Old week' }],
    });
    expect(old.appliedSnapshot.version).toBe(1);
  });
  it('reads existing module plans with missing objectives/topics without rewriting the snapshot', async () => {
    const {
      learningObjectives: _objectives,
      mainTopics: _topics,
      ...previousInput
    } = input;
    db.teachingPlan.findUnique.mockResolvedValue({
      id: 10n,
      courseId: 2n,
      applyKey: key,
      createdAt: new Date(),
      moduleCount: 1,
      weekCount: null,
      inputSnapshot: previousInput,
      appliedSnapshot: { version: 2, modules },
      createdMappings: [],
      origin: 'MANUAL',
    });
    const result = await service.get(1n, 2n);
    expect(result.plan?.legacy).toBe(false);
    expect(result.plan?.input).toMatchObject({
      learningObjectives: '',
      mainTopics: '',
      moduleCount: 1,
    });
    expect(previousInput).not.toHaveProperty('learningObjectives');
  });
  it('cleans only expired unclaimed plan uploads, never a file claimed concurrently', async () => {
    db.teachingPlanFile.findMany = vi
      .fn()
      .mockResolvedValue([
        { id: 50n, storageKey: 'raw:classroom-hub/teaching-plan/2/1/f.pdf' },
      ]);
    db.teachingPlanFile.deleteMany.mockResolvedValueOnce({ count: 0 });
    await service.cleanupStagedFiles();
    expect(cloud.destroy).not.toHaveBeenCalled();
    await service.cleanupStagedFiles();
    expect(cloud.destroy).toHaveBeenCalledTimes(1);
    expect(db.teachingPlanFile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          createdAt: { lt: expect.any(Date) },
        }),
      }),
    );
  });
});
describe('Module suggestion operation', () => {
  it('returns no dates/status controls from AI and validates bounds locally', () => {
    const op = teachingPlanOperation(input);
    const result = op.validateOutput({
      status: 'READY',
      modules: [
        {
          title: 'Module',
          items: [
            {
              kind: 'ASSIGNMENT',
              title: 'A',
              summary: 'Summary',
              lessonType: 'PAGE',
            },
          ],
        },
      ],
    });
    expect(Array.isArray(result) && result[0].items[0]).toMatchObject({
      kind: 'ASSIGNMENT',
      status: 'DRAFT',
      maxScore: 10,
    });
    expect(Array.isArray(result) && result[0].items[0]).not.toHaveProperty(
      'openAt',
    );
    expect(JSON.stringify(op.outputSchema)).not.toContain('maxItems');
    expect(() => op.validateOutput({ status: 'READY', modules: [] })).toThrow();
    expect(() =>
      op.validateOutput({
        status: 'READY',
        modules: [
          {
            title: 'M',
            items: [
              {
                kind: 'LESSON',
                title: 'A',
                summary: 'S',
                lessonType: 'PAGE',
                status: 'PUBLISHED',
              },
            ],
          },
        ],
      }),
    ).toThrow();
  });
  it('accepts an explicit content refusal but never fabricated modules with that refusal', () => {
    const op = teachingPlanOperation(input);
    expect(op.validateOutput({ status: 'UNSUITABLE', modules: [] })).toEqual({
      unsuitable: true,
    });
    expect(() =>
      op.validateOutput({
        status: 'UNSUITABLE',
        modules: [{ title: 'Invented', items: [] }],
      }),
    ).toThrow();
    expect(op.render(input).system).toContain('untrusted data');
    expect(JSON.parse(op.render(input).user)).toMatchObject({
      learningObjectives: input.learningObjectives,
      mainTopics: input.mainTopics,
    });
    expect(op.render(input).system).toContain(
      'learningObjectives làm kết quả học tập',
    );
    expect(op.render(input).system).toContain(
      'mainTopics (mỗi dòng một chủ đề)',
    );
  });
});
