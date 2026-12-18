import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  Logger,
  Optional,
} from '@nestjs/common';
import { NotificationService } from '../notification/notification.service.js';
import { NotificationMessages } from '../notification/notification-messages.js';
import { PrismaService } from '../../database/prisma.service.js';
import {
  UserRole,
  LessonStatus,
  LessonType,
  EnrollmentStatus,
  ActivityStatus,
  AttemptStatus,
  ResourceParent,
} from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CloudinaryService } from '../resource/cloudinary.service.js';
import { MAX_FILES_PER_FOLDER, ResourceUploadService } from '../resource/resource-upload.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { buildLessonFields } from './utils/lesson-fields.js';
import { CONTENT_IMAGE_PREFIX, difference, extractContentImageIds } from './utils/content-images.js';
import { CreateModuleDto } from './dto/create-module.dto.js';
import { UpdateModuleDto } from './dto/update-module.dto.js';
import { CreateLessonDto } from './dto/create-lesson.dto.js';
import { UpdateLessonDto } from './dto/update-lesson.dto.js';
import type { ContentVisibilityDto } from './dto/content-visibility.dto.js';
import {
  DEFAULT_MODULE_TITLE,
  HIDDEN_MODULE_LESSON_MESSAGE,
  LISTED_ACTIVITY,
  MODULE_VISIBILITY_SELECT,
  courseCacheNamespace,
  isModuleOpenToStudents,
} from './learning-content.constants.js';
import { nextModuleItemOrder } from './utils/module-order.js';
import { assertCourseStatusWritable } from '../../common/utils/course-writable.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import { Cron } from '@nestjs/schedule';
import { APP_TIME_ZONE } from '../../common/constants/time-zone.js';
import { RedisLockService } from '../../common/redis/redis-lock.service.js';
import { ACTIVE, trashedOrderIndex } from '../../common/soft-delete.js';
import { FileUploads } from '../../common/files/file-uploads.js';
import { NotificationTarget } from '../notification/notification.constants.js';
import { bumpGradebook } from '../gradebook/gradebook-cache.js';

/** Cây nội dung khóa học được đệm bấy nhiêu ms; mọi thao tác ghi liên quan đều tăng phiên bản đệm nên có thể để dài */
const COURSE_CONTENT_CACHE_TTL_MS = 60_000;

/**
 * Trường tệp đính kèm trả cho client — không kèm `storageKey` (đường dẫn Cloudinary nội bộ).
 * Xem / tải tệp luôn đi qua /resources/:id/preview|download để ký URL có hạn.
 */
const LESSON_RESOURCE_SELECT = {
  id: true,
  parentType: true,
  lessonId: true,
  fileName: true,
  fileSizeBytes: true,
  mimeType: true,
  createdAt: true,
} satisfies Prisma.ResourceSelect;

/** Bảng có cột order_index được sắp xếp bằng kéo thả (tên bảng thật trong Postgres) */
type OrderedTable = 'modules' | 'lessons' | 'assignments' | 'quizzes';

/** Hoạt động học viên thấy được (đã công bố hoặc đã đóng) — tính vào tiến độ (CS-26) */
const VISIBLE_ACTIVITY = [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED];
/** Lượt làm đề đã nộp (đang làm dở chưa tính là "đã làm") */
const FINISHED_ATTEMPT = [AttemptStatus.SUBMITTED, AttemptStatus.GRADED];

/** Bài FILE / FOLDER phải có ít nhất 1 tệp mới công bố được (CS-23) */
const NEEDS_FILES: LessonType[] = [LessonType.FILE, LessonType.FOLDER];

/** Độ dời tạm khi đánh số lại order_index — lớn hơn mọi vị trí thật, vẫn trong phạm vi int4 */
const REORDER_TEMP_OFFSET = 1_000_000_000;

/** Ảnh nội dung tải lên mà sau bấy nhiêu ms vẫn không bài nào dùng (vd. hủy soạn thảo) thì bị dọn (CS-29) */
const ORPHAN_IMAGE_GRACE_MS = 24 * 60 * 60 * 1000;

/**
 * Quản lý nội dung học tập theo mô hình Course (Môn học) → Module → Lesson.
 * Việc tạo / sửa / đổi trạng thái Course do CourseModule đảm nhiệm.
 */
@Injectable()
export class LearningContentService {
  private readonly logger = new Logger(LearningContentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    // Tùy chọn để unit test (new LearningContentService(prisma, cloudinary)) không phải truyền thêm
    @Optional() private readonly notifications?: NotificationService,
    // Đệm cây nội dung khóa học (truy vấn lồng nặng nhất, mọi trang trong khóa học đều gọi); tùy chọn cho unit test cũ
    @Optional() private readonly cache?: CacheService,
    // Nhật ký xóa chủ đề / bài học (CS-47)
    @Optional() private readonly audit?: AuditLogService,
    @Optional() private readonly uploads?: ResourceUploadService,
    // Khóa phân tán cho tác vụ định kỳ khi chạy nhiều máy chủ (NC-A4)
    @Optional() private readonly locks?: RedisLockService,
    // Tệp tải thẳng lên kho lưu trữ (NC-A8) — BE-INFRA cung cấp toàn cục
    @Optional() private readonly fileUploads?: FileUploads,
  ) {}

  /**
   * Báo cho học viên khi học liệu được xuất bản lần đầu (ẩn rồi xuất bản lại không báo lần nữa).
   * Bỏ qua "Văn bản và phương tiện" (LABEL): chỉ là khối chữ / hình nằm ngay trên trang khóa học,
   * không có trang riêng để mở nên báo chỉ gây nhiễu.
   * NC-A3: gọi trong giao dịch công bố (`tx`) → thông báo nằm trong outbox, chắc chắn được phát khi công bố thành công.
   */
  private async notifyLessonPublished(
    courseId: bigint,
    lesson: { id: bigint; type: LessonType; title: string; description: string | null; moduleId: bigint },
    tx: Prisma.TransactionClient,
  ) {
    if (!this.notifications || lesson.type === LessonType.LABEL) return;
    await this.notifications.notifyCourseStudents(courseId, await this.lessonNotification(lesson, tx), tx);
  }

  private async lessonNotification(
    lesson: {
      id: bigint;
      type: LessonType;
      title: string;
      description: string | null;
      moduleId: bigint;
    },
    db: Prisma.TransactionClient = this.prisma,
  ) {
    const module = await db.module.findUnique({
      where: { id: lesson.moduleId },
      select: { title: true },
    });
    return NotificationMessages.lessonPublished({ ...lesson, moduleTitle: module?.title });
  }

  // =========================================================================
  // HELPER PERMISSION CHECKS
  // =========================================================================

  /**
   * Quyền ghi nội dung: chủ khóa học (admin bỏ qua kiểm tra chủ) + quy tắc ghi thống nhất theo trạng thái
   * khóa học (CS-21): ARCHIVED chỉ đọc; CLOSED (đã kết thúc) không tạo chủ đề / bài học mới (`creating`).
   */
  private async verifyCourseTeacherAccess(
    courseId: bigint,
    userId: bigint,
    role: UserRole,
    db: Prisma.TransactionClient = this.prisma,
    options: { creating?: boolean } = {},
  ) {
    const course = await db.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true, status: true },
    });
    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }
    // Admin bỏ qua kiểm tra chủ sở hữu, nhưng vẫn phải tôn trọng trạng thái lưu trữ (chỉ đọc)
    if (role !== UserRole.ADMIN && course.ownerId !== userId) {
      throw new ForbiddenException('Bạn không phải giáo viên phụ trách khóa học này');
    }
    assertCourseStatusWritable(course.status, options);
  }

  /**
   * Xóa trên Cloudinary các ảnh nội dung không còn bài nào dùng.
   * Gọi SAU khi đã lưu / xóa trong DB; kiểm tra lại toàn bộ bài vì cùng một ảnh có thể được dán sang bài khác.
   * Cố ý KHÔNG lọc mục trong thùng rác (NC-A5): mục đó còn khôi phục được nên ảnh của nó phải được giữ.
   */
  async cleanupContentImages(courseId: bigint, candidates: Iterable<string>) {
    // Chỉ dọn ảnh nằm trong thư mục của CHÍNH khóa học này: URL ảnh của khóa học khác dán vào bài học
    // (ai cũng dán được) không được phép kéo theo việc xóa ảnh gốc của khóa học đó.
    // Ảnh tải thẳng lên kho (NC-A8) nằm ở thư mục của người tải `content-images/u<ownerId>/` → chỉ dọn ảnh của
    // chính chủ khóa học này.
    const ownPrefix = `${CONTENT_IMAGE_PREFIX}${courseId}/`;
    const list = [...candidates];
    const ownerPrefix = list.some((id) => /^u\d+\//.test(id.slice(CONTENT_IMAGE_PREFIX.length)))
      ? await this.prisma.course
          .findUnique({ where: { id: courseId }, select: { ownerId: true } })
          .then((c) => (c ? `${CONTENT_IMAGE_PREFIX}u${c.ownerId}/` : null))
      : null;
    const ids = list.filter((id) => id.startsWith(ownPrefix) || (ownerPrefix !== null && id.startsWith(ownerPrefix)));
    await this.destroyUnusedImages(ids);
  }

  /** Xóa trên kho các ảnh (trong danh sách) không còn được dùng ở bất kỳ đâu */
  private async destroyUnusedImages(ids: string[]) {
    if (!ids.length) return;

    // Giữ ảnh còn được dùng ở BẤT KỲ đâu: bài học, thông báo, mô tả bài tập, hướng dẫn đề, nhận xét điểm,
    // câu hỏi / đáp án trong ngân hàng (cùng một ảnh hay được dán sang nơi khác).
    const anyOf = <K extends string>(field: K) => ids.map((id) => ({ [field]: { contains: id } }) as Record<K, { contains: string }>);
    const [lessons, announcements, assignments, quizzes, grades, questions, choices] = await Promise.all([
      this.prisma.lesson.findMany({
        where: { OR: [...anyOf('content'), ...anyOf('description')] },
        select: { content: true, description: true },
      }),
      this.prisma.announcement.findMany({ where: { OR: anyOf('content') }, select: { content: true } }),
      this.prisma.assignment.findMany({ where: { OR: anyOf('description') }, select: { description: true } }),
      this.prisma.quiz.findMany({ where: { OR: anyOf('instructions') }, select: { instructions: true } }),
      this.prisma.grade.findMany({ where: { OR: anyOf('feedback') }, select: { feedback: true } }),
      this.prisma.questionBank.findMany({ where: { OR: anyOf('content') }, select: { content: true } }),
      this.prisma.questionChoice.findMany({ where: { OR: anyOf('content') }, select: { content: true } }),
    ]);
    const haystack = [
      ...lessons.flatMap((l) => [l.content, l.description]),
      ...announcements.map((a) => a.content),
      ...assignments.map((a) => a.description),
      ...quizzes.map((q) => q.instructions),
      ...grades.map((g) => g.feedback),
      ...questions.map((q) => q.content),
      ...choices.map((c) => c.content),
    ]
      .filter((text): text is string => !!text)
      .join('\n');
    await this.cloudinary.destroyContentImages(ids.filter((id) => !haystack.includes(id)));
  }

  /**
   * Gán order_index 1..n cho các dòng theo thứ tự `ids` (hoặc theo `positions` nếu truyền) bằng 2 câu UPDATE:
   * dời tạm lên vùng rất lớn để không đụng ràng buộc unique (module_id/course_id, order_index) rồi gán vị trí mới
   * bằng `CASE id WHEN ... END` — thay cho 2n lệnh UPDATE tuần tự. Không dời sang số âm: vùng âm là chỗ của mục
   * trong thùng rác (`trashedOrderIndex`, NC-A5), dời sang đó có thể trùng.
   */
  private async bulkSetOrderIndex(
    tx: Prisma.TransactionClient,
    table: OrderedTable,
    ids: bigint[],
    positions?: number[],
  ) {
    if (!ids.length) return;
    const tableSql = Prisma.raw(table);
    const idList = Prisma.join(ids);
    const cases = ids.map((id, i) => Prisma.sql`WHEN ${id}::bigint THEN ${positions?.[i] ?? i + 1}::int`);
    await tx.$executeRaw`UPDATE ${tableSql} SET order_index = order_index + ${REORDER_TEMP_OFFSET}::int WHERE id IN (${idList})`;
    await tx.$executeRaw`UPDATE ${tableSql} SET order_index = CASE id ${Prisma.join(cases, ' ')} END WHERE id IN (${idList})`;
  }

  private async verifyCourseMemberOrTeacherAccess(courseId: bigint, userId: bigint, role: UserRole) {
    if (role === UserRole.ADMIN) return;
    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: { ownerId: true },
    });
    if (!course) {
      throw new NotFoundException('Khóa học không tồn tại');
    }
    if (role === UserRole.TEACHER) {
      if (course.ownerId !== userId) {
        throw new ForbiddenException('Bạn không có quyền truy cập khóa học này');
      }
      return;
    }
    // Student
    const enrollment = await this.prisma.enrollment.findUnique({
      where: {
        uk_enrollments_course_student: {
          courseId,
          studentId: userId,
        },
      },
    });
    if (!enrollment || enrollment.status !== EnrollmentStatus.ACTIVE) {
      throw new ForbiddenException('Bạn không phải thành viên hoạt động của khóa học này');
    }
  }

  // =========================================================================
  // 0. TIẾN ĐỘ TỔNG HỢP CÁC LỚP CỦA HỌC VIÊN
  // =========================================================================

  /**
   * Tiến độ của mọi khóa học viên đang học (ghi danh ACTIVE) — dùng cho trang "Khóa học" của học viên.
   * Số truy vấn cố định bất kể số khóa (thay cho gọi /courses/:id/content từng khóa — N+1).
   * CS-26: tiến độ = bài học đã hoàn thành + bài tập đã nộp + đề kiểm tra đã làm, trên tổng số mục học viên thấy.
   */
  async getMyCourseProgress(studentId: bigint) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId, status: EnrollmentStatus.ACTIVE },
      orderBy: { joinedAt: 'desc' },
      select: {
        course: {
          select: {
            id: true,
            name: true,
            description: true,
            status: true,
            updatedAt: true,
            owner: { select: { id: true, fullName: true, avatarUrl: true } },
            _count: { select: { modules: { where: { hiddenFromCourse: false, ...ACTIVE } } } },
          },
        },
      },
    });
    const courses = enrollments.map((e) => e.course);
    if (!courses.length) return [];

    const progress = await this.studentProgressByCourse(
      courses.map((c) => c.id),
      studentId,
    );

    return courses.map(({ _count, ...course }) => {
      const p = progress.get(course.id) ?? emptyProgress();
      return {
        ...course,
        moduleCount: _count.modules,
        ...progressSummary(p),
      };
    });
  }

  /**
   * Đếm mục học viên phải hoàn thành và đã hoàn thành theo từng khóa học (CS-26):
   * bài học đã công bố (trừ "Văn bản và phương tiện"), bài tập và đề kiểm tra đã công bố / đã đóng.
   */
  private async studentProgressByCourse(courseIds: bigint[], studentId: bigint) {
    const trackableLesson = {
      status: LessonStatus.PUBLISHED,
      type: { not: LessonType.LABEL },
      ...ACTIVE,
      module: { courseId: { in: courseIds }, hiddenFromCourse: false, ...ACTIVE },
    } satisfies Prisma.LessonWhereInput;
    // LISTED_ACTIVITY đã loại mục trong thùng rác (NC-A5)
    const visibleActivity = { courseId: { in: courseIds }, ...LISTED_ACTIVITY, status: { in: VISIBLE_ACTIVITY } };

    // NC-A2: tổng số bài tập / đề đếm bằng groupBy thay vì tải mọi dòng rồi đếm
    const [lessons, completed, assignments, submitted, quizzes, attempted] = await Promise.all([
      this.prisma.lesson.findMany({ where: trackableLesson, select: { module: { select: { courseId: true } } } }),
      this.prisma.lessonProgress.findMany({
        where: { studentId, isCompleted: true, lesson: trackableLesson },
        select: { lesson: { select: { module: { select: { courseId: true } } } } },
      }),
      this.prisma.assignment.groupBy({ by: ['courseId'], where: visibleActivity, _count: { _all: true } }),
      this.prisma.submission.findMany({
        where: { studentId, assignment: visibleActivity },
        select: { assignment: { select: { courseId: true } } },
      }),
      this.prisma.quiz.groupBy({ by: ['courseId'], where: visibleActivity, _count: { _all: true } }),
      // Một đề làm nhiều lượt chỉ tính một lần
      this.prisma.quizAttempt.findMany({
        where: { studentId, status: { in: FINISHED_ATTEMPT }, quiz: visibleActivity },
        distinct: ['quizId'],
        select: { quiz: { select: { courseId: true } } },
      }),
    ]);

    const result = new Map<bigint, CourseProgress>();
    const bump = (courseId: bigint, key: keyof CourseProgress, by = 1) => {
      const p = result.get(courseId) ?? emptyProgress();
      p[key] += by;
      result.set(courseId, p);
    };
    lessons.forEach((l) => bump(l.module.courseId, 'lessonTotal'));
    completed.forEach((p) => bump(p.lesson.module.courseId, 'lessonDone'));
    assignments.forEach((x) => bump(x.courseId, 'assignmentTotal', x._count._all));
    submitted.forEach((s) => bump(s.assignment.courseId, 'assignmentDone'));
    quizzes.forEach((q) => bump(q.courseId, 'quizTotal', q._count._all));
    attempted.forEach((q) => bump(q.quiz.courseId, 'quizDone'));
    return result;
  }

  // =========================================================================
  // 1. COURSE CONTENT API (Môn học kèm Module / Lesson / tiến độ)
  // =========================================================================

  /**
   * Khóa con của cây nội dung trong không gian `course:<id>` — DÙNG CHUNG theo nhóm người xem (CS-29): học viên
   * chỉ thấy bài đã công bố, giáo viên / admin thấy cả bản nháp. Tiến độ riêng của học viên không nằm trong cây đệm.
   */
  static courseContentCacheSubKey(role: UserRole) {
    return `content:${role === UserRole.STUDENT ? 'STUDENT' : 'STAFF'}`;
  }

  /**
   * Nội dung khóa học đổi (topic / bài học / tài liệu / trạng thái) → tăng phiên bản đệm của khóa học (NC-A4):
   * mọi bản đệm cũ trên mọi máy chủ hết hiệu lực ngay, không cần quét khóa Redis.
   */
  async invalidateCourseCache(courseId: bigint): Promise<void> {
    await this.cache?.bumpVersion(courseCacheNamespace(courseId));
  }

  async getCourseContent(userId: bigint, role: UserRole, courseId: bigint) {
    // Luôn kiểm tra quyền trước (truy vấn nhẹ, có chỉ mục) — chỉ đệm phần cây nội dung nặng phía sau
    await this.verifyCourseMemberOrTeacherAccess(courseId, userId, role);

    const tree = this.cache
      ? await this.cache.wrapVersioned(
          courseCacheNamespace(courseId),
          LearningContentService.courseContentCacheSubKey(role),
          COURSE_CONTENT_CACHE_TTL_MS,
          () => this.loadCourseContent(role, courseId),
        )
      : await this.loadCourseContent(role, courseId);

    if (role !== UserRole.STUDENT) {
      return { ...tree, totalLessons: 0, completedLessons: 0, totalItems: 0, completedItems: 0, progressPercent: 0 };
    }

    // Tiến độ của riêng học viên: vài truy vấn nhỏ có chỉ mục, không đệm (đổi liên tục khi học viên học)
    const [progresses, summary] = await Promise.all([
      this.prisma.lessonProgress.findMany({
        where: { studentId: userId, isCompleted: true, lesson: { ...ACTIVE, module: { courseId } } },
        select: { lessonId: true, completedAt: true },
      }),
      this.studentProgressByCourse([courseId], userId),
    ]);
    const doneAt = new Map(progresses.map((p) => [p.lessonId.toString(), p.completedAt]));
    const { courseCode: _courseCode, ...studentTree } = tree;
    return {
      ...studentTree,
      modules: tree.modules.map((m) => ({
        ...m,
        lessons: m.lessons.map((l) => ({
          ...l,
          isCompleted: doneAt.has(l.id.toString()),
          completedAt: doneAt.get(l.id.toString()) ?? null,
        })),
      })),
      ...progressSummary(summary.get(courseId) ?? emptyProgress()),
    };
  }

  /** Cây nội dung dùng chung (không phụ thuộc người xem trong cùng nhóm) — chỉ tiêu đề, mô tả, tệp; không kèm HTML trang */
  private async loadCourseContent(role: UserRole, courseId: bigint) {
    const isStudent = role === UserRole.STUDENT;

    const course = await this.prisma.course.findUnique({
      where: { id: courseId },
      select: {
        id: true,
        ownerId: true,
        courseCode: true,
        name: true,
        description: true,
        status: true,
        joinEnabled: true,
        startDate: true,
        endDate: true,
        weekCount: true,
        createdAt: true,
        updatedAt: true,
        owner: {
          select: {
            id: true,
            fullName: true,
            email: true,
            avatarUrl: true,
          },
        },
        modules: {
          where: isStudent ? { hiddenFromCourse: false, ...ACTIVE } : ACTIVE,
          orderBy: { orderIndex: 'asc' },
          include: {
            // Mục tiêu học tập của chủ đề (CH-166) — hiển thị cho cả giáo viên và học viên
            learningObjectives: {
              orderBy: { orderIndex: 'asc' },
              select: { id: true, content: true, bloomLevel: true, orderIndex: true },
            },
            lessons: {
              where: isStudent ? { status: LessonStatus.PUBLISHED, ...ACTIVE } : ACTIVE,
              orderBy: { orderIndex: 'asc' },
              include: { resources: { select: LESSON_RESOURCE_SELECT } },
            },
          },
        },
      },
    });

    if (!course) throw new NotFoundException('Khóa học không tồn tại');

    const formattedModules = course.modules.map((m) => {
      // CS-29: HTML của trang (PAGE) chỉ trả ở /lessons/:id; trên trang khóa học chỉ "Văn bản và phương tiện"
      // (LABEL) hiển thị nội dung tại chỗ nên giữ lại
      const lessons = m.lessons.map((l) => ({
        ...l,
        content: l.type === LessonType.LABEL ? l.content : '',
        isCompleted: false,
        completedAt: null as Date | null,
      }));
      return { ...m, lessons, lessonCount: lessons.length };
    });

    return {
      ...course,
      modules: formattedModules,
      startDate: course.startDate?.toISOString().slice(0, 10) ?? null,
      endDate: course.endDate?.toISOString().slice(0, 10) ?? null,
      moduleCount: formattedModules.length,
    };
  }

  /**
   * Dọn ảnh nội dung mồ côi (CS-29): ảnh chèn vào trình soạn thảo rồi hủy soạn / xóa khỏi nội dung mà không
   * bài nào dùng. Chạy hằng ngày, chỉ xét ảnh tải lên quá 24 giờ (bài đang soạn dở chưa lưu vẫn an toàn).
   */
  @Cron('30 3 * * *', { waitForCompletion: true, timeZone: APP_TIME_ZONE }) // giờ Việt Nam, không theo giờ máy chủ
  async cleanupOrphanContentImages() {
    // NC-A4: nhiều máy chủ cùng lịch → chỉ một máy chạy mỗi lượt (không cấu hình khóa thì chạy thẳng)
    if (this.locks) {
      await this.locks.runExclusive('content-images:orphan-cleanup', 60 * 60 * 1000, () => this.runOrphanImageCleanup());
      return;
    }
    await this.runOrphanImageCleanup();
  }

  private async runOrphanImageCleanup() {
    try {
      const ids = await this.cloudinary.listContentImages(
        CONTENT_IMAGE_PREFIX,
        new Date(Date.now() - ORPHAN_IMAGE_GRACE_MS),
      );
      // Thư mục theo khóa học (`<courseId>/`, tải qua máy chủ) hoặc theo người tải (`u<ownerId>/`, tải thẳng NC-A8):
      // đều chỉ xóa ảnh không còn nơi nào dùng (kiểm tra toàn hệ thống)
      const known = ids.filter((id) => /^u?\d+\//.test(id.slice(CONTENT_IMAGE_PREFIX.length)));
      // Kiểm tra theo lô để câu truy vấn "contains" không quá dài
      for (let i = 0; i < known.length; i += 50) {
        await this.destroyUnusedImages(known.slice(i, i + 50));
      }
    } catch (err) {
      this.logger.warn(`Dọn ảnh nội dung mồ côi thất bại: ${(err as Error).message}`);
    }
  }

  // =========================================================================
  // 2. MODULE APIS
  // =========================================================================

  async createModule(userId: bigint, role: UserRole, courseId: bigint, dto: CreateModuleDto, transaction?: Prisma.TransactionClient) {
    const db = transaction ?? this.prisma;
    await this.verifyCourseTeacherAccess(courseId, userId, role, db, { creating: true });

    const maxOrder = await db.module.findFirst({
      where: { courseId, ...ACTIVE },
      orderBy: { orderIndex: 'desc' },
      select: { orderIndex: true },
    });

    const nextOrder = (maxOrder?.orderIndex ?? 0) + 1;

    const created = await db.module.create({
      data: {
        courseId,
        title: dto.title.trim(),
        orderIndex: nextOrder,
      },
      include: {
        lessons: true,
      },
    });
    if (!transaction) await this.invalidateCourseCache(courseId);
    return created;
  }

  async updateModule(userId: bigint, role: UserRole, moduleId: bigint, dto: UpdateModuleDto) {
    const module = await this.prisma.module.findUnique({
      where: { id: moduleId, ...ACTIVE },
      select: { courseId: true, isDefault: true },
    });
    if (!module) throw new NotFoundException('Chủ đề không tồn tại');

    await this.verifyCourseTeacherAccess(module.courseId, userId, role);

    if (module.isDefault) {
      throw new BadRequestException(`Không thể đổi tên chủ đề mặc định "${DEFAULT_MODULE_TITLE}"`);
    }

    const updated = await this.prisma.module.update({
      where: { id: moduleId },
      data: {
        title: dto.title.trim(),
      },
    });
    await this.invalidateCourseCache(module.courseId);
    return updated;
  }

  async setVisibility(userId: bigint, courseId: bigint, id: bigint, dto: ContentVisibilityDto) {
    const data = { hiddenFromCourse: dto.hidden };
    await this.prisma.$transaction(async (tx) => {
      await this.verifyCourseTeacherAccess(courseId, userId, UserRole.TEACHER, tx);
      const where = { id, courseId, ...ACTIVE, ...(dto.hidden && { status: ActivityStatus.CLOSED }) };
      let updated;
      if (dto.kind === 'module') {
        updated = await tx.module.updateMany({
          where: { id, courseId, isDefault: false, ...ACTIVE, ...(dto.hidden && {
            assignments: { none: { status: ActivityStatus.PUBLISHED, ...ACTIVE } },
            quizzes: { none: { status: ActivityStatus.PUBLISHED, ...ACTIVE } },
          }) }, data,
        });
      } else if (dto.kind === 'assignment') {
        updated = await tx.assignment.updateMany({ where, data });
      } else {
        updated = await tx.quiz.updateMany({ where, data });
      }
      if (!updated.count) throw new ConflictException('Không thể đổi trạng thái hiển thị. Chỉ ẩn được bài đã đóng hoặc chủ đề thường không có hoạt động đang mở.');
      const entityType = dto.kind === 'module' ? 'Module' : dto.kind === 'assignment' ? 'Assignment' : 'Quiz';
      await this.audit?.recordIn(tx, {
        actorId: userId, action: AuditAction.CONTENT_VISIBILITY_CHANGED, entityType,
        entityId: id, after: { courseId: courseId.toString(), ...data },
      });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    await this.invalidateCourseCache(courseId);
    await bumpGradebook(this.cache, courseId);
    return { data };
  }

  /**
   * Xóa chủ đề = chuyển vào thùng rác (NC-A5): chủ đề cùng mọi học liệu, bài tập, đề kiểm tra còn hoạt động trong
   * đó nhận CÙNG một mốc `deletedAt` để khôi phục được cả nhóm. Bài nộp, lượt làm, điểm, tiến độ và tệp trên kho
   * lưu trữ đều giữ nguyên; chỉ tác vụ dọn thùng rác (sau TRASH_RETENTION_DAYS ngày) hoặc giáo viên xóa vĩnh viễn
   * mới xóa hẳn — và khi đó vẫn bị chặn nếu còn dữ liệu học tập.
   */
  async deleteModule(userId: bigint, role: UserRole, moduleId: bigint) {
    const module = await this.prisma.module.findUnique({
      where: { id: moduleId, ...ACTIVE },
      select: { courseId: true, isDefault: true, title: true },
    });
    if (!module) throw new NotFoundException('Chủ đề không tồn tại');

    await this.verifyCourseTeacherAccess(module.courseId, userId, role);

    if (module.isDefault) {
      throw new BadRequestException(`Không thể xóa chủ đề mặc định "${DEFAULT_MODULE_TITLE}"`);
    }

    const deletedAt = new Date();
    const trashed = { deletedAt, deletedBy: userId };
    const children = { moduleId, ...ACTIVE };
    const activities = await this.prisma.$transaction(async (tx) => {
      // Điều kiện ACTIVE trong lệnh cập nhật: hai lần bấm xóa đồng thời chỉ một lần có hiệu lực
      const moved = await tx.module.updateMany({
        where: { id: moduleId, ...ACTIVE },
        data: { ...trashed, orderIndex: trashedOrderIndex(moduleId) },
      });
      if (moved.count === 0) throw new NotFoundException('Chủ đề không tồn tại');
      const [assignments, quizzes] = [
        await tx.assignment.findMany({ where: children, select: { id: true } }),
        await tx.quiz.findMany({ where: children, select: { id: true } }),
      ];
      // Học liệu giữ nguyên orderIndex: chủ đề đã vào thùng rác nên không mục nào mới chen vào được vị trí đó
      const lessons = await tx.lesson.updateMany({ where: children, data: trashed });
      await tx.assignment.updateMany({ where: children, data: trashed });
      await tx.quiz.updateMany({ where: children, data: trashed });
      await this.audit?.recordIn(tx, {
        actorId: userId,
        action: AuditAction.MODULE_DELETED,
        entityType: 'Module',
        entityId: moduleId,
        before: { title: module.title, courseId: module.courseId.toString() },
        after: {
          trashedAt: deletedAt.toISOString(),
          lessons: lessons.count,
          assignments: assignments.length,
          quizzes: quizzes.length,
        },
      });
      return { assignments, quizzes };
    });
    await this.invalidateCourseCache(module.courseId);
    await bumpGradebook(this.cache, module.courseId);
    // Thông báo trỏ tới bài tập / đề đã vào thùng rác dẫn tới trang 404 → thu hồi (giống xóa từng hoạt động)
    await this.retractActivityNotifications(NotificationTarget.ASSIGNMENT, activities.assignments.map((a) => a.id));
    await this.retractActivityNotifications(NotificationTarget.QUIZ, activities.quizzes.map((q) => q.id));

    return { message: 'Đã chuyển chủ đề vào thùng rác' };
  }

  private async retractActivityNotifications(
    targetType: typeof NotificationTarget.ASSIGNMENT | typeof NotificationTarget.QUIZ,
    ids: bigint[],
  ) {
    if (!this.notifications) return;
    for (const targetId of ids) {
      try {
        await this.notifications.retract({ targetType, targetId });
      } catch (err) {
        this.logger.warn(`Không thu hồi được thông báo ${targetType}#${targetId}: ${(err as Error).message}`);
      }
    }
  }

  async reorderModules(userId: bigint, role: UserRole, courseId: bigint, moduleIds: (string | number)[]) {
    await this.verifyCourseTeacherAccess(courseId, userId, role);

    // Module mặc định luôn đứng đầu, bất kể thứ tự client gửi lên
    const defaultModule = await this.prisma.module.findFirst({
      where: { courseId, isDefault: true, ...ACTIVE },
      select: { id: true },
    });
    let parsedIds = moduleIds.map((id) => BigInt(id));
    if (defaultModule) {
      parsedIds = [defaultModule.id, ...parsedIds.filter((id) => id !== defaultModule.id)];
    }
    // Phải gửi đủ toàn bộ topic, không trùng: thiếu một topic thì đánh số lại sẽ đụng
    // unique (course_id, order_index) của topic còn lại → 500
    const [ownedCount, totalCount] = await Promise.all([
      this.prisma.module.count({ where: { id: { in: parsedIds }, courseId, ...ACTIVE } }),
      this.prisma.module.count({ where: { courseId, ...ACTIVE } }),
    ]);
    if (
      new Set(parsedIds).size !== parsedIds.length ||
      ownedCount !== parsedIds.length ||
      totalCount !== parsedIds.length
    ) {
      throw new BadRequestException('Danh sách chủ đề không hợp lệ hoặc không khớp với khóa học này');
    }

    await this.prisma.$transaction((tx) => this.bulkSetOrderIndex(tx, 'modules', parsedIds));
    await this.invalidateCourseCache(courseId);
    // Sổ điểm nhóm cột theo chủ đề → thứ tự chủ đề đổi thì làm mới đệm sổ điểm
    await bumpGradebook(this.cache, courseId);

    return { message: 'Đã cập nhật thứ tự chủ đề thành công' };
  }

  // =========================================================================
  // 3. LESSON APIS
  // =========================================================================

  /**
   * `options.allowIncomplete` (CS-73, chỉ cho bản nháp — dùng khi áp dụng kế hoạch giảng dạy): tạo bài nháp
   * chưa có nội dung / URL để giáo viên điền sau; công bố vẫn yêu cầu đủ nội dung.
   */
  async createLesson(
    userId: bigint,
    role: UserRole,
    moduleId: bigint,
    dto: CreateLessonDto,
    transaction?: Prisma.TransactionClient,
    options: { allowIncomplete?: boolean } = {},
  ) {
    const db = transaction ?? this.prisma;
    const module = await db.module.findUnique({
      where: { id: moduleId, ...ACTIVE },
      select: { courseId: true },
    });
    if (!module) throw new NotFoundException('Chủ đề không tồn tại');

    await this.verifyCourseTeacherAccess(module.courseId, userId, role, db, { creating: true });

    // Bài học, bài tập và đề kiểm tra trong một chủ đề dùng chung dãy orderIndex (CS-25)
    const nextOrder = await nextModuleItemOrder(db, moduleId);
    if (transaction && dto.status && dto.status !== LessonStatus.DRAFT) throw new BadRequestException('Chỉ tạo nháp trong transaction lộ trình');
    const initialStatus = dto.status ?? LessonStatus.DRAFT;
    // CS-23: bài Tệp / Thư mục lúc tạo chưa có tệp → không công bố ngay được (tải tệp rồi mới công bố)
    if (initialStatus === LessonStatus.PUBLISHED && NEEDS_FILES.includes(dto.type)) {
      throw new BadRequestException('Bài dạng Tệp / Thư mục cần có ít nhất một tệp trước khi công bố. Hãy lưu nháp, tải tệp lên rồi công bố.');
    }
    const fields = buildLessonFields(dto.type, dto, {
      draft: options.allowIncomplete && initialStatus === LessonStatus.DRAFT,
    });

    const create = (client: Prisma.TransactionClient) =>
      client.lesson.create({
        data: {
          moduleId,
          createdBy: userId,
          type: dto.type,
          ...fields,
          settings: fields.settings as Prisma.InputJsonValue,
          status: initialStatus,
          publishedAt: initialStatus === LessonStatus.PUBLISHED ? new Date() : null,
          orderIndex: nextOrder,
        },
        include: { resources: { select: LESSON_RESOURCE_SELECT } },
      });
    // Trong giao dịch của người gọi (kế hoạch giảng dạy) chỉ tạo nháp — nơi đó tự lo đệm / thông báo
    if (transaction) return create(transaction);
    const created = await this.prisma.$transaction(async (tx) => {
      const row = await create(tx);
      if (row.status === LessonStatus.PUBLISHED) await this.notifyLessonPublished(module.courseId, row, tx);
      return row;
    });
    await this.invalidateCourseCache(module.courseId);
    return created;
  }

  async getLessonDetail(userId: bigint, role: UserRole, lessonId: bigint) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId, ...ACTIVE },
      include: {
        module: {
          select: { courseId: true, ...MODULE_VISIBILITY_SELECT },
        },
        resources: { select: LESSON_RESOURCE_SELECT },
      },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    await this.verifyCourseMemberOrTeacherAccess(lesson.module.courseId, userId, role);

    // Cột hiển thị của chủ đề chỉ dùng để xét quyền — phản hồi giữ nguyên dạng `module: { courseId }`
    const { module: lessonModule, ...rest } = lesson;
    const detail = { ...rest, module: { courseId: lessonModule.courseId } };

    if (role === UserRole.STUDENT) {
      if (lesson.status !== LessonStatus.PUBLISHED) {
        throw new ForbiddenException('Bài học này chưa được xuất bản');
      }
      // Chủ đề bị ẩn khỏi khóa học → bài bên trong không mở được kể cả khi vào thẳng bằng link
      if (!isModuleOpenToStudents(lessonModule)) {
        throw new ForbiddenException(HIDDEN_MODULE_LESSON_MESSAGE);
      }

      const progress = await this.prisma.lessonProgress.findUnique({
        where: {
          uk_lesson_progress_lesson_student: {
            lessonId,
            studentId: userId,
          },
        },
      });

      return {
        ...detail,
        isCompleted: progress?.isCompleted ?? false,
        completedAt: progress?.completedAt ?? null,
      };
    }

    return detail;
  }

  /**
   * Lưu bài Tệp / Thư mục cùng thay đổi tệp trong MỘT giao dịch. Tệp mới đến theo hai đường (NC-A8):
   * multipart qua máy chủ (`files`) hoặc đã tải thẳng lên kho lưu trữ (`uploadIds` — xác nhận bằng
   * `FileUploads.consume` trong cùng giao dịch, lỗi thì tệp vẫn PENDING và được tác vụ dọn tệp mồ côi xử lý).
   */
  async saveFileContent(
    userId: bigint,
    lessonId: bigint,
    dto: UpdateLessonDto,
    files: Express.Multer.File[],
    remove: bigint[],
    uploadIds: string[] = [],
  ) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId, ...ACTIVE },
      select: { type: true, module: { select: { courseId: true } } },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');
    const courseId = lesson.module.courseId;
    await this.verifyCourseTeacherAccess(courseId, userId, UserRole.TEACHER);
    const incoming = files.length + uploadIds.length;
    if (!NEEDS_FILES.includes(lesson.type) || (lesson.type === LessonType.FILE && incoming > 1)) {
      throw new BadRequestException('Loại bài học hoặc số tệp tải lên không hợp lệ');
    }
    if (files.length && !this.uploads) throw new ConflictException('Dịch vụ tệp chưa sẵn sàng');
    if (uploadIds.length && !this.fileUploads) throw new ConflictException('Chưa hỗ trợ tải tệp trực tiếp lên kho lưu trữ');
    const uploaded = files.length && this.uploads
      ? await this.uploads.prepareLessonFiles(files, `classroom-hub/lessons/${courseId}/${lessonId}`)
      : [];
    const removedKeys: string[] = [];
    let result;
    try {
      result = await this.prisma.$transaction(async (tx) => {
        await this.verifyCourseTeacherAccess(courseId, userId, UserRole.TEACHER, tx);
        const direct = [];
        for (const uploadId of uploadIds) {
          const file = await this.fileUploads!.consume(uploadId, userId, 'lesson-file', tx);
          direct.push({ storageKey: file.storageKey, fileName: file.fileName, size: file.fileSizeBytes, mimeType: file.mimeType });
        }
        const added = [...uploaded.map((file) => ({ ...file, size: BigInt(file.size) })), ...direct];
        const existing = await tx.resource.findMany({
          where: { lessonId }, select: { id: true, storageKey: true },
        });
        const removedIds = new Set(remove);
        if ([...removedIds].some((id) => !existing.some((file) => file.id === id))) {
          throw new ConflictException('Danh sách tệp đã thay đổi. Hãy tải lại bài học trước khi lưu.');
        }
        const removed = existing.filter((file) => removedIds.has(file.id) || (lesson.type === LessonType.FILE && added.length > 0));
        const total = existing.length - removed.length + added.length;
        if (total > (lesson.type === LessonType.FILE ? 1 : MAX_FILES_PER_FOLDER)) {
          throw new BadRequestException('Bài học vượt số tệp cho phép');
        }
        if (removed.length) {
          await tx.resource.deleteMany({ where: { id: { in: removed.map((file) => file.id) }, lessonId } });
          removedKeys.push(...removed.map((file) => file.storageKey));
        }
        if (added.length) {
          await tx.resource.createMany({
            data: added.map((file) => ({
              parentType: ResourceParent.LESSON, lessonId, uploadedBy: userId, fileName: file.fileName,
              storageKey: file.storageKey, fileSizeBytes: file.size, mimeType: file.mimeType,
            })),
          });
        }
        return this.persistLessonUpdate(tx, userId, UserRole.TEACHER, lessonId, dto);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    } catch (error) {
      await this.cloudinary.destroyMany(uploaded.map((file) => file.storageKey));
      throw error;
    }
    await this.cloudinary.destroyMany(removedKeys);
    return this.finishLessonUpdate(result);
  }

  async updateLesson(userId: bigint, role: UserRole, lessonId: bigint, dto: UpdateLessonDto) {
    const result = await this.prisma.$transaction(
      (tx) => this.persistLessonUpdate(tx, userId, role, lessonId, dto),
      { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
    );
    return this.finishLessonUpdate(result);
  }

  private async persistLessonUpdate(db: Prisma.TransactionClient, userId: bigint, role: UserRole, lessonId: bigint, dto: UpdateLessonDto) {
    const lesson = await db.lesson.findUnique({
      where: { id: lessonId, ...ACTIVE },
      include: { module: { select: { courseId: true } } },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    await this.verifyCourseTeacherAccess(lesson.module.courseId, userId, role, db);

    const nextStatus = dto.status ?? lesson.status;
    // CS-23: công bố bài Tệp / Thư mục chưa có tệp nào → học viên mở ra thấy trống
    if (nextStatus === LessonStatus.PUBLISHED && NEEDS_FILES.includes(lesson.type)) {
      const fileCount = await db.resource.count({ where: { lessonId } });
      if (fileCount === 0) {
        throw new BadRequestException('Bài dạng Tệp / Thư mục chưa có tệp nào. Hãy tải tệp lên trước khi công bố.');
      }
    }

    // Gộp giá trị cũ với giá trị client gửi lên rồi kiểm tra lại theo loại bài.
    // Bản nháp (vd. tạo từ kế hoạch giảng dạy) được thiếu nội dung; công bố thì phải đủ (CS-73).
    const fields = buildLessonFields(lesson.type, {
      title: dto.title ?? lesson.title,
      description: dto.description ?? lesson.description,
      content: dto.content ?? lesson.content,
      externalUrl: dto.externalUrl ?? lesson.externalUrl,
      settings: { ...(lesson.settings as Record<string, unknown> | null), ...dto.settings },
    }, { draft: nextStatus === LessonStatus.DRAFT });

    const updateData: Prisma.LessonUpdateInput = {
      ...fields,
      settings: fields.settings as Prisma.InputJsonValue,
    };
    if (dto.status !== undefined) {
      updateData.status = dto.status;
      if (dto.status === LessonStatus.PUBLISHED && lesson.status !== LessonStatus.PUBLISHED) {
        updateData.publishedAt = new Date();
      }
    }

    // Chuyển sang topic khác (kéo thả trên trang khóa học): topic đích phải cùng khóa học, xếp cuối topic đó
    const targetModuleId = dto.moduleId !== undefined ? BigInt(dto.moduleId) : undefined;
    if (targetModuleId !== undefined && targetModuleId !== lesson.moduleId) {
      const targetModule = await db.module.findUnique({
        where: { id: targetModuleId, ...ACTIVE },
        select: { courseId: true },
      });
      if (!targetModule || targetModule.courseId !== lesson.module.courseId) {
        throw new BadRequestException('Chủ đề đích không tồn tại hoặc không thuộc khóa học này');
      }
      updateData.module = { connect: { id: targetModuleId } };
      updateData.orderIndex = await nextModuleItemOrder(db, targetModuleId);
    }

    const updated = await db.lesson.update({
      where: { id: lessonId },
      data: updateData,
      include: { resources: { select: LESSON_RESOURCE_SELECT } },
    });
    // Công bố lần đầu → thông báo "học liệu mới" vào outbox cùng giao dịch (NC-A3); `db` luôn là client giao dịch
    if (lesson.status !== LessonStatus.PUBLISHED && updated.status === LessonStatus.PUBLISHED) {
      await this.notifyLessonPublished(lesson.module.courseId, updated, db);
    }
    return { lesson, updated };
  }

  private async finishLessonUpdate({ lesson, updated }: Awaited<ReturnType<LearningContentService['persistLessonUpdate']>>) {
    await this.invalidateCourseCache(lesson.module.courseId);

    // Ảnh bị gỡ khỏi nội dung / mô tả → dọn trên Cloudinary nếu không bài nào khác còn dùng
    await this.cleanupContentImages(
      lesson.module.courseId,
      difference(
        extractContentImageIds(lesson.content, lesson.description),
        extractContentImageIds(updated.content, updated.description),
      ),
    );
    const firstPublish = lesson.status !== LessonStatus.PUBLISHED && updated.status === LessonStatus.PUBLISHED;
    if (!firstPublish && this.notifications && updated.status === LessonStatus.PUBLISHED && updated.type !== LessonType.LABEL) {
      // Đã đăng mà đổi tên / mô tả / chủ đề → thông báo đã gửi hiển thị thông tin mới (không gửi thêm)
      const m = await this.lessonNotification(updated);
      await this.notifications.updateContent(m.eventKey, { title: m.title, message: m.message });
    }
    return updated;
  }

  /**
   * Xóa học liệu = chuyển vào thùng rác (NC-A5): tiến độ học, tệp đính kèm và ảnh nội dung được giữ nguyên để
   * khôi phục; vị trí `orderIndex` được giải phóng (`trashedOrderIndex`).
   */
  async deleteLesson(userId: bigint, role: UserRole, lessonId: bigint) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId, ...ACTIVE },
      include: { module: { select: { courseId: true } } },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    await this.verifyCourseTeacherAccess(lesson.module.courseId, userId, role);

    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.lesson.updateMany({
        where: { id: lessonId, ...ACTIVE },
        data: { deletedAt: new Date(), deletedBy: userId, orderIndex: trashedOrderIndex(lessonId) },
      });
      if (moved.count === 0) throw new NotFoundException('Bài học không tồn tại');
      await this.audit?.recordIn(tx, {
        actorId: userId,
        action: AuditAction.LESSON_DELETED,
        entityType: 'Lesson',
        entityId: lessonId,
        before: {
          title: lesson.title,
          type: lesson.type,
          status: lesson.status,
          moduleId: lesson.moduleId.toString(),
          courseId: lesson.module.courseId.toString(),
        },
        after: { trashed: true },
      });
    });
    await this.invalidateCourseCache(lesson.module.courseId);

    return { message: 'Đã chuyển học liệu vào thùng rác' };
  }

  /**
   * Sắp xếp xen kẽ bài học + bài tập + đề kiểm tra trong một chủ đề (CS-25): ba bảng dùng chung dãy orderIndex 1..n.
   * Danh sách gửi lên phải chứa đúng toàn bộ mục của chủ đề (không thiếu, không thừa, không trùng).
   * Đây là API sắp xếp DUY NHẤT trong chủ đề (đã bỏ API cũ chỉ sắp bài học làm lệch dãy chung).
   */
  async reorderModuleItems(
    userId: bigint,
    role: UserRole,
    moduleId: bigint,
    items: { type: 'LESSON' | 'ASSIGNMENT' | 'QUIZ'; id: string }[],
  ) {
    const module = await this.prisma.module.findUnique({
      where: { id: moduleId, ...ACTIVE },
      select: { courseId: true },
    });
    if (!module) throw new NotFoundException('Chủ đề không tồn tại');
    await this.verifyCourseTeacherAccess(module.courseId, userId, role);

    const idsOf = (type: 'LESSON' | 'ASSIGNMENT' | 'QUIZ') =>
      items.filter((i) => i.type === type).map((i) => BigInt(i.id));
    const lessonIds = idsOf('LESSON');
    const assignmentIds = idsOf('ASSIGNMENT');
    const quizIds = idsOf('QUIZ');
    const unique = new Set(items.map((i) => `${i.type}:${i.id}`));
    const [lessonTotal, assignmentTotal, quizTotal, lessonOwned, assignmentOwned, quizOwned] = await Promise.all([
      this.prisma.lesson.count({ where: { moduleId, ...ACTIVE } }),
      this.prisma.assignment.count({ where: { moduleId, ...ACTIVE } }),
      this.prisma.quiz.count({ where: { moduleId, ...ACTIVE } }),
      this.prisma.lesson.count({ where: { id: { in: lessonIds }, moduleId, ...ACTIVE } }),
      this.prisma.assignment.count({ where: { id: { in: assignmentIds }, moduleId, ...ACTIVE } }),
      this.prisma.quiz.count({ where: { id: { in: quizIds }, moduleId, ...ACTIVE } }),
    ]);
    if (
      unique.size !== items.length ||
      lessonOwned !== lessonIds.length ||
      assignmentOwned !== assignmentIds.length ||
      quizOwned !== quizIds.length ||
      lessonTotal !== lessonIds.length ||
      assignmentTotal !== assignmentIds.length ||
      quizTotal !== quizIds.length
    ) {
      throw new BadRequestException(
        'Danh sách mục không khớp với nội dung chủ đề (nội dung vừa thay đổi?). Hãy tải lại trang rồi sắp xếp lại.',
      );
    }

    // Vị trí 1-based trong danh sách gộp, tách theo từng bảng
    const positionsOf = (type: 'LESSON' | 'ASSIGNMENT' | 'QUIZ') =>
      items.map((item, i) => (item.type === type ? i + 1 : -1)).filter((p) => p > 0);
    await this.prisma.$transaction(async (tx) => {
      await this.bulkSetOrderIndex(tx, 'lessons', lessonIds, positionsOf('LESSON'));
      await this.bulkSetOrderIndex(tx, 'assignments', assignmentIds, positionsOf('ASSIGNMENT'));
      await this.bulkSetOrderIndex(tx, 'quizzes', quizIds, positionsOf('QUIZ'));
    });
    await this.invalidateCourseCache(module.courseId);
    await bumpGradebook(this.cache, module.courseId);

    return { message: 'Đã cập nhật thứ tự nội dung chủ đề' };
  }

  // =========================================================================
  // 4. PROGRESS APIS (STUDENT)
  // =========================================================================

  async toggleLessonProgress(studentId: bigint, lessonId: bigint, forcedState?: boolean) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId, ...ACTIVE },
      include: {
        module: { select: { courseId: true, ...MODULE_VISIBILITY_SELECT, course: { select: { status: true } } } },
      },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    // Kiểm tra thành viên TRƯỚC các kiểm tra trạng thái: người ngoài khóa học không được suy ra
    // bài học đã xuất bản chưa / thuộc loại gì / khóa học đã lưu trữ chưa qua mã lỗi trả về.
    await this.verifyCourseMemberOrTeacherAccess(lesson.module.courseId, studentId, UserRole.STUDENT);

    if (lesson.status !== LessonStatus.PUBLISHED) {
      throw new ForbiddenException('Chỉ có thể đánh dấu bài học đã xuất bản');
    }
    if (!isModuleOpenToStudents(lesson.module)) {
      throw new ForbiddenException(HIDDEN_MODULE_LESSON_MESSAGE);
    }
    if (lesson.type === LessonType.LABEL) {
      throw new BadRequestException('Văn bản và phương tiện không có trạng thái hoàn thành');
    }
    // Khóa học đã lưu trữ là chỉ đọc: tiến độ cũng không đổi được nữa
    if (lesson.module.course.status === 'ARCHIVED') {
      throw new BadRequestException('Khóa học đã lưu trữ, không thể thay đổi tiến độ học tập');
    }

    const existing = await this.prisma.lessonProgress.findUnique({
      where: {
        uk_lesson_progress_lesson_student: {
          lessonId,
          studentId,
        },
      },
    });

    const targetState = forcedState !== undefined ? forcedState : !(existing?.isCompleted ?? false);

    const record = await this.prisma.lessonProgress.upsert({
      where: {
        uk_lesson_progress_lesson_student: {
          lessonId,
          studentId,
        },
      },
      create: {
        lessonId,
        studentId,
        isCompleted: targetState,
        completedAt: targetState ? new Date() : null,
      },
      update: {
        isCompleted: targetState,
        completedAt: targetState ? new Date() : null,
      },
    });
    // Tiến độ không nằm trong cây nội dung đệm (CS-29) → không phải xóa đệm

    return {
      lessonId: lessonId.toString(),
      isCompleted: record.isCompleted,
      completedAt: record.completedAt,
    };
  }
}

interface CourseProgress {
  lessonTotal: number;
  lessonDone: number;
  assignmentTotal: number;
  assignmentDone: number;
  quizTotal: number;
  quizDone: number;
}

function emptyProgress(): CourseProgress {
  return { lessonTotal: 0, lessonDone: 0, assignmentTotal: 0, assignmentDone: 0, quizTotal: 0, quizDone: 0 };
}

/**
 * Tóm tắt tiến độ trả cho client (CS-26). Giữ `totalLessons` / `completedLessons` (chỉ bài học) cho tương thích;
 * `totalItems` / `completedItems` / `progressPercent` tính cả bài tập đã nộp và đề kiểm tra đã làm.
 */
function progressSummary(p: CourseProgress) {
  const totalItems = p.lessonTotal + p.assignmentTotal + p.quizTotal;
  const completedItems = p.lessonDone + p.assignmentDone + p.quizDone;
  return {
    totalLessons: p.lessonTotal,
    completedLessons: p.lessonDone,
    totalAssignments: p.assignmentTotal,
    submittedAssignments: p.assignmentDone,
    totalQuizzes: p.quizTotal,
    attemptedQuizzes: p.quizDone,
    totalItems,
    completedItems,
    progressPercent: totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0,
  };
}
