import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import type { JobContext } from '../../../common/jobs/job-queue.js';
import { AiJobRunner, reportAiProgress, type AiJobEnqueued } from '../../ai/ai-job.helper.js';
import { PrismaService } from '../../../database/prisma.service.js';
import { RedisLockService } from '../../../common/redis/redis-lock.service.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { AiDraftStatus, CourseStatus, LessonType, UserRole } from '../../../generated/prisma/enums.js';
import { AiService } from '../../ai/ai.service.js';
import { htmlToPlainText } from '../../learning-content/utils/html-sanitizer.js';
import { CloudinaryService } from '../../resource/cloudinary.service.js';
import { extname } from 'node:path';
import { downloadLimited, extractFileText, SOURCE_FILE_MAX_BYTES, SourceFileError, sourceFileKind } from './lesson-file-text.js';
import { QuestionBankService } from '../question-bank.service.js';
import type { AcceptAiQuestionDto, GenerateAiQuestionsDto } from './ai-question.dto.js';
import { generateQuestionsOperation, generationBatches, questionKey, type GeneratedQuestion } from './generate-questions.operation.js';
import { AiException } from '../../ai/ai.errors.js';

/** Bài học quá ngắn thì không đủ ý để hỏi — từ chối trước khi gọi AI */
export const LESSON_MIN_CHARS = 200;
/** Phần nội dung bài học gửi cho AI (đủ cho một bài dài, nằm trong giới hạn đầu vào của mô-đun AI) */
const LESSON_MAX_CHARS = 12_000;
/** Số tệp của một bài học được thử đọc lần lượt cho tới khi có tệp đủ văn bản */
const SOURCE_FILES_TRIED = 3;
/** Thời gian tối đa để trích văn bản từ một tệp */
const EXTRACT_TIMEOUT_MS = 15_000;
/** Số câu đã có gửi kèm cho AI làm danh sách "đừng lặp lại" (giữ đầu vào trong giới hạn của mô-đun AI) */
const EXISTING_FOR_AI = 20;
/** NC-D1: loại việc nền sinh câu hỏi trên hàng đợi `ai` */
export const GENERATE_QUESTIONS_JOB = 'ai.generate-questions';
type GenerateJobPayload = { userId: string; lessonId: string; count: number; mode: GenerateAiQuestionsDto['mode'] };

type DraftChoice = { content: string; isCorrect: boolean };

/** Câu báo kết quả một lần sinh cho giáo viên */
export function generationMessage(created: number, discarded: number, partialReason: string | null): string {
  const head = discarded
    ? `Đã sinh ${created} câu hỏi chờ duyệt (bỏ ${discarded} câu không hợp lệ hoặc trùng)`
    : `Đã sinh ${created} câu hỏi chờ duyệt`;
  if (partialReason === 'QUOTA_EXCEEDED') return `${head}. Bạn đã dùng hết lượt AI hôm nay nên chưa soạn đủ số câu yêu cầu.`;
  if (partialReason === 'RATE_LIMITED') return `${head}. Bạn đã dùng hết lượt AI trong phút này nên chưa soạn đủ số câu yêu cầu.`;
  if (partialReason) return `${head}. AI đang bận nên chưa soạn đủ số câu yêu cầu.`;
  return head;
}

const DRAFT_SELECT = {
  id: true,
  lessonId: true,
  questionType: true,
  content: true,
  choices: true,
  explanation: true,
  status: true,
  edited: true,
  questionId: true,
  createdAt: true,
  reviewedAt: true,
  lesson: {
    select: {
      id: true,
      title: true,
      module: {
        select: {
          course: { select: { id: true, courseCode: true, name: true } },
          // Mục tiêu của chủ đề chứa bài nguồn — giáo viên chọn mục tiêu mà câu hỏi đo lường
          learningObjectives: { orderBy: { orderIndex: 'asc' }, select: { id: true, content: true, bloomLevel: true } },
        },
      },
    },
  },
} satisfies Prisma.AiQuestionDraftSelect;

type DraftRow = Prisma.AiQuestionDraftGetPayload<{ select: typeof DRAFT_SELECT }>;

function formatDraft(row: DraftRow) {
  const course = row.lesson.module.course;
  return {
    id: row.id.toString(),
    status: row.status,
    edited: row.edited,
    questionType: row.questionType,
    content: row.content,
    choices: row.choices as DraftChoice[],
    explanation: row.explanation,
    questionId: row.questionId?.toString() ?? null,
    createdAt: row.createdAt,
    reviewedAt: row.reviewedAt,
    lesson: { id: row.lesson.id.toString(), title: row.lesson.title },
    course: { id: course.id.toString(), courseCode: course.courseCode, name: course.name },
    objectives: row.lesson.module.learningObjectives.map((o) => ({ id: o.id.toString(), content: o.content, bloomLevel: o.bloomLevel })),
  };
}

/**
 * Sinh câu hỏi trắc nghiệm từ bài học bằng AI (CH-157).
 * Luồng: giáo viên chọn bài dạng trang → AI sinh → câu hợp lệ lưu ở trạng thái chờ duyệt → giáo viên
 * chấp nhận (có thể sửa) hoặc bỏ. Chỉ câu được chấp nhận mới vào ngân hàng, kèm giải thích và bài nguồn.
 */
@Injectable()
export class AiQuestionService implements OnModuleInit {
  private readonly logger = new Logger(AiQuestionService.name);
  /** NC-D1: chạy lần sinh như việc nền; giữ khóa "giáo viên đang có một lần sinh chạy dở" suốt thời gian việc chạy */
  private readonly aiJobs: AiJobRunner;

  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(AiService) private readonly ai: AiService,
    @Inject(QuestionBankService) private readonly bank: QuestionBankService,
    @Inject(CloudinaryService) private readonly cloudinary: CloudinaryService,
    // Tùy chọn để unit test cũ không phải truyền; thiếu thì dùng khóa trong bộ nhớ
    @Optional() @Inject(RedisLockService) locks?: RedisLockService,
    @Optional() @Inject(AiJobRunner) aiJobs?: AiJobRunner,
  ) {
    this.aiJobs = aiJobs ?? new AiJobRunner(undefined, locks ?? new RedisLockService());
  }

  onModuleInit() {
    this.aiJobs.register<GenerateJobPayload>(GENERATE_QUESTIONS_JOB, (payload, ctx) =>
      this.generate(BigInt(payload.userId), BigInt(payload.lessonId), { count: payload.count, mode: payload.mode }, ctx),
    );
  }

  /** Bài học phải thuộc khóa học do chính giáo viên này phụ trách (quản trị viên không sinh câu hỏi) */
  private async ownedLesson(userId: bigint, lessonId: bigint) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      select: {
        id: true,
        title: true,
        type: true,
        content: true,
        module: { select: { course: { select: { id: true, ownerId: true, status: true } } } },
        // Tệp của bài học dạng tệp / thư mục — nguồn văn bản khi bài không phải dạng trang
        resources: {
          where: { parentType: 'LESSON' },
          orderBy: { createdAt: 'asc' },
          select: { fileName: true, storageKey: true, mimeType: true, fileSizeBytes: true },
        },
      },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');
    if (lesson.module.course.ownerId !== userId) {
      throw new ForbiddenException('Bạn chỉ sinh câu hỏi được từ bài học trong khóa học mình phụ trách');
    }
    // Khóa đã lưu trữ là chỉ đọc — giao diện đã ẩn nút, máy chủ vẫn phải tự chặn
    if (lesson.module.course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Khóa học đã lưu trữ nên không thể sinh câu hỏi mới');
    }
    return lesson;
  }

  /**
   * Văn bản nguồn của bài học: nội dung bài dạng trang, hoặc văn bản đọc từ tệp đầu tiên đọc được
   * (PDF có lớp văn bản, Word .docx, tệp văn bản) của bài dạng tệp / thư mục.
   */
  private async lessonText(lesson: Awaited<ReturnType<AiQuestionService['ownedLesson']>>): Promise<string> {
    const source = this.sourcePlan(lesson);
    if (source.text !== undefined) return source.text;
    let failure: BadRequestException | undefined;
    for (const file of source.candidates) {
      try {
        return await this.fileText(lesson.id, file);
      } catch (error) {
        if (!(error instanceof BadRequestException)) throw error;
        // Tệp này không dùng được (scan, hỏng, đã gỡ…) → thử tệp kế tiếp; báo lỗi của tệp đầu tiên nếu không tệp nào dùng được
        failure ??= error;
      }
    }
    throw failure!;
  }

  /**
   * Phần kiểm tra nguồn không cần tải tệp: bài dạng trang đủ dài, bài dạng tệp có tệp đọc được và không quá lớn.
   * Chạy trước khi xếp hàng (NC-D1) để lỗi đầu vào vẫn trả 400 ngay; việc tải / đọc tệp nằm trong việc nền.
   */
  private sourcePlan(lesson: Awaited<ReturnType<AiQuestionService['ownedLesson']>>) {
    if (lesson.type === LessonType.PAGE) {
      const text = htmlToPlainText(lesson.content);
      if (text.length < LESSON_MIN_CHARS) {
        throw new BadRequestException(
          `Bài học quá ngắn để sinh câu hỏi (cần ít nhất ${LESSON_MIN_CHARS} ký tự nội dung, hiện có ${text.length}).`,
        );
      }
      return { text, candidates: [] };
    }
    if (lesson.type !== LessonType.FILE && lesson.type !== LessonType.FOLDER) {
      throw new BadRequestException('Chỉ sinh câu hỏi được từ bài học dạng trang hoặc bài có tệp PDF, Word, văn bản');
    }

    const readable = lesson.resources.flatMap((resource) => {
      const kind = sourceFileKind(resource.fileName, resource.mimeType);
      return kind ? [{ ...resource, kind }] : [];
    });
    if (!readable.length) throw new BadRequestException('Bài học này chưa có tệp PDF, Word (.docx) hoặc văn bản để AI đọc');
    // Cùng quy tắc với giao diện: bỏ qua tệp quá lớn, thử lần lượt các tệp còn lại (tối đa 3 tệp)
    const candidates = readable.filter((file) => file.fileSizeBytes <= BigInt(SOURCE_FILE_MAX_BYTES)).slice(0, SOURCE_FILES_TRIED);
    if (!candidates.length) {
      throw new BadRequestException(`Tệp “${readable[0].fileName}” lớn hơn 10 MB nên chưa thể dùng để sinh câu hỏi`);
    }
    return { text: undefined, candidates };
  }

  /** Tải và đọc văn bản của một tệp bài học; ném BadRequestException kèm lý do cụ thể nếu tệp không dùng được */
  private async fileText(
    lessonId: bigint,
    file: { fileName: string; storageKey: string; kind: ReturnType<typeof sourceFileKind> & string },
  ): Promise<string> {
    const lesson = { id: lessonId };
    const tooLarge = `Tệp “${file.fileName}” lớn hơn 10 MB nên chưa thể dùng để sinh câu hỏi`;
    let data: Uint8Array;
    try {
      // Ký URL giống luồng tải tệp của hệ thống: tệp không phải dạng raw cần kèm định dạng mới tải được
      const { url } = this.cloudinary.generateSignedUrl(file.storageKey, {
        expiresInSeconds: 120,
        isDownload: true,
        format: extname(file.fileName).slice(1),
      });
      data = await downloadLimited(url);
    } catch (error) {
      const code = error instanceof SourceFileError ? error.code : 'DOWNLOAD_FAILED';
      if (code === 'TOO_LARGE') throw new BadRequestException(tooLarge);
      if (code === 'NOT_FOUND') {
        // Tình huống do dữ liệu (tệp đã bị gỡ / dữ liệu mẫu không có tệp thật), không phải sự cố máy chủ
        this.logger.log(`LESSON_FILE_MISSING lessonId=${lesson.id}`);
        throw new BadRequestException(`Tệp “${file.fileName}” không còn trong kho lưu trữ. Hãy tải lại tệp cho bài học rồi thử lại.`);
      }
      const status = error instanceof SourceFileError && error.httpStatus ? ` httpStatus=${error.httpStatus}` : '';
      this.logger.warn(`LESSON_FILE_DOWNLOAD_FAILED lessonId=${lesson.id}${status}`);
      throw new BadRequestException(`Chưa tải được tệp “${file.fileName}” từ kho lưu trữ. Vui lòng thử lại sau ít phút.`);
    }

    let text: string;
    let timer: NodeJS.Timeout | undefined;
    try {
      // Giới hạn thời gian đọc tệp: tài liệu dị dạng không được giữ yêu cầu treo vô hạn
      text = await Promise.race([
        extractFileText(data, file.kind, LESSON_MAX_CHARS),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'ExtractTimeout' })), EXTRACT_TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      // Tệp hỏng, có mật khẩu hoặc sai định dạng so với phần mở rộng
      this.logger.warn(`LESSON_FILE_UNREADABLE lessonId=${lesson.id} kind=${file.kind} reason=${(error as Error)?.name ?? 'unknown'}`);
      throw new BadRequestException(`Không đọc được nội dung tệp “${file.fileName}” (tệp có thể bị hỏng hoặc đặt mật khẩu). Hãy dùng tệp khác.`);
    } finally {
      clearTimeout(timer);
    }
    if (text.length < LESSON_MIN_CHARS) {
      throw new BadRequestException(
        `Tệp “${file.fileName}” không có đủ văn bản để sinh câu hỏi. Tệp scan dạng ảnh chưa được hỗ trợ.`,
      );
    }
    return text;
  }

  /**
   * NC-D1: kiểm tra quyền, nguồn bài học và hạn mức AI rồi xếp lần sinh vào hàng đợi `ai` → `{ jobId }`.
   * Mỗi giáo viên chỉ có một lần sinh chờ / chạy tại một thời điểm (khóa Redis giữ tới khi việc xong): bấm liên tiếp
   * không tải / đọc tệp và gọi AI chồng nhau, kể cả khi chạy nhiều máy chủ.
   */
  async requestGenerate(userId: bigint, lessonId: bigint, dto: GenerateAiQuestionsDto): Promise<AiJobEnqueued> {
    const lesson = await this.ownedLesson(userId, lessonId);
    this.sourcePlan(lesson);
    const firstBatch = generationBatches(dto.count)[0];
    // Đầu vào thật (văn bản đọc từ tệp) chỉ có trong việc nền → ở đây chỉ kiểm tra AI đang bật và còn lượt trong ngày
    await this.ai.preflight(
      {
        userId,
        operation: generateQuestionsOperation(dto.mode, firstBatch),
        source: { courseId: lesson.module.course.id.toString(), lessonId: lessonId.toString() },
        input: undefined as never,
      },
      { validateInput: false },
    );
    return this.aiJobs.enqueue<GenerateJobPayload>({
      type: GENERATE_QUESTIONS_JOB,
      userId,
      payload: { userId: userId.toString(), lessonId: lessonId.toString(), count: dto.count, mode: dto.mode },
      lock: {
        key: `ai-question-generate:${userId}`,
        mode: 'reject',
        busyMessage: 'Đang sinh câu hỏi cho yêu cầu trước của bạn. Vui lòng chờ hoàn tất.',
      },
    });
  }

  /**
   * Thân việc nền sinh câu hỏi (chạy trong hàng đợi; kiểm thử gọi trực tiếp). Kiểm tra lại quyền vì dữ liệu có thể
   * đổi trong lúc việc chờ. Kết quả có đúng hình dạng `data` của phản hồi đồng bộ trước đây.
   */
  async generate(userId: bigint, lessonId: bigint, dto: GenerateAiQuestionsDto, ctx?: JobContext) {
    const lesson = await this.ownedLesson(userId, lessonId);
    const text = await this.lessonText(lesson);
    await reportAiProgress(ctx, 15);

    // Tránh lặp lại câu đã có từ chính bài này — kể cả câu giáo viên vừa bỏ (không sinh lại thứ đã bị loại).
    // Câu trong ngân hàng và câu đang chờ duyệt đứng trước khi phải cắt bớt danh sách gửi cho AI.
    const [accepted, earlier] = await Promise.all([
      this.prisma.questionBank.findMany({
        where: { ownerId: userId, sourceLessonId: lessonId, status: 'ACTIVE' },
        orderBy: { createdAt: 'desc' },
        take: 100,
        select: { content: true },
      }),
      this.prisma.aiQuestionDraft.findMany({
        where: { ownerId: userId, lessonId },
        orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
        take: 200,
        select: { content: true, status: true },
      }),
    ]);
    const known = [
      ...accepted,
      ...earlier.filter((d) => d.status !== AiDraftStatus.REJECTED),
      ...earlier.filter((d) => d.status === AiDraftStatus.REJECTED),
    ].map((q) => q.content);
    // Toàn bộ dùng để lọc trùng sau khi AI trả lời; chỉ một phần (gọn) được gửi kèm làm danh sách "đừng lặp lại"
    const knownKeys = new Set(known.map(questionKey));
    const existing = [...new Set(known)].slice(0, EXISTING_FOR_AI);

    // Yêu cầu nhiều câu được chia thành các lượt ≤ 10 câu chạy song song (một lượt lớn không kịp hạn chót của AI).
    // Hai lượt được dặn ưu tiên hai nửa khác nhau của bài để ít hỏi trùng ý; phần trùng còn lại được lọc bên dưới.
    const batches = generationBatches(dto.count);
    let finished = 0;
    const settled = await Promise.allSettled(
      batches.map((count, index) =>
        this.ai.generateStructured({
          userId,
          operation: generateQuestionsOperation(dto.mode, count),
          source: { courseId: lesson.module.course.id.toString(), lessonId: lessonId.toString() },
          input: {
            lessonTitle: lesson.title,
            content: text.slice(0, LESSON_MAX_CHARS),
            count,
            mode: dto.mode,
            existing: existing.map((content) => content.slice(0, 200)),
            ...(batches.length > 1 ? { focus: index === 0 ? ('FIRST_HALF' as const) : ('SECOND_HALF' as const) } : {}),
          },
        }).finally(() => reportAiProgress(ctx, 15 + (75 * ++finished) / batches.length)),
      ),
    );
    const done = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    const rejected = settled.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
    const limitOf = (code: 'AI_RATE_LIMITED' | 'AI_QUOTA_EXCEEDED') =>
      rejected.find((reason): reason is AiException => reason instanceof AiException && reason.code === code);
    const quotaExceeded = limitOf('AI_QUOTA_EXCEEDED');
    const rateLimited = limitOf('AI_RATE_LIMITED');
    if (!done.length) {
      // Mọi lượt đều lỗi → báo lỗi có ích nhất cho giáo viên (hết lượt dùng AI đứng trước lỗi chung)
      throw quotaExceeded ?? rateLimited ?? rejected[0];
    }

    let discarded = 0;
    const fresh: Array<GeneratedQuestion & { requestId: string }> = [];
    for (const { data, requestId } of done) {
      discarded += data.discarded;
      for (const question of data.questions) {
        const key = questionKey(question.content);
        // Trùng câu đã có từ trước hoặc trùng giữa các lượt
        if (knownKeys.has(key)) {
          discarded++;
          continue;
        }
        knownKeys.add(key);
        fresh.push({ ...question, requestId });
      }
    }

    const drafts = await this.prisma.$transaction(
      fresh.map((q) =>
        this.prisma.aiQuestionDraft.create({
          data: {
            ownerId: userId,
            lessonId,
            aiRequestId: BigInt(q.requestId),
            questionType: q.questionType,
            content: q.content,
            choices: q.choices,
            explanation: q.explanation,
          },
          select: DRAFT_SELECT,
        }),
      ),
    );
    const partial = done.length < batches.length;
    // QUOTA_EXCEEDED (NC-D4): hết lượt AI trong ngày; RATE_LIMITED: hết lượt trong phút
    const partialReason = partial
      ? (quotaExceeded ? ('QUOTA_EXCEEDED' as const) : rateLimited ? ('RATE_LIMITED' as const) : ('UNAVAILABLE' as const))
      : null;
    return {
      drafts: drafts.map(formatDraft),
      requested: dto.count,
      // Câu bị loại: sai cấu trúc (lọc trong thao tác AI) + trùng câu đã có / trùng giữa các lượt
      discarded,
      // Có lượt gọi AI không thành công → giáo viên nhận ít câu hơn số đã yêu cầu; nêu đúng lý do
      partial,
      partialReason,
      // Câu thông báo trước đây nằm ở `message` của phản hồi đồng bộ — nay đi kèm kết quả việc nền (NC-D1)
      message: generationMessage(drafts.length, discarded, partialReason),
    };
  }

  async list(userId: bigint, status: AiDraftStatus = AiDraftStatus.PENDING) {
    const rows = await this.prisma.aiQuestionDraft.findMany({
      where: { ownerId: userId, status },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 200,
      select: DRAFT_SELECT,
    });
    return rows.map(formatDraft);
  }

  private async pendingDraft(userId: bigint, draftId: bigint, db: Prisma.TransactionClient = this.prisma) {
    const draft = await db.aiQuestionDraft.findUnique({
      where: { id: draftId },
      select: { id: true, ownerId: true, lessonId: true, status: true, content: true, choices: true, explanation: true, questionType: true },
    });
    if (!draft || draft.ownerId !== userId) throw new NotFoundException('Không tìm thấy câu hỏi chờ duyệt');
    if (draft.status !== AiDraftStatus.PENDING) throw new ConflictException('Câu hỏi này đã được duyệt trước đó');
    return draft;
  }

  async accept(userId: bigint, role: UserRole, draftId: bigint, dto: AcceptAiQuestionDto) {
    if (role !== UserRole.TEACHER) throw new ForbiddenException('Chỉ giáo viên duyệt câu hỏi');
    return this.prisma.$transaction(async (tx) => {
      const draft = await this.pendingDraft(userId, draftId, tx);
      const original = draft.choices as DraftChoice[];
      const edited =
        dto.content.trim() !== draft.content ||
        dto.questionType !== draft.questionType ||
        (dto.explanation ?? '').trim() !== draft.explanation ||
        dto.choices.length !== original.length ||
        dto.choices.some((c, i) => c.content.trim() !== original[i]?.content || c.isCorrect !== original[i]?.isCorrect);

      // Mục tiêu phải thuộc đúng chủ đề chứa bài nguồn của câu hỏi
      let objectiveId: bigint | null = null;
      if (dto.objectiveId) {
        const objective = await tx.learningObjective.findFirst({
          where: { id: BigInt(dto.objectiveId), module: { lessons: { some: { id: draft.lessonId } } } },
          select: { id: true },
        });
        if (!objective) throw new BadRequestException('Mục tiêu học tập không thuộc chủ đề của bài học nguồn');
        objectiveId = objective.id;
      }

      // Kiểm tra lựa chọn / bộ câu hỏi theo đúng quy tắc của ngân hàng câu hỏi
      const question = await this.bank.create(userId, dto, { sourceLessonId: draft.lessonId, objectiveId }, tx);

      // Chuyển trạng thái có điều kiện: hai lần bấm "Chấp nhận" cùng lúc chỉ tạo một câu hỏi
      const changed = await tx.aiQuestionDraft.updateMany({
        where: { id: draftId, ownerId: userId, status: AiDraftStatus.PENDING },
        data: { status: AiDraftStatus.ACCEPTED, edited, questionId: BigInt(question.id), reviewedAt: new Date() },
      });
      if (changed.count !== 1) throw new ConflictException('Câu hỏi này đã được duyệt trước đó');
      return { question, edited };
    });
  }

  async reject(userId: bigint, draftId: bigint) {
    await this.pendingDraft(userId, draftId);
    const changed = await this.prisma.aiQuestionDraft.updateMany({
      where: { id: draftId, ownerId: userId, status: AiDraftStatus.PENDING },
      data: { status: AiDraftStatus.REJECTED, reviewedAt: new Date() },
    });
    if (changed.count !== 1) throw new ConflictException('Câu hỏi này đã được duyệt trước đó');
    return { id: draftId.toString(), status: AiDraftStatus.REJECTED };
  }
}
