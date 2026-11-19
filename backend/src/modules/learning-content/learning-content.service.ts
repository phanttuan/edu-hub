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
import { UserRole, LessonStatus, LessonType, EnrollmentStatus, CourseStatus } from '../../generated/prisma/enums.js';
import { Prisma } from '../../generated/prisma/client.js';
import { CloudinaryService } from '../resource/cloudinary.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { buildLessonFields } from './utils/lesson-fields.js';
import { CONTENT_IMAGE_PREFIX, difference, extractContentImageIds } from './utils/content-images.js';
import { CreateModuleDto } from './dto/create-module.dto.js';
import { UpdateModuleDto } from './dto/update-module.dto.js';
import { CreateLessonDto } from './dto/create-lesson.dto.js';
import { UpdateLessonDto } from './dto/update-lesson.dto.js';
import { DEFAULT_MODULE_TITLE } from './learning-content.constants.js';

/** Cây nội dung khóa học được đệm bấy nhiêu ms; mọi thao tác ghi liên quan đều xóa đệm nên có thể để dài */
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
type OrderedTable = 'modules' | 'lessons' | 'assignments';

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
  ) {}

  /**
   * Báo cho sinh viên khi học liệu được xuất bản lần đầu (ẩn rồi xuất bản lại không báo lần nữa).
   * Bỏ qua "Văn bản và phương tiện" (LABEL): chỉ là khối chữ / hình nằm ngay trên trang khóa học,
   * không có trang riêng để mở nên báo chỉ gây nhiễu.
   */
  private async notifyLessonPublished(
    courseId: bigint,
    lesson: { id: bigint; type: LessonType; title: string; description: string | null; moduleId: bigint },
  ) {
    if (!this.notifications || lesson.type === LessonType.LABEL) return;
    await this.notifications.notifyCourseStudents(courseId, await this.lessonNotification(lesson));
  }

  private async lessonNotification(lesson: {
    id: bigint;
    type: LessonType;
    title: string;
    description: string | null;
    moduleId: bigint;
  }) {
    const module = await this.prisma.module.findUnique({
      where: { id: lesson.moduleId },
      select: { title: true },
    });
    return NotificationMessages.lessonPublished({ ...lesson, moduleTitle: module?.title });
  }

  // =========================================================================
  // HELPER PERMISSION CHECKS
  // =========================================================================

  private async verifyCourseTeacherAccess(courseId: bigint, userId: bigint, role: UserRole, db: Prisma.TransactionClient = this.prisma) {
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
    if (course.status === CourseStatus.ARCHIVED) {
      throw new BadRequestException('Khóa học đã lưu trữ (chỉ đọc), không thể chỉnh sửa nội dung');
    }
  }

  /**
   * Xóa trên Cloudinary các ảnh nội dung không còn bài nào dùng.
   * Gọi SAU khi đã lưu / xóa trong DB; kiểm tra lại toàn bộ bài vì cùng một ảnh có thể được dán sang bài khác.
   */
  private async cleanupContentImages(courseId: bigint, candidates: Iterable<string>) {
    // Chỉ dọn ảnh nằm trong thư mục của CHÍNH khóa học này: URL ảnh của khóa học khác dán vào bài học
    // (ai cũng dán được) không được phép kéo theo việc xóa ảnh gốc của khóa học đó.
    const ownPrefix = `${CONTENT_IMAGE_PREFIX}${courseId}/`;
    const ids = [...candidates].filter((id) => id.startsWith(ownPrefix));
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
   * chuyển tạm sang âm để không đụng ràng buộc unique (module_id/course_id, order_index) rồi gán vị trí mới
   * bằng `CASE id WHEN ... END` — thay cho 2n lệnh UPDATE tuần tự.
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
    await tx.$executeRaw`UPDATE ${tableSql} SET order_index = -order_index - 1 WHERE id IN (${idList})`;
    await tx.$executeRaw`UPDATE ${tableSql} SET order_index = CASE id ${Prisma.join(cases, ' ')} END WHERE id IN (${idList})`;
  }

  /** Lấy storageKey các tệp đính kèm để dọn trên Cloudinary sau khi xóa trong DB */
  private async collectStorageKeys(where: Prisma.ResourceWhereInput) {
    const resources = await this.prisma.resource.findMany({ where, select: { storageKey: true } });
    return resources.map((r) => r.storageKey);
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
  // 0. TIẾN ĐỘ TỔNG HỢP CÁC LỚP CỦA SINH VIÊN
  // =========================================================================

  /**
   * Tiến độ của mọi lớp sinh viên đang học (ghi danh ACTIVE) — dùng cho trang "Lớp học" của sinh viên.
   * Cố định 3 truy vấn bất kể số lớp (thay cho gọi /courses/:id/content từng lớp — N+1).
   * Chỉ tính bài đã công bố và không phải "Văn bản và phương tiện" (khớp getCourseContent).
   */
  async getMyCourseProgress(studentId: bigint) {
    const enrollments = await this.prisma.enrollment.findMany({
      where: { studentId, status: EnrollmentStatus.ACTIVE },
      orderBy: { joinedAt: 'desc' },
      select: {
        course: {
          select: {
            id: true,
            courseCode: true,
            name: true,
            description: true,
            status: true,
            updatedAt: true,
            owner: { select: { id: true, fullName: true, avatarUrl: true } },
            _count: { select: { modules: true } },
          },
        },
      },
    });
    const courses = enrollments.map((e) => e.course);
    if (!courses.length) return [];

    const courseIds = courses.map((c) => c.id);
    const trackableLesson = {
      status: LessonStatus.PUBLISHED,
      type: { not: LessonType.LABEL },
      module: { courseId: { in: courseIds } },
    } satisfies Prisma.LessonWhereInput;

    const [lessons, completed] = await Promise.all([
      this.prisma.lesson.findMany({
        where: trackableLesson,
        select: { module: { select: { courseId: true } } },
      }),
      this.prisma.lessonProgress.findMany({
        where: { studentId, isCompleted: true, lesson: trackableLesson },
        select: { lesson: { select: { module: { select: { courseId: true } } } } },
      }),
    ]);

    const countBy = (ids: bigint[]) => {
      const map = new Map<bigint, number>();
      for (const id of ids) map.set(id, (map.get(id) ?? 0) + 1);
      return map;
    };
    const totals = countBy(lessons.map((l) => l.module.courseId));
    const done = countBy(completed.map((p) => p.lesson.module.courseId));

    return courses.map(({ _count, ...course }) => {
      const totalLessons = totals.get(course.id) ?? 0;
      const completedLessons = done.get(course.id) ?? 0;
      return {
        ...course,
        moduleCount: _count.modules,
        totalLessons,
        completedLessons,
        progressPercent: totalLessons > 0 ? Math.round((completedLessons / totalLessons) * 100) : 0,
      };
    });
  }

  // =========================================================================
  // 1. COURSE CONTENT API (Môn học kèm Module / Lesson / tiến độ)
  // =========================================================================

  /** Khóa cache cây nội dung — theo người xem vì sinh viên có tiến độ riêng và chỉ thấy bài đã xuất bản */
  static courseContentCacheKey(courseId: bigint, role: UserRole, userId: bigint) {
    return `course:${courseId}:content:${role}:${userId}`;
  }

  /** Nội dung khóa học đổi (topic / bài học / tài liệu / trạng thái) → bỏ cache của mọi người xem khóa đó */
  invalidateCourseCache(courseId: bigint) {
    return this.cache?.delByPrefix(`course:${courseId}:`) ?? Promise.resolve();
  }

  async getCourseContent(userId: bigint, role: UserRole, courseId: bigint) {
    // Luôn kiểm tra quyền trước (truy vấn nhẹ, có chỉ mục) — chỉ đệm phần cây nội dung nặng phía sau
    await this.verifyCourseMemberOrTeacherAccess(courseId, userId, role);

    const key = LearningContentService.courseContentCacheKey(courseId, role, userId);
    return this.cache
      ? this.cache.wrap(key, COURSE_CONTENT_CACHE_TTL_MS, () => this.loadCourseContent(userId, role, courseId))
      : this.loadCourseContent(userId, role, courseId);
  }

  private async loadCourseContent(userId: bigint, role: UserRole, courseId: bigint) {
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
          orderBy: { orderIndex: 'asc' },
          include: {
            // Mục tiêu học tập của chủ đề (CH-166) — hiển thị cho cả giáo viên và học viên
            learningObjectives: {
              orderBy: { orderIndex: 'asc' },
              select: { id: true, content: true, bloomLevel: true, orderIndex: true },
            },
            lessons: {
              where: isStudent ? { status: LessonStatus.PUBLISHED } : undefined,
              orderBy: { orderIndex: 'asc' },
              include: isStudent
                ? {
                    progresses: {
                      where: { studentId: userId },
                    },
                    resources: { select: LESSON_RESOURCE_SELECT },
                  }
                : {
                    resources: { select: LESSON_RESOURCE_SELECT },
                  },
            },
          },
        },
      },
    });

    if (!course) throw new NotFoundException('Khóa học không tồn tại');

    let totalPublished = 0;
    let completedCount = 0;

    const formattedModules = course.modules.map((m) => {
      const formattedLessons = m.lessons.map((l) => {
        const { progresses, ...lesson } = l as typeof l & {
          progresses?: { isCompleted: boolean; completedAt: Date | null }[];
        };
        const progress = progresses?.[0];
        const isCompleted = progress?.isCompleted ?? false;
        // "Văn bản và phương tiện" chỉ hiển thị trên trang lớp, không có hoàn thành → không tính vào tiến độ
        if (l.type !== LessonType.LABEL) {
          totalPublished++;
          if (isCompleted) completedCount++;
        }

        return {
          ...lesson,
          isCompleted,
          completedAt: progress?.completedAt ?? null,
        };
      });

      return {
        ...m,
        lessons: formattedLessons,
        lessonCount: formattedLessons.length,
      };
    });

    const progressPercent =
      totalPublished > 0 ? Math.round((completedCount / totalPublished) * 100) : 0;

    return {
      ...course,
      modules: formattedModules,
      startDate: course.startDate?.toISOString().slice(0, 10) ?? null,
      endDate: course.endDate?.toISOString().slice(0, 10) ?? null,
      moduleCount: formattedModules.length,
      totalLessons: totalPublished,
      completedLessons: completedCount,
      progressPercent,
    };
  }

  // =========================================================================
  // 2. MODULE APIS
  // =========================================================================

  async createModule(userId: bigint, role: UserRole, courseId: bigint, dto: CreateModuleDto, transaction?: Prisma.TransactionClient) {
    const db = transaction ?? this.prisma;
    await this.verifyCourseTeacherAccess(courseId, userId, role, db);

    const maxOrder = await db.module.findFirst({
      where: { courseId },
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
      where: { id: moduleId },
      select: { courseId: true, isDefault: true },
    });
    if (!module) throw new NotFoundException('Topic không tồn tại');

    await this.verifyCourseTeacherAccess(module.courseId, userId, role);

    if (module.isDefault) {
      throw new BadRequestException(`Không thể đổi tên topic mặc định "${DEFAULT_MODULE_TITLE}"`);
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

  async deleteModule(userId: bigint, role: UserRole, moduleId: bigint) {
    const module = await this.prisma.module.findUnique({
      where: { id: moduleId },
      select: { courseId: true, isDefault: true },
    });
    if (!module) throw new NotFoundException('Topic không tồn tại');

    await this.verifyCourseTeacherAccess(module.courseId, userId, role);

    if (module.isDefault) {
      throw new BadRequestException(`Không thể xóa topic mặc định "${DEFAULT_MODULE_TITLE}"`);
    }

    // Xóa topic xóa dây chuyền (FK cascade) mọi bài tập / đề trong đó — kèm bài nộp, lượt làm và ĐIỂM
    // của sinh viên. Không có thao tác xóa bài tập nào khác giữ được lịch sử điểm (BR-EDU-021),
    // nên chặn khi đã có dữ liệu học tập: giáo viên chuyển các hoạt động sang topic khác trước.
    // Điểm nhập tay không cần bài nộp / lượt làm (nộp giấy, làm bù) nên phải đếm cả bảng điểm.
    const [submissionCount, attemptCount, gradeCount] = await Promise.all([
      this.prisma.submission.count({ where: { assignment: { moduleId } } }),
      this.prisma.quizAttempt.count({ where: { quiz: { moduleId } } }),
      this.prisma.grade.count({
        where: { gradeItem: { OR: [{ assignment: { moduleId } }, { quiz: { moduleId } }] } },
      }),
    ]);
    if (submissionCount > 0 || attemptCount > 0 || gradeCount > 0) {
      throw new ConflictException(
        'Topic có bài tập / đề kiểm tra đã có bài nộp, lượt làm hoặc điểm. ' +
          'Hãy chuyển các hoạt động đó sang topic khác trước khi xóa để không mất bài làm và điểm của sinh viên.',
      );
    }

    const storageKeys = await this.collectStorageKeys({ lesson: { moduleId } });
    const lessons = await this.prisma.lesson.findMany({
      where: { moduleId },
      select: { content: true, description: true },
    });
    const imageIds = extractContentImageIds(...lessons.flatMap((l) => [l.content, l.description]));
    await this.prisma.module.delete({
      where: { id: moduleId },
    });
    await this.invalidateCourseCache(module.courseId);
    await this.cloudinary.destroyMany(storageKeys);
    await this.cleanupContentImages(module.courseId, imageIds);

    return { message: 'Đã xóa topic thành công' };
  }

  async reorderModules(userId: bigint, role: UserRole, courseId: bigint, moduleIds: (string | number)[]) {
    await this.verifyCourseTeacherAccess(courseId, userId, role);

    // Module mặc định luôn đứng đầu, bất kể thứ tự client gửi lên
    const defaultModule = await this.prisma.module.findFirst({
      where: { courseId, isDefault: true },
      select: { id: true },
    });
    let parsedIds = moduleIds.map((id) => BigInt(id));
    if (defaultModule) {
      parsedIds = [defaultModule.id, ...parsedIds.filter((id) => id !== defaultModule.id)];
    }
    // Phải gửi đủ toàn bộ topic, không trùng: thiếu một topic thì đánh số lại sẽ đụng
    // unique (course_id, order_index) của topic còn lại → 500
    const [ownedCount, totalCount] = await Promise.all([
      this.prisma.module.count({ where: { id: { in: parsedIds }, courseId } }),
      this.prisma.module.count({ where: { courseId } }),
    ]);
    if (
      new Set(parsedIds).size !== parsedIds.length ||
      ownedCount !== parsedIds.length ||
      totalCount !== parsedIds.length
    ) {
      throw new BadRequestException('Danh sách topic không hợp lệ hoặc không khớp với khóa học này');
    }

    await this.prisma.$transaction((tx) => this.bulkSetOrderIndex(tx, 'modules', parsedIds));
    await this.invalidateCourseCache(courseId);

    return { message: 'Đã cập nhật thứ tự topic thành công' };
  }

  // =========================================================================
  // 3. LESSON APIS
  // =========================================================================

  async createLesson(userId: bigint, role: UserRole, moduleId: bigint, dto: CreateLessonDto, transaction?: Prisma.TransactionClient) {
    const db = transaction ?? this.prisma;
    const module = await db.module.findUnique({
      where: { id: moduleId },
      select: { courseId: true },
    });
    if (!module) throw new NotFoundException('Topic không tồn tại');

    await this.verifyCourseTeacherAccess(module.courseId, userId, role, db);

    // Bài học và bài tập trong một topic dùng chung dãy orderIndex (xếp xen kẽ trên trang khóa học)
    // → vị trí mới phải sau mục cuối của CẢ HAI bảng, nếu không bài học mới trùng vị trí với bài tập.
    const [maxLesson, maxAssignment] = await Promise.all([
      db.lesson.findFirst({
        where: { moduleId },
        orderBy: { orderIndex: 'desc' },
        select: { orderIndex: true },
      }),
      db.assignment.findFirst({
        where: { moduleId },
        orderBy: { orderIndex: 'desc' },
        select: { orderIndex: true },
      }),
    ]);

    const nextOrder = Math.max(maxLesson?.orderIndex ?? 0, maxAssignment?.orderIndex ?? 0) + 1;
    if (transaction && dto.status && dto.status !== LessonStatus.DRAFT) throw new BadRequestException('Chỉ tạo nháp trong transaction lộ trình');
    const initialStatus = dto.status ?? LessonStatus.DRAFT;
    const fields = buildLessonFields(dto.type, dto);

    const created = await db.lesson.create({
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
    if (!transaction) await this.invalidateCourseCache(module.courseId);
    if (!transaction && created.status === LessonStatus.PUBLISHED) {
      await this.notifyLessonPublished(module.courseId, created);
    }
    return created;
  }

  async getLessonDetail(userId: bigint, role: UserRole, lessonId: bigint) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: {
        module: {
          select: { courseId: true },
        },
        resources: { select: LESSON_RESOURCE_SELECT },
      },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    await this.verifyCourseMemberOrTeacherAccess(lesson.module.courseId, userId, role);

    if (role === UserRole.STUDENT) {
      if (lesson.status !== LessonStatus.PUBLISHED) {
        throw new ForbiddenException('Bài học này chưa được xuất bản');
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
        ...lesson,
        isCompleted: progress?.isCompleted ?? false,
        completedAt: progress?.completedAt ?? null,
      };
    }

    return lesson;
  }

  async updateLesson(userId: bigint, role: UserRole, lessonId: bigint, dto: UpdateLessonDto) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { select: { courseId: true } } },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    await this.verifyCourseTeacherAccess(lesson.module.courseId, userId, role);

    // Gộp giá trị cũ với giá trị mới rồi kiểm tra lại theo loại bài
    const fields = buildLessonFields(lesson.type, {
      title: dto.title ?? lesson.title,
      description: dto.description ?? lesson.description,
      content: dto.content ?? lesson.content,
      externalUrl: dto.externalUrl ?? lesson.externalUrl,
      settings: { ...(lesson.settings as Record<string, unknown> | null), ...dto.settings },
    });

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
      const targetModule = await this.prisma.module.findUnique({
        where: { id: targetModuleId },
        select: { courseId: true },
      });
      if (!targetModule || targetModule.courseId !== lesson.module.courseId) {
        throw new BadRequestException('Topic đích không tồn tại hoặc không thuộc khóa học này');
      }
      const [maxLesson, maxAssignment] = await Promise.all([
        this.prisma.lesson.findFirst({
          where: { moduleId: targetModuleId },
          orderBy: { orderIndex: 'desc' },
          select: { orderIndex: true },
        }),
        this.prisma.assignment.findFirst({
          where: { moduleId: targetModuleId },
          orderBy: { orderIndex: 'desc' },
          select: { orderIndex: true },
        }),
      ]);
      updateData.module = { connect: { id: targetModuleId } };
      updateData.orderIndex = Math.max(maxLesson?.orderIndex ?? 0, maxAssignment?.orderIndex ?? 0) + 1;
    }

    const updated = await this.prisma.lesson.update({
      where: { id: lessonId },
      data: updateData,
      include: { resources: { select: LESSON_RESOURCE_SELECT } },
    });
    await this.invalidateCourseCache(lesson.module.courseId);

    // Ảnh bị gỡ khỏi nội dung / mô tả → dọn trên Cloudinary nếu không bài nào khác còn dùng
    await this.cleanupContentImages(
      lesson.module.courseId,
      difference(
        extractContentImageIds(lesson.content, lesson.description),
        extractContentImageIds(updated.content, updated.description),
      ),
    );
    if (lesson.status !== LessonStatus.PUBLISHED && updated.status === LessonStatus.PUBLISHED) {
      await this.notifyLessonPublished(lesson.module.courseId, updated);
    } else if (this.notifications && updated.status === LessonStatus.PUBLISHED && updated.type !== LessonType.LABEL) {
      // Đã đăng mà đổi tên / mô tả / chủ đề → thông báo đã gửi hiển thị thông tin mới (không gửi thêm)
      const m = await this.lessonNotification(updated);
      await this.notifications.updateContent(m.eventKey, { title: m.title, message: m.message });
    }
    return updated;
  }

  async deleteLesson(userId: bigint, role: UserRole, lessonId: bigint) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { select: { courseId: true } } },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    await this.verifyCourseTeacherAccess(lesson.module.courseId, userId, role);

    const storageKeys = await this.collectStorageKeys({ lessonId });
    const imageIds = extractContentImageIds(lesson.content, lesson.description);
    await this.prisma.lesson.delete({
      where: { id: lessonId },
    });
    await this.invalidateCourseCache(lesson.module.courseId);
    await this.cloudinary.destroyMany(storageKeys);
    await this.cleanupContentImages(lesson.module.courseId, imageIds);

    return { message: 'Đã xóa bài học thành công' };
  }

  async reorderLessons(userId: bigint, role: UserRole, moduleId: bigint, lessonIds: (string | number)[]) {
    const module = await this.prisma.module.findUnique({
      where: { id: moduleId },
      select: { courseId: true },
    });
    if (!module) throw new NotFoundException('Topic không tồn tại');

    await this.verifyCourseTeacherAccess(module.courseId, userId, role);

    const parsedIds = lessonIds.map((id) => BigInt(id));
    const [ownedCount, totalCount] = await Promise.all([
      this.prisma.lesson.count({ where: { id: { in: parsedIds }, moduleId } }),
      this.prisma.lesson.count({ where: { moduleId } }),
    ]);
    if (
      new Set(parsedIds).size !== parsedIds.length ||
      ownedCount !== parsedIds.length ||
      totalCount !== parsedIds.length
    ) {
      throw new BadRequestException('Danh sách bài học không hợp lệ hoặc không khớp với topic này');
    }

    await this.prisma.$transaction((tx) => this.bulkSetOrderIndex(tx, 'lessons', parsedIds));
    await this.invalidateCourseCache(module.courseId);

    return { message: 'Đã cập nhật thứ tự bài học thành công' };
  }

  /**
   * Sắp xếp xen kẽ bài học + bài tập trong một topic: cả hai bảng dùng chung dãy orderIndex 1..n.
   * Danh sách gửi lên phải chứa đúng toàn bộ mục của topic (không thiếu, không thừa, không trùng).
   */
  async reorderModuleItems(
    userId: bigint,
    role: UserRole,
    moduleId: bigint,
    items: { type: 'LESSON' | 'ASSIGNMENT'; id: string }[],
  ) {
    const module = await this.prisma.module.findUnique({
      where: { id: moduleId },
      select: { courseId: true },
    });
    if (!module) throw new NotFoundException('Topic không tồn tại');
    await this.verifyCourseTeacherAccess(module.courseId, userId, role);

    const lessonIds = items.filter((i) => i.type === 'LESSON').map((i) => BigInt(i.id));
    const assignmentIds = items.filter((i) => i.type === 'ASSIGNMENT').map((i) => BigInt(i.id));
    const unique = new Set(items.map((i) => `${i.type}:${i.id}`));
    const [lessonTotal, assignmentTotal, lessonOwned, assignmentOwned] = await Promise.all([
      this.prisma.lesson.count({ where: { moduleId } }),
      this.prisma.assignment.count({ where: { moduleId } }),
      this.prisma.lesson.count({ where: { id: { in: lessonIds }, moduleId } }),
      this.prisma.assignment.count({ where: { id: { in: assignmentIds }, moduleId } }),
    ]);
    if (
      unique.size !== items.length ||
      lessonOwned !== lessonIds.length ||
      assignmentOwned !== assignmentIds.length ||
      lessonTotal !== lessonIds.length ||
      assignmentTotal !== assignmentIds.length
    ) {
      throw new BadRequestException('Danh sách mục không hợp lệ hoặc không khớp với nội dung topic');
    }

    // Vị trí 1-based trong danh sách gộp, tách theo từng bảng
    const positionsOf = (type: 'LESSON' | 'ASSIGNMENT') =>
      items.map((item, i) => (item.type === type ? i + 1 : -1)).filter((p) => p > 0);
    await this.prisma.$transaction(async (tx) => {
      await this.bulkSetOrderIndex(tx, 'lessons', lessonIds, positionsOf('LESSON'));
      await this.bulkSetOrderIndex(tx, 'assignments', assignmentIds, positionsOf('ASSIGNMENT'));
    });
    await this.invalidateCourseCache(module.courseId);

    return { message: 'Đã cập nhật thứ tự nội dung topic' };
  }

  // =========================================================================
  // 4. PROGRESS APIS (STUDENT)
  // =========================================================================

  async toggleLessonProgress(studentId: bigint, lessonId: bigint, forcedState?: boolean) {
    const lesson = await this.prisma.lesson.findUnique({
      where: { id: lessonId },
      include: { module: { select: { courseId: true, course: { select: { status: true } } } } },
    });
    if (!lesson) throw new NotFoundException('Bài học không tồn tại');

    // Kiểm tra thành viên TRƯỚC các kiểm tra trạng thái: người ngoài khóa học không được suy ra
    // bài học đã xuất bản chưa / thuộc loại gì / khóa học đã lưu trữ chưa qua mã lỗi trả về.
    await this.verifyCourseMemberOrTeacherAccess(lesson.module.courseId, studentId, UserRole.STUDENT);

    if (lesson.status !== LessonStatus.PUBLISHED) {
      throw new ForbiddenException('Chỉ có thể đánh dấu bài học đã xuất bản');
    }
    if (lesson.type === LessonType.LABEL) {
      throw new BadRequestException('Văn bản và phương tiện không có trạng thái hoàn thành');
    }
    // Khóa học đã lưu trữ là chỉ đọc: tiến độ cũng không đổi được nữa
    if (lesson.module.course.status === CourseStatus.ARCHIVED) {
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
    // Tiến độ chỉ ảnh hưởng cây nội dung của chính sinh viên này
    await this.cache?.del(
      LearningContentService.courseContentCacheKey(lesson.module.courseId, UserRole.STUDENT, studentId),
    );

    return {
      lessonId: lessonId.toString(),
      isCompleted: record.isCompleted,
      completedAt: record.completedAt,
    };
  }
}
