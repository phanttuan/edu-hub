import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { APP_TIME_ZONE } from '../../common/constants/time-zone.js';
import { PrismaService } from '../../database/prisma.service.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { assertCourseWritable } from '../../common/utils/course-writable.js';
import { ACTIVE, TRASHED, TRASH_RETENTION_DAYS, trashPurgeCutoff } from '../../common/soft-delete.js';
import { CloudinaryService } from '../resource/cloudinary.service.js';
import { LearningContentService } from '../learning-content/learning-content.service.js';
import { nextModuleItemOrder } from '../learning-content/utils/module-order.js';
import { extractContentImageIds } from '../learning-content/utils/content-images.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { bumpGradebook } from '../gradebook/gradebook-cache.js';

export const TRASH_TYPES = ['module', 'lesson', 'assignment', 'quiz'] as const;
export type TrashType = (typeof TRASH_TYPES)[number];

/** Mã hành động nhật ký kiểm toán của thùng rác (NC-A5) */
export const TrashAuditAction = {
  RESTORED: AuditAction.CONTENT_RESTORED,
  PURGED: AuditAction.CONTENT_PURGED,
} as const;

const ENTITY_TYPE: Record<TrashType, string> = {
  module: 'Module',
  lesson: 'Lesson',
  assignment: 'Assignment',
  quiz: 'Quiz',
};

const TYPE_LABEL: Record<TrashType, string> = {
  module: 'Chủ đề',
  lesson: 'Học liệu',
  assignment: 'Bài tập',
  quiz: 'Đề kiểm tra',
};

/** Số mục mỗi loại xử lý trong một lượt dọn định kỳ — lượt sau dọn tiếp phần còn lại */
const PURGE_BATCH = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface TrashItem {
  type: TrashType;
  id: string;
  title: string;
  moduleId: string | null;
  moduleTitle: string | null;
  /** Chủ đề chứa mục này cũng đang ở thùng rác → phải khôi phục chủ đề trước */
  moduleTrashed: boolean;
  deletedAt: Date;
  deletedBy: { id: string; fullName: string } | null;
  /** Thời điểm tác vụ dọn thùng rác sẽ xóa hẳn (nếu không còn dữ liệu học tập) */
  purgeAt: Date;
  /** Chỉ với chủ đề: số mục bị xóa cùng lúc, sẽ được khôi phục cùng chủ đề */
  contents?: { lessons: number; assignments: number; quizzes: number };
}

export function parseTrashType(value: string): TrashType {
  if (!(TRASH_TYPES as readonly string[]).includes(value)) {
    throw new BadRequestException('Loại mục không hợp lệ (module, lesson, assignment hoặc quiz)');
  }
  return value as TrashType;
}

const sameTime = (a: Date | null, b: Date | null) => !!a && !!b && a.getTime() === b.getTime();

/**
 * Thùng rác của khóa học (NC-A5): liệt kê, khôi phục, xóa vĩnh viễn chủ đề / học liệu / bài tập / đề kiểm tra đã
 * xóa mềm, và tác vụ hằng ngày xóa hẳn mục quá TRASH_RETENTION_DAYS ngày. Mục còn bài nộp, lượt làm, điểm hoặc
 * lịch sử điểm KHÔNG BAO GIỜ bị xóa hẳn (dữ liệu điểm là tài sản không được mất) — giữ lại trong thùng rác.
 */
@Injectable()
export class CourseTrashService {
  private readonly logger = new Logger(CourseTrashService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    private readonly learning: LearningContentService,
    @Optional() private readonly audit?: AuditLogService,
    @Optional() private readonly locks?: RedisLockService,
    // Bài tập / đề là cột của sổ điểm → khôi phục / xóa hẳn thì làm mới đệm sổ điểm
    @Optional() private readonly cache?: CacheService,
  ) {}

  // ===========================================================================
  // DANH SÁCH
  // ===========================================================================

  async list(courseId: bigint): Promise<TrashItem[]> {
    const moduleSelect = { id: true, title: true, deletedAt: true } as const;
    const [modules, lessons, assignments, quizzes] = await Promise.all([
      this.prisma.module.findMany({
        where: { courseId, ...TRASHED },
        select: { id: true, title: true, deletedAt: true, deletedBy: true },
      }),
      this.prisma.lesson.findMany({
        where: { ...TRASHED, module: { courseId } },
        select: { id: true, title: true, deletedAt: true, deletedBy: true, module: { select: moduleSelect } },
      }),
      this.prisma.assignment.findMany({
        where: { courseId, ...TRASHED },
        select: { id: true, title: true, deletedAt: true, deletedBy: true, module: { select: moduleSelect } },
      }),
      this.prisma.quiz.findMany({
        where: { courseId, ...TRASHED },
        select: { id: true, title: true, deletedAt: true, deletedBy: true, module: { select: moduleSelect } },
      }),
    ]);

    const actorIds = [
      ...new Set([...modules, ...lessons, ...assignments, ...quizzes].flatMap((r) => (r.deletedBy ? [r.deletedBy.toString()] : []))),
    ].map(BigInt);
    const actors = actorIds.length
      ? await this.prisma.user.findMany({ where: { id: { in: actorIds } }, select: { id: true, fullName: true } })
      : [];
    const actorById = new Map(actors.map((u) => [u.id.toString(), { id: u.id.toString(), fullName: u.fullName }]));
    const actorOf = (id: bigint | null) => (id ? (actorById.get(id.toString()) ?? null) : null);
    const purgeAt = (deletedAt: Date) => new Date(deletedAt.getTime() + TRASH_RETENTION_DAYS * DAY_MS);

    const contents = new Map<string, { lessons: number; assignments: number; quizzes: number }>();
    const items: TrashItem[] = [];
    const children: Array<[TrashType, (typeof lessons)[number], keyof NonNullable<TrashItem['contents']>]> = [
      ...lessons.map((r) => ['lesson', r, 'lessons'] as [TrashType, typeof r, 'lessons']),
      ...assignments.map((r) => ['assignment', r, 'assignments'] as [TrashType, typeof r, 'assignments']),
      ...quizzes.map((r) => ['quiz', r, 'quizzes'] as [TrashType, typeof r, 'quizzes']),
    ];
    for (const [type, row, bucket] of children) {
      // Xóa cùng mốc với chủ đề → thuộc nhóm của chủ đề, khôi phục cùng chủ đề (không liệt kê riêng)
      if (sameTime(row.deletedAt, row.module.deletedAt)) {
        const key = row.module.id.toString();
        const c = contents.get(key) ?? { lessons: 0, assignments: 0, quizzes: 0 };
        c[bucket] += 1;
        contents.set(key, c);
        continue;
      }
      items.push({
        type,
        id: row.id.toString(),
        title: row.title,
        moduleId: row.module.id.toString(),
        moduleTitle: row.module.title,
        moduleTrashed: row.module.deletedAt !== null,
        deletedAt: row.deletedAt!,
        deletedBy: actorOf(row.deletedBy),
        purgeAt: purgeAt(row.deletedAt!),
      });
    }
    for (const m of modules) {
      items.push({
        type: 'module',
        id: m.id.toString(),
        title: m.title,
        moduleId: null,
        moduleTitle: null,
        moduleTrashed: false,
        deletedAt: m.deletedAt!,
        deletedBy: actorOf(m.deletedBy),
        purgeAt: purgeAt(m.deletedAt!),
        contents: contents.get(m.id.toString()) ?? { lessons: 0, assignments: 0, quizzes: 0 },
      });
    }
    return items.sort((a, b) => b.deletedAt.getTime() - a.deletedAt.getTime());
  }

  // ===========================================================================
  // KHÔI PHỤC
  // ===========================================================================

  /**
   * Khôi phục mục về vị trí CUỐI chủ đề / khóa học. Chủ đề kéo theo mọi mục bị xóa cùng mốc. Mục con mà chủ đề
   * cha còn trong thùng rác → 409, yêu cầu khôi phục chủ đề trước.
   */
  async restore(courseId: bigint, type: TrashType, id: bigint, actorId: bigint) {
    const title = await this.prisma.$transaction(async (tx) => {
      await assertCourseWritable(tx, courseId);
      if (type === 'module') return this.restoreModule(tx, courseId, id);
      const row = await this.findTrashedChild(tx, courseId, type, id);
      if (row.module.deletedAt) {
        throw new ConflictException(
          `Chủ đề "${row.module.title}" chứa mục này đang ở thùng rác. Hãy khôi phục chủ đề trước.`,
        );
      }
      const orderIndex = await nextModuleItemOrder(tx, row.module.id);
      const data = { deletedAt: null, deletedBy: null, orderIndex };
      const where = { id, ...TRASHED };
      const restored =
        type === 'lesson'
          ? await tx.lesson.updateMany({ where, data })
          : type === 'assignment'
            ? await tx.assignment.updateMany({ where, data })
            : await tx.quiz.updateMany({ where, data });
      if (restored.count === 0) throw this.notFound(type);
      return row.title;
    });

    await this.audit?.record({
      actorId,
      action: TrashAuditAction.RESTORED,
      entityType: ENTITY_TYPE[type],
      entityId: id,
      after: { courseId: courseId.toString(), title },
    });
    await this.learning.invalidateCourseCache(courseId);
    await bumpGradebook(this.cache, courseId);
    return { type, id: id.toString(), title };
  }

  private async restoreModule(tx: Prisma.TransactionClient, courseId: bigint, id: bigint) {
    const module = await tx.module.findFirst({
      where: { id, courseId, ...TRASHED },
      select: { id: true, title: true, deletedAt: true },
    });
    if (!module) throw this.notFound('module');
    const last = await tx.module.aggregate({ where: { courseId, ...ACTIVE }, _max: { orderIndex: true } });
    await tx.module.update({
      where: { id },
      data: { deletedAt: null, deletedBy: null, orderIndex: (last._max.orderIndex ?? 0) + 1 },
    });
    // Mục xóa cùng lúc với chủ đề giữ nguyên vị trí cũ trong chủ đề (chủ đề ở thùng rác nên không ai chen vào)
    const together = { moduleId: id, deletedAt: module.deletedAt };
    const back = { deletedAt: null, deletedBy: null };
    await tx.lesson.updateMany({ where: together, data: back });
    await tx.assignment.updateMany({ where: together, data: back });
    await tx.quiz.updateMany({ where: together, data: back });
    return module.title;
  }

  // ===========================================================================
  // XÓA VĨNH VIỄN
  // ===========================================================================

  /** Xóa vĩnh viễn ngay (giáo viên chủ khóa / quản trị viên). Còn dữ liệu học tập → 409. */
  async purge(courseId: bigint, type: TrashType, id: bigint, actorId: bigint) {
    await assertCourseWritable(this.prisma, courseId);
    await this.purgeItem(courseId, type, id, actorId);
    return { type, id: id.toString() };
  }

  /**
   * Xóa hẳn một mục đang ở thùng rác: kiểm tra dữ liệu học tập (bài nộp, lượt làm, điểm, lịch sử điểm) của mọi
   * bài tập / đề bị xóa theo, xóa trong giao dịch, rồi dọn tệp đính kèm và ảnh nội dung trên kho lưu trữ.
   */
  private async purgeItem(courseId: bigint, type: TrashType, id: bigint, actorId: bigint | null) {
    const target = await this.loadPurgeTarget(courseId, type, id);
    await this.assertNoLearningData(type, target.assignmentIds, target.quizIds);

    try {
      await this.prisma.$transaction(async (tx) => {
        const where = { id, ...TRASHED };
        const deleted =
          type === 'module'
            ? await tx.module.deleteMany({ where })
            : type === 'lesson'
              ? await tx.lesson.deleteMany({ where })
              : type === 'assignment'
                ? await tx.assignment.deleteMany({ where })
                : await tx.quiz.deleteMany({ where });
        if (deleted.count === 0) throw this.notFound(type);
        await this.audit?.recordIn(tx, {
          actorId,
          action: TrashAuditAction.PURGED,
          entityType: ENTITY_TYPE[type],
          entityId: id,
          before: { courseId: courseId.toString(), title: target.title, deletedAt: target.deletedAt.toISOString() },
        });
      });
    } catch (error) {
      // Dữ liệu học tập phát sinh giữa lúc kiểm tra và lúc xóa → khóa ngoại Restrict chặn
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new ConflictException(
          `${TYPE_LABEL[type]} vừa phát sinh dữ liệu học tập nên không thể xóa vĩnh viễn. Hãy tải lại trang.`,
        );
      }
      throw error;
    }

    await bumpGradebook(this.cache, courseId);
    await this.cloudinary.destroyMany(target.storageKeys);
    await this.learning.cleanupContentImages(courseId, target.imageIds);
  }

  /** Mục cần xóa + mọi bài tập / đề / tệp / ảnh sẽ mất theo (xóa chủ đề xóa dây chuyền mọi thứ bên trong) */
  private async loadPurgeTarget(courseId: bigint, type: TrashType, id: bigint) {
    if (type === 'module') {
      const module = await this.prisma.module.findFirst({
        where: { id, courseId, ...TRASHED },
        select: { title: true, deletedAt: true },
      });
      if (!module) throw this.notFound('module');
      const [lessons, assignments, quizzes, resources] = await Promise.all([
        this.prisma.lesson.findMany({ where: { moduleId: id }, select: { content: true, description: true } }),
        this.prisma.assignment.findMany({ where: { moduleId: id }, select: { id: true, description: true } }),
        this.prisma.quiz.findMany({ where: { moduleId: id }, select: { id: true, instructions: true } }),
        this.prisma.resource.findMany({ where: { lesson: { moduleId: id } }, select: { storageKey: true } }),
      ]);
      return {
        title: module.title,
        deletedAt: module.deletedAt!,
        assignmentIds: assignments.map((a) => a.id),
        quizIds: quizzes.map((q) => q.id),
        storageKeys: resources.map((r) => r.storageKey),
        imageIds: extractContentImageIds(
          ...lessons.flatMap((l) => [l.content, l.description]),
          ...assignments.map((a) => a.description),
          ...quizzes.map((q) => q.instructions),
        ),
      };
    }
    const row = await this.findTrashedChild(this.prisma, courseId, type, id);
    if (type === 'lesson') {
      const [lesson, resources] = await Promise.all([
        this.prisma.lesson.findUnique({ where: { id }, select: { content: true, description: true } }),
        this.prisma.resource.findMany({ where: { lessonId: id }, select: { storageKey: true } }),
      ]);
      return {
        title: row.title,
        deletedAt: row.deletedAt,
        assignmentIds: [],
        quizIds: [],
        storageKeys: resources.map((r) => r.storageKey),
        imageIds: extractContentImageIds(lesson?.content, lesson?.description),
      };
    }
    const text =
      type === 'assignment'
        ? (await this.prisma.assignment.findUnique({ where: { id }, select: { description: true } }))?.description
        : (await this.prisma.quiz.findUnique({ where: { id }, select: { instructions: true } }))?.instructions;
    return {
      title: row.title,
      deletedAt: row.deletedAt,
      assignmentIds: type === 'assignment' ? [id] : [],
      quizIds: type === 'quiz' ? [id] : [],
      storageKeys: [],
      imageIds: extractContentImageIds(text),
    };
  }

  /** Bài nộp, lượt làm, điểm, lịch sử điểm → không xóa hẳn (409 với thông điệp rõ ràng) */
  private async assertNoLearningData(type: TrashType, assignmentIds: bigint[], quizIds: bigint[]) {
    if (!assignmentIds.length && !quizIds.length) return;
    const gradeItem: Prisma.GradeItemWhereInput = {
      OR: [{ assignmentId: { in: assignmentIds } }, { quizId: { in: quizIds } }],
    };
    const [submissions, attempts, grades, histories] = await Promise.all([
      assignmentIds.length ? this.prisma.submission.count({ where: { assignmentId: { in: assignmentIds } } }) : 0,
      quizIds.length ? this.prisma.quizAttempt.count({ where: { quizId: { in: quizIds } } }) : 0,
      this.prisma.grade.count({ where: { gradeItem } }),
      this.prisma.gradeHistory.count({ where: { gradeItem } }),
    ]);
    if (submissions + attempts + grades + histories === 0) return;
    const parts = [
      submissions > 0 ? `${submissions} bài nộp` : null,
      attempts > 0 ? `${attempts} lượt làm bài` : null,
      grades > 0 ? `${grades} điểm` : null,
      grades === 0 && histories > 0 ? 'lịch sử điểm' : null,
    ].filter(Boolean);
    throw new ConflictException(
      `${TYPE_LABEL[type]} còn ${parts.join(', ')} của học viên nên không thể xóa vĩnh viễn. ` +
        'Dữ liệu học tập được giữ lại; bạn có thể khôi phục mục này hoặc để nó trong thùng rác.',
    );
  }

  private async findTrashedChild(
    db: Prisma.TransactionClient,
    courseId: bigint,
    type: Exclude<TrashType, 'module'>,
    id: bigint,
  ) {
    const select = {
      title: true,
      deletedAt: true,
      module: { select: { id: true, title: true, courseId: true, deletedAt: true } },
    } as const;
    const row =
      type === 'lesson'
        ? await db.lesson.findFirst({ where: { id, ...TRASHED, module: { courseId } }, select })
        : type === 'assignment'
          ? await db.assignment.findFirst({ where: { id, courseId, ...TRASHED }, select })
          : await db.quiz.findFirst({ where: { id, courseId, ...TRASHED }, select });
    if (!row || !row.deletedAt) throw this.notFound(type);
    return { ...row, deletedAt: row.deletedAt };
  }

  private notFound(type: TrashType) {
    return new NotFoundException(`${TYPE_LABEL[type]} không có trong thùng rác của khóa học này`);
  }

  // ===========================================================================
  // DỌN THÙNG RÁC ĐỊNH KỲ
  // ===========================================================================

  /** Hằng ngày 04:15: xóa hẳn mục quá TRASH_RETENTION_DAYS ngày; chỉ một máy chủ chạy mỗi lượt (NC-A4) */
  @Cron('15 4 * * *', { waitForCompletion: true, timeZone: APP_TIME_ZONE }) // giờ Việt Nam, không theo giờ máy chủ
  async purgeExpired() {
    if (this.locks) {
      await this.locks.runExclusive('course-trash:purge', 60 * 60 * 1000, () => this.runPurge());
      return;
    }
    await this.runPurge();
  }

  /**
   * Một lượt dọn: duyệt theo lô (con trỏ theo id — mục bị giữ lại không chặn các mục phía sau).
   * Trả số mục đã xóa hẳn và số mục giữ lại vì còn dữ liệu học tập.
   */
  async runPurge(now = new Date()) {
    const expired = { deletedAt: { lt: trashPurgeCutoff(now) } };
    const result = { purged: 0, kept: 0 };
    // Chủ đề trước: xóa chủ đề xóa luôn mục bên trong, các loại sau không phải xử lý lại
    const loaders: Array<[TrashType, (after: bigint) => Promise<{ id: bigint; courseId: bigint }[]>]> = [
      ['module', (after) => this.prisma.module.findMany({
        where: { ...expired, id: { gt: after } }, select: { id: true, courseId: true }, orderBy: { id: 'asc' }, take: PURGE_BATCH,
      })],
      ['lesson', async (after) => (await this.prisma.lesson.findMany({
        where: { ...expired, id: { gt: after } },
        select: { id: true, module: { select: { courseId: true } } },
        orderBy: { id: 'asc' },
        take: PURGE_BATCH,
      })).map((l) => ({ id: l.id, courseId: l.module.courseId }))],
      ['assignment', (after) => this.prisma.assignment.findMany({
        where: { ...expired, id: { gt: after } }, select: { id: true, courseId: true }, orderBy: { id: 'asc' }, take: PURGE_BATCH,
      })],
      ['quiz', (after) => this.prisma.quiz.findMany({
        where: { ...expired, id: { gt: after } }, select: { id: true, courseId: true }, orderBy: { id: 'asc' }, take: PURGE_BATCH,
      })],
    ];
    for (const [type, load] of loaders) {
      let after = 0n;
      for (;;) {
        const batch = await load(after);
        for (const row of batch) await this.purgeQuietly(row.courseId, type, row.id, result);
        if (batch.length < PURGE_BATCH) break;
        after = batch[batch.length - 1].id;
      }
    }

    if (result.purged || result.kept) {
      this.logger.log(
        `Dọn thùng rác: đã xóa hẳn ${result.purged} mục, giữ lại ${result.kept} mục còn dữ liệu học tập`,
      );
    }
    return result;
  }

  private async purgeQuietly(courseId: bigint, type: TrashType, id: bigint, result: { purged: number; kept: number }) {
    try {
      await this.purgeItem(courseId, type, id, null);
      result.purged += 1;
    } catch (err) {
      // Mục đã bị xóa theo chủ đề trong cùng lượt → bỏ qua
      if (err instanceof NotFoundException) return;
      result.kept += 1;
      if (err instanceof ConflictException) {
        // Mục còn dữ liệu học tập nằm lại thùng rác vô thời hạn → mỗi lượt đều gặp lại, chỉ ghi mức debug
        this.logger.debug(`Giữ ${ENTITY_TYPE[type]}#${id} trong thùng rác: ${err.message}`);
      } else {
        this.logger.error(`Không dọn được ${ENTITY_TYPE[type]}#${id}: ${(err as Error).message}`);
      }
    }
  }
}
