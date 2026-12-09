import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Inject,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import type { JobContext } from '../../../common/jobs/job-queue.js';
import { FileUploads } from '../../../common/files/file-uploads.js';
import { ACTIVE } from '../../../common/soft-delete.js';
import { bumpGradebook } from '../../gradebook/gradebook-cache.js';
import { AiJobRunner, reportAiProgress, type AiJobEnqueued } from '../../ai/ai-job.helper.js';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { createHash, createHmac } from 'node:crypto';
import { Cron } from '@nestjs/schedule';
import { Prisma, type TeachingPlan } from '../../../generated/prisma/client.js';
import {
  CourseStatus,
  LessonStatus,
  NotificationType,
  UserRole,
} from '../../../generated/prisma/enums.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { AI_CONFIG, type AiConfig } from '../../../config/ai.config.js';
import { CacheService } from '../../../common/redis/cache.service.js';
import { RedisLockService } from '../../../common/redis/redis-lock.service.js';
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
import {
  buildNotificationEventKey,
  NotificationTarget,
} from '../../notification/notification.constants.js';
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
/** NC-D1: loại việc nền gợi ý kế hoạch giảng dạy trên hàng đợi `ai` */
export const TEACHING_PLAN_SUGGEST_JOB = 'ai.teaching-plan-suggest';
type SuggestJobPayload = { userId: string; courseId: string; input: unknown; refresh: boolean };
/** NC-A4: khóa của lượt dọn tệp chờ (chỉ một instance dọn mỗi giờ) */
const CLEANUP_LOCK_TTL_MS = 30 * 60 * 1000;
/** Khóa chống gọi AI trùng (CS-72) giữ tối đa bấy nhiêu ms — dài hơn thời gian gọi AI lâu nhất */
const SUGGEST_LOCK_TTL_MS = 3 * 60 * 1000;
/** Yêu cầu trùng chờ kết quả của lần gọi đang chạy, kiểm tra lại mỗi bấy nhiêu ms */
const SUGGEST_WAIT_STEP_MS = 1000;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const dateOnly = (date: Date | null) =>
  date?.toISOString().slice(0, 10) ?? null;
const safeHtml = (value: string) =>
  sanitizeRichHtml(
    `<p>${value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`,
  );

@Injectable()
export class TeachingPlanService implements OnModuleInit {
  private readonly logger = new Logger(TeachingPlanService.name);
  private readonly aiJobs: AiJobRunner;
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
    // CS-72: khóa chống gọi AI trùng dùng chung giữa các tiến trình (Redis; không có Redis thì trong bộ nhớ)
    private readonly locks: RedisLockService,
    // NC-D1: chạy gợi ý như việc nền; tùy chọn để kiểm thử dựng tay không phải truyền
    @Optional() aiJobs?: AiJobRunner,
    // NC-A8: xác nhận tệp đã tải thẳng lên kho lưu trữ (UploadsModule toàn cục)
    @Optional() private readonly fileUploads?: FileUploads,
  ) {
    this.aiJobs = aiJobs ?? new AiJobRunner(undefined, locks, cache);
  }

  onModuleInit() {
    this.aiJobs.register<SuggestJobPayload>(TEACHING_PLAN_SUGGEST_JOB, (payload, ctx) =>
      this.suggest(BigInt(payload.userId), BigInt(payload.courseId), payload.input, payload.refresh, ctx),
    );
  }

  /** NC-A4: chạy nhiều máy chủ thì mỗi giờ chỉ một instance dọn tệp chờ (instance khác thấy khóa thì bỏ qua) */
  @Cron('0 * * * *', { waitForCompletion: true })
  async cleanupStagedFiles() {
    await this.locks.runExclusive('teaching-plan:staged-cleanup', CLEANUP_LOCK_TTL_MS, () => this.cleanupStagedFilesNow());
  }

  private async cleanupStagedFilesNow() {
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

  /** Kiểm tra đầu vào + quyền + trạng thái khóa học — dùng cả trước khi xếp hàng lẫn trong việc nền */
  private async suggestionContext(userId: bigint, courseId: bigint, raw: unknown) {
    const input = validateSuggestionInput(raw);
    const course = await this.course(userId, courseId);
    if (course.status !== CourseStatus.ACTIVE)
      throw new BadRequestException(
        'Chỉ lập lộ trình mới cho khóa đang hoạt động',
      );
    if (await this.prisma.teachingPlan.findUnique({ where: { courseId } }))
      throw new ConflictException('Khóa học đã có lộ trình gốc');
    return input;
  }

  /**
   * NC-D1: kiểm tra đầu vào, quyền, AI đang bật và hạn mức rồi xếp gợi ý vào hàng đợi `ai` → `{ jobId }`.
   * Cùng giáo viên gửi lại đúng nội dung khi lần trước còn chạy (bấm hai lần / hai thẻ / hai máy chủ) → nhận lại
   * mã việc đang chạy, không gọi AI lần nữa.
   */
  async requestSuggest(userId: bigint, courseId: bigint, raw: unknown, refresh = false): Promise<AiJobEnqueued> {
    const input = await this.suggestionContext(userId, courseId, raw);
    try {
      await this.ai.preflight({ userId, input, operation: teachingPlanOperation(input), source: { courseId: String(courseId) } });
    } catch (error) {
      throw this.inputTooLong(error);
    }
    return this.aiJobs.enqueue<SuggestJobPayload>({
      type: TEACHING_PLAN_SUGGEST_JOB,
      userId,
      payload: { userId: String(userId), courseId: String(courseId), input, refresh },
      lock: {
        key: `teaching-plan-suggest:${userId}:${courseId}:${hash(input)}`,
        mode: 'join',
        busyMessage: 'Đang tạo gợi ý kế hoạch cho yêu cầu trước của bạn. Vui lòng chờ hoàn tất.',
      },
    });
  }

  private inputTooLong(error: unknown) {
    if (error instanceof AiException && error.code === 'AI_INPUT_INVALID') {
      return new BadRequestException(
        'Nội dung gửi AI quá dài. Hãy rút gọn đề cương (hoặc mục tiêu, nội dung chính) rồi thử lại.',
      );
    }
    return error;
  }

  /**
   * Thân việc nền gợi ý kế hoạch (chạy trong hàng đợi; kiểm thử gọi trực tiếp). Kết quả có đúng hình dạng `data`
   * của phản hồi đồng bộ trước đây: `{ input, proposal, requestId, proposalToken }`.
   */
  async suggest(
    userId: bigint,
    courseId: bigint,
    raw: unknown,
    refresh = false,
    ctx?: JobContext,
  ) {
    const input = await this.suggestionContext(userId, courseId, raw);
    await reportAiProgress(ctx, 10);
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
    let fromCall = false;
    if (!result) {
      const callAi = () =>
        this.ai.generateStructured({ userId, input, operation, source: { courseId: String(courseId) } });
      try {
        if (refresh || provider === 'disabled') {
          result = await callAi();
          fromCall = true;
        } else {
          // CS-72: khóa Redis thay cho Map trong bộ nhớ — bấm hai lần / hai thẻ / hai tiến trình chỉ gọi AI một lần;
          // yêu cầu đến sau chờ lần gọi đang chạy xong rồi dùng chung kết quả (đã lưu vào bộ đệm).
          result = await this.suggestOnce(key, async () => {
            const value = await callAi();
            const proposal = Array.isArray(value.data) ? validatePlanModules(value.data, input, false) : null;
            if (proposal) {
              await this.cache.set(key, { requestId: value.requestId, data: proposal }, SUGGESTION_TTL_MS);
            }
            return value;
          });
          fromCall = true;
        }
      } catch (error) {
        throw this.inputTooLong(error);
      }
    }
    await reportAiProgress(ctx, 90);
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
    if (fromCall && refresh && provider !== 'disabled') {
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

  /**
   * Chạy `call` dưới khóa `key` (CS-72). Khóa đang bị giữ (cùng yêu cầu đang gọi AI ở thẻ / tiến trình khác)
   * → chờ, đọc kết quả mà lần gọi kia lưu vào bộ đệm; lần kia lỗi / hết hạn khóa thì tự lấy khóa và gọi lại.
   */
  private async suggestOnce(
    key: string,
    call: () => Promise<{ requestId: string; data: unknown }>,
  ): Promise<{ requestId: string; data: unknown }> {
    const lockKey = `${key}:lock`;
    const deadline = Date.now() + SUGGEST_LOCK_TTL_MS;
    while (Date.now() < deadline) {
      const token = await this.locks.tryAcquire(lockKey, SUGGEST_LOCK_TTL_MS);
      if (token) {
        try {
          return await call();
        } finally {
          await this.locks.release(lockKey, token);
        }
      }
      await sleep(SUGGEST_WAIT_STEP_MS);
      const shared = await this.cache.get<{ requestId: string; data: TeachingPlanModule[] }>(key);
      if (shared) return shared;
    }
    throw new ConflictException('Đang có một yêu cầu gợi ý kế hoạch giống hệt chạy quá lâu. Vui lòng thử lại sau.');
  }

  /**
   * Đưa tệp vào vùng chờ của một mục kế hoạch: multipart (`files`, tải qua máy chủ) và/hoặc `uploadIds` của tệp đã
   * tải thẳng lên kho lưu trữ qua `POST /uploads/sign` (NC-A8, purpose `teaching-plan-source`).
   * Tệp tải thẳng được xác nhận TRONG giao dịch: lỗi thì tệp vẫn PENDING và tác vụ dọn tệp mồ côi xử lý.
   */
  async stageFile(
    userId: bigint,
    courseId: bigint,
    clientKey: string,
    files: Express.Multer.File[],
    uploadIds: string[] = [],
  ) {
    const course = await this.course(userId, courseId);
    await assertCourseWritable(this.prisma, courseId, { creating: true });
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(clientKey))
      throw new BadRequestException('Mã mục không hợp lệ');
    if (await this.prisma.teachingPlan.findUnique({ where: { courseId } }))
      throw new ConflictException('Khóa học đã có kế hoạch');
    const incoming = (files?.length ?? 0) + uploadIds.length;
    if (!incoming || incoming > 20)
      throw new BadRequestException('Chọn từ 1 đến 20 tệp mỗi lần tải');
    if (uploadIds.length && !this.fileUploads)
      throw new ConflictException('Chưa hỗ trợ tải tệp trực tiếp lên kho lưu trữ');
    const prepared = files?.length
      ? await this.uploads.prepareLessonFiles(
          files,
          `classroom-hub/teaching-plan/${course.id}/${userId}`,
        )
      : [];
    try {
      return await this.prisma.$transaction(async (tx) => {
        const uploaded = prepared.map((file) => ({
          storageKey: file.storageKey,
          fileName: file.fileName,
          fileSizeBytes: BigInt(file.size),
          mimeType: file.mimeType,
        }));
        for (const uploadId of uploadIds) {
          const file = await this.fileUploads!.consume(uploadId, userId, 'teaching-plan-source', tx);
          uploaded.push({
            storageKey: file.storageKey,
            fileName: file.fileName,
            fileSizeBytes: file.fileSizeBytes,
            mimeType: file.mimeType,
          });
        }
        const result = [];
        for (const file of uploaded) {
          const resource = await tx.teachingPlanFile.create({
            data: {
              courseId,
              userId,
              clientKey,
              fileName: file.fileName,
              storageKey: file.storageKey,
              fileSizeBytes: file.fileSizeBytes,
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
      // Chỉ xóa tệp vừa tải qua máy chủ; tệp tải thẳng còn PENDING do tác vụ dọn tệp mồ côi xử lý
      if (prepared.length) await this.cloudinary.destroyMany(prepared.map((f) => f.storageKey));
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
                    // CS-73: mục để nháp được thiếu nội dung / tệp / URL — giáo viên điền sau, công bố khi đủ
                    { allowIncomplete: item.status === 'DRAFT' },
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
            // Outbox (NC-A3): thông báo ghi trong cùng giao dịch → chỉ tồn tại khi kế hoạch được áp dụng thật.
            // Lần phát lại (cùng mã áp dụng) trả về sớm ở trên nên không gửi lại thông báo cho học viên.
            await this.notifyPublished(plan, tx);
            return { plan, replayed: false };
          },
          { timeout: 60_000 },
        );
        await this.afterCommit(result.plan);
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

  /**
   * Sau khi giao dịch commit: các hàm tạo nội dung nhận `tx` nên hoãn việc làm mới bộ đệm → làm mới bộ đệm nội dung
   * khóa học và sổ điểm (bài tập / đề có điểm vừa thêm cột điểm). Lỗi bộ đệm chỉ ghi log, không làm hỏng thao tác.
   * Áp dụng lại (phát lại) cũng làm mới — vô hại.
   */
  private async afterCommit(plan: TeachingPlan) {
    try {
      await this.learning.invalidateCourseCache(plan.courseId);
    } catch {
      this.logger.warn(`TEACHING_PLAN_CACHE_FAILED planId=${plan.id}`);
    }
    await bumpGradebook(this.cache, plan.courseId);
  }

  /**
   * CS-33: áp dụng kế hoạch đăng nhiều mục cùng lúc → MỘT thông báo gộp "Giáo viên vừa đăng N nội dung mới"
   * thay cho mỗi mục một thông báo. Chỉ một mục thì dùng thông báo thường của mục đó.
   * Chạy TRONG giao dịch áp dụng (outbox) — đọc bằng `tx` để thấy các mục vừa tạo.
   */
  private async notifyPublished(plan: TeachingPlan, tx: Prisma.TransactionClient) {
    const mappings = (plan.createdMappings as unknown as Mapping[]).filter((m) => m.published);
    const ids = (kind: Mapping['kind']) => mappings.filter((m) => m.kind === kind).map((m) => BigInt(m.id));
    if (!mappings.length) return;
    // Tuần tự: client giao dịch là một kết nối
    const lessons = await tx.lesson.findMany({
      where: {
        id: { in: ids('LESSON') }, module: { courseId: plan.courseId, ...ACTIVE },
        status: 'PUBLISHED', type: { not: 'LABEL' }, ...ACTIVE,
      },
      include: { module: { select: { title: true } } },
    });
    const assignments = await tx.assignment.findMany({
      where: { id: { in: ids('ASSIGNMENT') }, courseId: plan.courseId, status: 'PUBLISHED', ...ACTIVE },
    });
    const total = lessons.length + assignments.length;
    if (total === 0) return;
    if (total === 1) {
      const message = lessons.length
        ? NotificationMessages.lessonPublished({ ...lessons[0], moduleTitle: lessons[0].module.title })
        : NotificationMessages.assignmentPublished(assignments[0]);
      await this.notifications.notifyCourseStudents(plan.courseId, message, tx);
      return;
    }
    const parts = [
      lessons.length ? `${lessons.length} học liệu` : '',
      assignments.length ? `${assignments.length} bài tập` : '',
    ].filter(Boolean);
    const titles = [...lessons, ...assignments].map((x) => x.title);
    await this.notifications.notifyCourseStudents(plan.courseId, {
      eventKey: buildNotificationEventKey(`teaching-plan:applied:${plan.id}`),
      type: assignments.length ? NotificationType.ASSIGNMENT_NEW : NotificationType.LESSON_NEW,
      title: `Giáo viên vừa đăng ${total} nội dung mới`,
      message: `${parts.join(' và ')}: ${titles.slice(0, 3).join(', ')}${titles.length > 3 ? '…' : ''}`,
      targetType: NotificationTarget.COURSE,
      targetId: plan.courseId,
    }, tx);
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
    // NC-A5: mục đã vào thùng rác (hoặc nằm trong chủ đề đã vào thùng rác) coi như không còn (`exists: false`)
    const [modules, lessons, assignments, quizzes] = await Promise.all([
      this.prisma.module.findMany({
        where: { courseId, id: { in: ids('MODULE') }, ...ACTIVE },
        select: { id: true },
      }),
      this.prisma.lesson.findMany({
        where: { module: { courseId, ...ACTIVE }, id: { in: ids('LESSON') }, ...ACTIVE },
        select: { id: true },
      }),
      this.prisma.assignment.findMany({
        where: { courseId, id: { in: ids('ASSIGNMENT') }, ...ACTIVE, module: ACTIVE },
        select: { id: true },
      }),
      this.prisma.quiz.findMany({
        where: { courseId, id: { in: ids('QUIZ') }, ...ACTIVE, module: ACTIVE },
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
