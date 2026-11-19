import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Inject,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac } from 'node:crypto';
import { Cron } from '@nestjs/schedule';
import { Prisma, type TeachingPlan } from '../../../generated/prisma/client.js';
import {
  CourseStatus,
  LessonStatus,
  UserRole,
} from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { AI_CONFIG, type AiConfig } from '../../../config/ai.config.js';
import { CacheService } from '../../../common/redis/cache.service.js';
import { assertCourseWritable } from '../../../common/utils/course-writable.js';
import { AiService } from '../../ai/ai.service.js';
import { AiException } from '../../ai/ai.errors.js';
import { AssignmentService } from '../../assignment/assignment.service.js';
import { QuizService } from '../../quiz/quiz.service.js';
import { LearningContentService } from '../../learning-content/learning-content.service.js';
import { ResourceUploadService } from '../../resource/resource-upload.service.js';
import { CloudinaryService } from '../../resource/cloudinary.service.js';
import { NotificationService } from '../../notification/notification.service.js';
import { NotificationMessages } from '../../notification/notification-messages.js';
import { sanitizeRichHtml } from '../../learning-content/utils/html-sanitizer.js';
import {
  planRecord,
  validatePlanInput,
  validateSuggestionInput,
  validatePlanModules,
  type TeachingPlanInput,
  type TeachingPlanModule,
} from './teaching-plan.validation.js';
import { teachingPlanOperation } from './teaching-plan.operation.js';

interface Mapping {
  clientKey: string;
  kind: 'MODULE' | 'LESSON' | 'ASSIGNMENT' | 'QUIZ';
  id: string;
  moduleId: string;
  moduleIndex: number;
  published?: boolean;
}
interface Provenance {
  requestId: string;
  proposalToken: string;
  input: TeachingPlanInput;
  proposal: TeachingPlanModule[];
}
interface ApplyPayload {
  input: TeachingPlanInput;
  modules: TeachingPlanModule[];
  applyKey: string;
  provenance?: Provenance;
}
const json = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const hash = (value: unknown) =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');
const SUGGESTION_TTL_MS = 30 * 60 * 1000;
const dateOnly = (date: Date | null) =>
  date?.toISOString().slice(0, 10) ?? null;
const safeHtml = (value: string) =>
  sanitizeRichHtml(
    `<p>${value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`,
  );

@Injectable()
export class TeachingPlanService {
  private readonly logger = new Logger(TeachingPlanService.name);
  /** Lần gọi AI gợi ý đang chạy theo khóa bộ đệm (trong tiến trình này) — yêu cầu trùng dùng chung kết quả */
  private readonly suggesting = new Map<string, Promise<{ requestId: string; data: unknown }>>();
  constructor(
    private readonly prisma: PrismaService,
    private readonly ai: AiService,
    private readonly config: ConfigService,
    private readonly jwt: JwtService,
    private readonly learning: LearningContentService,
    private readonly assignments: AssignmentService,
    private readonly quizzes: QuizService,
    private readonly uploads: ResourceUploadService,
    private readonly cloudinary: CloudinaryService,
    private readonly notifications: NotificationService,
    private readonly cache: CacheService,
    @Inject(AI_CONFIG) private readonly aiConfig: AiConfig,
  ) {}

  @Cron('0 * * * *', { waitForCompletion: true })
  async cleanupStagedFiles() {
    try {
      const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
      const files = await this.prisma.teachingPlanFile.findMany({
        where: { createdAt: { lt: cutoff } },
        select: { id: true, storageKey: true },
        take: 100,
      });
      for (const file of files) {
        const removed = await this.prisma.teachingPlanFile.deleteMany({
          where: { id: file.id, createdAt: { lt: cutoff } },
        });
        if (removed.count) await this.cloudinary.destroy(file.storageKey);
      }
    } catch {
      this.logger.warn('TEACHING_PLAN_STAGED_CLEANUP_FAILED');
    }
  }

  private async course(
    userId: bigint,
    courseId: bigint,
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const course = await db.course.findUnique({ where: { id: courseId } });
    if (!course) throw new NotFoundException('Khóa học không tồn tại');
    if (course.ownerId !== userId)
      throw new ForbiddenException('Bạn không phụ trách khóa học này');
    return course;
  }

  private proposalSecret() {
    const secret = this.config.get<string>('JWT_SECRET');
    if (!secret) throw new Error('JWT_SECRET is required');
    return createHmac('sha256', secret)
      .update('teaching-plan-proposal:v1')
      .digest('hex');
  }

  async suggest(
    userId: bigint,
    courseId: bigint,
    raw: unknown,
    refresh = false,
  ) {
    const input = validateSuggestionInput(raw);
    const course = await this.course(userId, courseId);
    if (course.status !== CourseStatus.ACTIVE)
      throw new BadRequestException(
        'Chỉ lập lộ trình mới cho khóa đang hoạt động',
      );
    if (await this.prisma.teachingPlan.findUnique({ where: { courseId } }))
      throw new ConflictException('Khóa học đã có lộ trình gốc');
    const operation = teachingPlanOperation(input);
    const { provider, model, models, maxInputChars, maxOutputTokens } = this.aiConfig;
    const key = `teaching-plan:suggest:${hash([
      String(userId),
      String(courseId),
      operation.promptVersion,
      provider,
      model,
      models,
      maxInputChars,
      maxOutputTokens,
      input,
    ])}`;
    // Cùng giáo viên gửi cùng nội dung khi lần trước chưa xong (bấm hai lần / hai thẻ): dùng chung một lần gọi AI
    const cached =
      refresh || provider === 'disabled'
        ? undefined
        : await this.cache.get<{
            requestId: string;
            data: TeachingPlanModule[];
          }>(key);
    let result: { requestId: string; data: unknown } | undefined = cached;
    if (!result) {
      let pending = refresh ? undefined : this.suggesting.get(key);
      if (!pending) {
        const call = this.ai.generateStructured({ userId, input, operation, source: { courseId: String(courseId) } });
        pending = call;
        this.suggesting.set(key, call);
        void call.catch(() => undefined).finally(() => {
          if (this.suggesting.get(key) === call) this.suggesting.delete(key);
        });
      }
      try {
        result = await pending;
      } catch (error) {
        if (error instanceof AiException && error.code === 'AI_INPUT_INVALID') {
          throw new BadRequestException(
            'Nội dung gửi AI quá dài. Hãy rút gọn đề cương (hoặc mục tiêu, nội dung chính) rồi thử lại.',
          );
        }
        throw error;
      }
    }
    if (!Array.isArray(result.data))
      throw new BadRequestException(
        'Đề cương chưa phù hợp để lập kế hoạch. Hãy bổ sung mục tiêu, chủ đề và nội dung cần học.',
      );
    const proposal = validatePlanModules(result.data, input, false);
    const proposalToken = await this.jwt.signAsync(
      {
        purpose: 'teaching-plan-proposal:v1',
        userId: String(userId),
        courseId: String(courseId),
        requestId: result.requestId,
        hash: hash({ input, proposal }),
      },
      { secret: this.proposalSecret(), algorithm: 'HS256', expiresIn: '24h' },
    );
    if (!cached && provider !== 'disabled') {
      await this.cache.set(
        key,
        { requestId: result.requestId, data: proposal },
        SUGGESTION_TTL_MS,
      );
    }
    return {
      input,
      proposal,
      requestId: result.requestId,
      proposalToken,
    };
  }

  async stageFile(
    userId: bigint,
    courseId: bigint,
    clientKey: string,
    files: Express.Multer.File[],
  ) {
    const course = await this.course(userId, courseId);
    await assertCourseWritable(this.prisma, courseId, { creating: true });
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(clientKey))
      throw new BadRequestException('Mã mục không hợp lệ');
    if (await this.prisma.teachingPlan.findUnique({ where: { courseId } }))
      throw new ConflictException('Khóa học đã có kế hoạch');
    const uploaded = await this.uploads.prepareLessonFiles(
      files,
      `classroom-hub/teaching-plan/${course.id}/${userId}`,
    );
    try {
      return await this.prisma.$transaction(async (tx) => {
        const result = [];
        for (const file of uploaded) {
          const resource = await tx.teachingPlanFile.create({
            data: {
              courseId,
              userId,
              clientKey,
              fileName: file.fileName,
              storageKey: file.storageKey,
              fileSizeBytes: BigInt(file.size),
              mimeType: file.mimeType,
            },
          });
          const token = await this.jwt.signAsync(
            {
              purpose: 'teaching-plan-file:v1',
              userId: String(userId),
              courseId: String(courseId),
              clientKey,
              resourceId: String(resource.id),
            },
            {
              secret: this.proposalSecret(),
              algorithm: 'HS256',
              expiresIn: '24h',
            },
          );
          result.push({ token, fileName: file.fileName });
        }
        return result;
      });
    } catch (error) {
      await this.cloudinary.destroyMany(uploaded.map((f) => f.storageKey));
      throw error;
    }
  }

  private async fileClaims(
    token: string,
    userId: bigint,
    courseId: bigint,
    clientKey?: string,
    allowExpired = false,
  ) {
    try {
      const c = await this.jwt.verifyAsync(token, {
        secret: this.proposalSecret(),
        algorithms: ['HS256'],
        ignoreExpiration: allowExpired,
      });
      if (
        c.purpose !== 'teaching-plan-file:v1' ||
        c.userId !== String(userId) ||
        c.courseId !== String(courseId) ||
        (clientKey !== undefined && c.clientKey !== clientKey) ||
        typeof c.resourceId !== 'string' ||
        !/^[1-9]\d{0,18}$/.test(c.resourceId)
      )
        throw new Error();
      return BigInt(c.resourceId);
    } catch {
      throw new BadRequestException(
        'Tệp chờ không hợp lệ hoặc hết hạn. Vui lòng tải lại tệp.',
      );
    }
  }

  private async attachFile(
    token: string,
    userId: bigint,
    courseId: bigint,
    clientKey: string,
    lessonId: bigint,
    tx: Prisma.TransactionClient,
  ) {
    const id = await this.fileClaims(token, userId, courseId, clientKey);
    const file = await tx.teachingPlanFile.findFirst({
      where: { id, userId, courseId, clientKey },
    });
    if (!file)
      throw new ConflictException('Tệp không còn trong vùng chờ. Hãy tải lại.');
    const result = await tx.teachingPlanFile.deleteMany({
      where: { id, userId, courseId, clientKey },
    });
    if (result.count !== 1)
      throw new ConflictException('Tệp đã được sử dụng. Hãy tải lại.');
    await tx.resource.create({
      data: {
        parentType: 'LESSON',
        lessonId,
        uploadedBy: userId,
        fileName: file.fileName,
        storageKey: file.storageKey,
        fileSizeBytes: file.fileSizeBytes,
        mimeType: file.mimeType,
      },
    });
  }

  async deleteStagedFile(userId: bigint, courseId: bigint, token: string) {
    await this.course(userId, courseId);
    const id = await this.fileClaims(token, userId, courseId, undefined, true);
    const file = await this.prisma.teachingPlanFile.findFirst({
      where: { id, userId, courseId },
    });
    if (file) {
      const removed = await this.prisma.teachingPlanFile.deleteMany({
        where: { id, userId, courseId },
      });
      if (removed.count) await this.cloudinary.destroy(file.storageKey);
    }
    return { message: 'Đã gỡ tệp chờ' };
  }

  private payload(raw: unknown): ApplyPayload {
    const data = planRecord(
      raw,
      ['input', 'modules', 'applyKey', 'provenance'],
      'yêu cầu áp dụng',
    );
    if (
      typeof data.applyKey !== 'string' ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        data.applyKey,
      )
    )
      throw new BadRequestException('Mã áp dụng không hợp lệ');
    const input = validatePlanInput(data.input);
    const modules = validatePlanModules(data.modules, input, true);
    let provenance: Provenance | undefined;
    if (data.provenance !== undefined) {
      const source = planRecord(
        data.provenance,
        ['requestId', 'proposalToken', 'input', 'proposal'],
        'nguồn AI',
      );
      if (
        typeof source.requestId !== 'string' ||
        !/^[1-9]\d{0,18}$/.test(source.requestId) ||
        BigInt(source.requestId) > 9_223_372_036_854_775_807n ||
        typeof source.proposalToken !== 'string' ||
        source.proposalToken.length > 4096
      )
        throw new BadRequestException('Nguồn AI không hợp lệ');
      const sourceInput = validatePlanInput(source.input);
      provenance = {
        requestId: source.requestId,
        proposalToken: source.proposalToken,
        input: sourceInput,
        proposal: validatePlanModules(source.proposal, sourceInput, false),
      };
    }
    return {
      input,
      modules,
      applyKey: data.applyKey.toLowerCase(),
      provenance,
    };
  }

  private async verifyProvenance(
    provenance: Provenance,
    userId: bigint,
    courseId: bigint,
    tx: Prisma.TransactionClient,
  ) {
    try {
      const claims = await this.jwt.verifyAsync(provenance.proposalToken, {
        secret: this.proposalSecret(),
        algorithms: ['HS256'],
      });
      if (
        claims.purpose !== 'teaching-plan-proposal:v1' ||
        claims.userId !== String(userId) ||
        claims.courseId !== String(courseId) ||
        claims.requestId !== provenance.requestId ||
        claims.hash !==
          hash({ input: provenance.input, proposal: provenance.proposal })
      )
        throw new Error();
      const log = await tx.aiRequestLog.findFirst({
        where: {
          id: BigInt(provenance.requestId),
          userId,
          feature: 'GV_1',
          status: 'SUCCESS',
        },
        select: { id: true },
      });
      if (!log) throw new Error();
    } catch {
      throw new BadRequestException(
        'Nguồn AI không hợp lệ hoặc đã hết hạn. Có thể áp dụng như lộ trình thủ công.',
      );
    }
  }

  async apply(userId: bigint, courseId: bigint, raw: unknown) {
    const payload = this.payload(raw);
    const { input, modules, provenance } = payload;
    const payloadHash = hash({
      input,
      modules,
      provenance: provenance
        ? {
            requestId: provenance.requestId,
            input: provenance.input,
            proposal: provenance.proposal,
          }
        : null,
    });
    await this.course(userId, courseId);
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await this.prisma.$transaction(
          async (tx) => {
            await tx.$queryRaw`SELECT id FROM courses WHERE id = ${courseId} FOR UPDATE`;
            await this.course(userId, courseId, tx);
            const existing = await tx.teachingPlan.findUnique({
              where: { courseId },
            });
            if (existing) {
              if (
                existing.applyKey === payload.applyKey &&
                existing.payloadHash === payloadHash
              )
                return { plan: existing, replayed: true };
              throw new ConflictException(
                'Khóa học đã có lộ trình gốc hoặc mã áp dụng không khớp. Hãy tải lại lộ trình.',
              );
            }
            await assertCourseWritable(tx, courseId, { creating: true });
            if (provenance)
              await this.verifyProvenance(provenance, userId, courseId, tx);
            const mappings: Mapping[] = [];
            for (const [index, week] of modules.entries()) {
              const module = await this.learning.createModule(
                userId,
                UserRole.TEACHER,
                courseId,
                { title: week.title },
                tx,
              );
              mappings.push({
                clientKey: `module-${index + 1}`,
                kind: 'MODULE',
                id: String(module.id),
                moduleId: String(module.id),
                moduleIndex: index + 1,
              });
              // Đề có nhóm hiển thị riêng; giữ thứ tự lesson/assignment như preview.
              for (const item of week.items) {
                let id: string;
                if (item.kind === 'LESSON') {
                  const lesson = await this.learning.createLesson(
                    userId,
                    UserRole.TEACHER,
                    module.id,
                    {
                      type: item.lessonType!,
                      title: item.title,
                      content: item.content,
                      description: safeHtml(item.summary),
                      externalUrl: item.externalUrl,
                      status: LessonStatus.DRAFT,
                    },
                    tx,
                  );
                  id = String(lesson.id);
                  for (const token of item.fileTokens ?? [])
                    await this.attachFile(
                      token,
                      userId,
                      courseId,
                      item.clientKey,
                      lesson.id,
                      tx,
                    );
                  if (item.status === 'PUBLISHED')
                    await tx.lesson.update({
                      where: { id: lesson.id },
                      data: { status: 'PUBLISHED', publishedAt: new Date() },
                    });
                } else if (item.kind === 'ASSIGNMENT') {
                  const assignment = await this.assignments.create(
                    userId,
                    courseId,
                    {
                      moduleId: String(module.id),
                      title: item.title,
                      description: safeHtml(item.summary),
                      maxScore: item.maxScore!,
                      openAt: item.openAt!,
                      dueAt: item.dueAt!,
                    },
                    tx,
                  );
                  id = String(assignment.id);
                  if (item.status === 'PUBLISHED')
                    await this.assignments.publish(courseId, BigInt(id), tx);
                } else {
                  const quiz = await this.quizzes.create(
                    userId,
                    courseId,
                    {
                      moduleId: String(module.id),
                      title: item.title,
                      instructions: safeHtml(item.summary),
                      openAt: item.openAt!,
                      dueAt: item.dueAt!,
                      scoringEnabled: item.scoringEnabled,
                    },
                    tx,
                  );
                  id = String(quiz.id);
                }
                const mapping: Mapping = {
                  clientKey: item.clientKey,
                  kind: item.kind,
                  id,
                  moduleId: String(module.id),
                  moduleIndex: index + 1,
                };
                mapping.published = item.status === 'PUBLISHED';
                mappings.push(mapping);
              }
            }
            const plan = await tx.teachingPlan.create({
              data: {
                courseId,
                createdBy: userId,
                moduleCount: input.moduleCount,
                inputSnapshot: json(input),
                appliedSnapshot: json({
                  version: 2,
                  modules: modules.map((m) => ({
                    ...m,
                    items: m.items.map(
                      ({ fileTokens: _fileTokens, ...item }) => item,
                    ),
                  })),
                }),
                proposedSnapshot: provenance
                  ? json({
                      input: provenance.input,
                      modules: provenance.proposal,
                    })
                  : Prisma.DbNull,
                origin: provenance ? 'AI' : 'MANUAL',
                aiRequestId: provenance ? BigInt(provenance.requestId) : null,
                applyKey: payload.applyKey,
                payloadHash,
                createdMappings: json(mappings),
              },
            });
            return { plan, replayed: false };
          },
          { timeout: 60_000 },
        );
        // Lần phát lại (cùng mã áp dụng) không tạo gì mới → không gửi lại thông báo cho học viên
        await this.afterCommit(result.plan, !result.replayed);
        return { replayed: result.replayed, plan: this.format(result.plan) };
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          ['P2002', 'P2034'].includes(error.code)
        ) {
          if (attempt < 2) continue;
          throw new ConflictException(
            'Nội dung khóa học vừa thay đổi hoặc mã áp dụng đã được dùng. Hãy tải lại.',
          );
        }
        throw error;
      }
    }
    throw new ConflictException('Không thể áp dụng lộ trình');
  }

  private async afterCommit(plan: TeachingPlan, notify = true) {
    try {
      await this.learning.invalidateCourseCache(plan.courseId);
    } catch {
      this.logger.warn(`TEACHING_PLAN_CACHE_FAILED planId=${plan.id}`);
    }
    if (!notify) return;
    try {
      const mappings = plan.createdMappings as unknown as Mapping[];
      for (const mapping of mappings.filter((m) => m.published)) {
        if (mapping.kind === 'LESSON') {
          const lesson = await this.prisma.lesson.findFirst({
            where: {
              id: BigInt(mapping.id),
              module: { courseId: plan.courseId },
            },
            include: { module: { select: { title: true } } },
          });
          if (lesson?.status === 'PUBLISHED' && lesson.type !== 'LABEL')
            await this.notifications.notifyCourseStudents(
              plan.courseId,
              NotificationMessages.lessonPublished({
                ...lesson,
                moduleTitle: lesson.module.title,
              }),
            );
        } else if (mapping.kind === 'ASSIGNMENT') {
          const assignment = await this.prisma.assignment.findFirst({
            where: { id: BigInt(mapping.id), courseId: plan.courseId },
          });
          if (assignment?.status === 'PUBLISHED')
            await this.notifications.notifyCourseStudents(
              plan.courseId,
              NotificationMessages.assignmentPublished(assignment),
            );
        }
      }
    } catch {
      this.logger.warn(`TEACHING_PLAN_NOTIFICATION_FAILED planId=${plan.id}`);
    }
  }

  private format(plan: TeachingPlan) {
    return {
      id: String(plan.id),
      courseId: String(plan.courseId),
      applyKey: plan.applyKey,
      createdAt: plan.createdAt.toISOString(),
      moduleCount: plan.moduleCount ?? plan.weekCount,
      legacy: (plan.appliedSnapshot as { version?: number }).version !== 2,
      input: {
        learningObjectives: '',
        mainTopics: '',
        ...(plan.inputSnapshot as object),
        moduleCount: plan.moduleCount ?? plan.weekCount,
      },
      snapshot:
        (plan.appliedSnapshot as { version?: number }).version === 2
          ? plan.appliedSnapshot
          : {
              version: 2,
              modules: (
                plan.appliedSnapshot as unknown as {
                  weeks: TeachingPlanModule[];
                }
              ).weeks,
            },
      origin: plan.origin,
      mappings: (
        plan.createdMappings as unknown as (Mapping & { week?: number })[]
      ).map((m) => ({ ...m, moduleIndex: m.moduleIndex ?? m.week })),
    };
  }

  async get(userId: bigint, courseId: bigint) {
    const course = await this.course(userId, courseId);
    const plan = await this.prisma.teachingPlan.findUnique({
      where: { courseId },
    });
    const context = {
      id: String(course.id),
      name: course.name,
      status: course.status,
      startDate: dateOnly(course.startDate),
      endDate: dateOnly(course.endDate),
      weekCount: course.weekCount,
    };
    if (!plan) return { course: context, plan: null };
    const mappings = plan.createdMappings as unknown as Mapping[];
    const ids = (kind: Mapping['kind']) =>
      mappings.filter((m) => m.kind === kind).map((m) => BigInt(m.id));
    const [modules, lessons, assignments, quizzes] = await Promise.all([
      this.prisma.module.findMany({
        where: { courseId, id: { in: ids('MODULE') } },
        select: { id: true },
      }),
      this.prisma.lesson.findMany({
        where: { module: { courseId }, id: { in: ids('LESSON') } },
        select: { id: true },
      }),
      this.prisma.assignment.findMany({
        where: { courseId, id: { in: ids('ASSIGNMENT') } },
        select: { id: true },
      }),
      this.prisma.quiz.findMany({
        where: { courseId, id: { in: ids('QUIZ') } },
        select: { id: true },
      }),
    ]);
    const present = {
      MODULE: new Set(modules.map((m) => String(m.id))),
      LESSON: new Set(lessons.map((m) => String(m.id))),
      ASSIGNMENT: new Set(assignments.map((m) => String(m.id))),
      QUIZ: new Set(quizzes.map((m) => String(m.id))),
    };
    return {
      course: context,
      plan: {
        ...this.format(plan),
        mappings: mappings.map((m) => ({
          ...m,
          exists: present[m.kind].has(m.id),
          moduleIndex: m.moduleIndex ?? (m as Mapping & { week?: number }).week,
        })),
      },
    };
  }
}
