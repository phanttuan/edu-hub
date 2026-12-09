/**
 * BỘ DỮ LIỆU KIỂM THỬ ĐẦY ĐỦ — 12 khóa học, ~150 tài khoản, phủ mọi trạng thái & tình huống biên của hệ thống.
 *
 *   npm run seed:test              tạo (hoặc tạo lại) toàn bộ dữ liệu kiểm thử
 *   npm run seed:test -- --if-empty chỉ seed khi CSDL CHƯA CÓ tài khoản nào (dùng khi khởi động backend)
 *   npm run seed:test:remove       gỡ toàn bộ dữ liệu kiểm thử (12 khóa + tài khoản @eduhub.test)
 *   npm run seed:test:excel        xuất lại file Excel hướng dẫn kiểm thử từ dữ liệu đang có trong CSDL
 *
 * Mỗi lần seed xong tự xuất file Excel hướng dẫn (tài khoản, khóa học, trạng thái, kịch bản kiểm thử) ra
 * docs/test-data/EduHub-du-lieu-kiem-thu.xlsx — file sinh trên từng máy, không commit (docs/ nằm trong .gitignore).
 *
 * - Mật khẩu chung: Password123@ — email đuôi @eduhub.test (xem people.ts, courses.ts).
 * - Mọi mốc thời gian tính theo LÚC CHẠY SEED → chạy hôm nào cũng có đủ "sắp hạn", "quá hạn", "chưa mở"…
 * - Dữ liệu sinh bằng bộ số ngẫu nhiên có hạt giống cố định → mọi máy ra cùng một bộ dữ liệu.
 * - Ghi dữ liệu theo đúng quy tắc của các service (snapshot câu hỏi, GradeItem, lịch sử điểm, khóa thông báo,
 *   nhật ký ghi danh…) nên giao diện hoạt động như với dữ liệu tạo bằng tay.
 * - Chạy lại an toàn: chỉ xóa / tạo lại các khóa học có mã trong danh mục và dữ liệu của tài khoản @eduhub.test;
 *   dữ liệu khác (seed.ts, seed-demo.ts, dữ liệu thật) giữ nguyên.
 * - Mặc định từ chối chạy khi NODE_ENV=production (mật khẩu công khai trong repo). Chỉ khi cần dữ liệu DEMO trên
 *   máy chủ thật mới thêm cờ `--allow-production` — và gỡ ngay sau buổi demo bằng `--remove --allow-production`.
 *   Tự seed khi khởi động (`--if-empty`) thì không bao giờ chạy trên production.
 */
import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';
import { Prisma, PrismaClient } from '../../src/generated/prisma/client.js';
import {
  ActivityStatus,
  ActorType,
  AiDraftStatus,
  AiFeature,
  AiRequestStatus,
  AnnouncementStatus,
  AnswerReviewMode,
  AttemptGradingMethod,
  AttemptStatus,
  CalendarEventScope,
  CalendarItemType,
  CourseStatus,
  EnrollmentStatus,
  EventSource,
  GradeAggregation,
  GradeCategory,
  GradingMethod,
  LessonStatus,
  LessonType,
  NotificationType,
  QuestionStatus,
  QuestionType,
  ResourceParent,
  SubmissionStatus,
  UserRole,
  UserStatus,
} from '../../src/generated/prisma/enums.js';
import { APP_TIME_ZONE, PG_SESSION_OPTIONS } from '../../src/common/constants/time-zone.js';
import { AuditAction } from '../../src/common/audit/audit-log.service.js';
import { trashedOrderIndex } from '../../src/common/soft-delete.js';
import { buildLessonFields } from '../../src/modules/learning-content/utils/lesson-fields.js';
import { htmlToPlainText, sanitizeRichHtml } from '../../src/modules/learning-content/utils/html-sanitizer.js';
import { NotificationMessages } from '../../src/modules/notification/notification-messages.js';
import {
  buildNotificationEventKey,
  formatScore,
  formatVnDateTime,
  MESSAGE_MAX_LENGTH,
  NotificationEventSeed,
  NotificationTarget,
  TITLE_MAX_LENGTH,
  truncateText,
} from '../../src/modules/notification/notification.constants.js';
import { aggregateAttemptScores, gradeQuestion, parseSnapshot } from '../../src/modules/quiz-attempt/quiz-grading.js';
import { COURSES, PERSONAL_EVENTS } from './courses.js';
import { createRandom, EMAIL_DOMAIN, PASSWORD, USERS, USER_BY_KEY } from './people.js';
import { exportExcel } from './export-excel.js';
import type { AssignmentSpec, CourseSpec, LessonSpec, QuizSpec } from './types.js';

const connectionString = process.env.DATABASE_URL || 'postgresql://postgres:123456@localhost:5432/classroom_hub?schema=public';
// Giờ học, hạn chót đặt theo giờ Việt Nam (setHours…) dù máy chủ ở múi giờ nào
process.env.TZ = APP_TIME_ZONE;
const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString, options: PG_SESSION_OPTIONS }) });

/** Đánh dấu bản ghi do bộ seed tạo (nhật ký hệ thống, nhật ký AI) để lần chạy sau dọn đúng phần của mình */
const SEED_AGENT = 'eduhub-seed-test';
const AI_PROMPT_VERSION = 'seed-test.v1';
const SET_PREFIX = 'Bộ câu hỏi kiểm thử · ';

const NOW = new Date();
NOW.setSeconds(0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const dec = (n: number) => new Prisma.Decimal(n.toFixed(2));
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
const minDate = (...dates: (Date | null | undefined)[]) => new Date(Math.min(...dates.filter((d): d is Date => !!d).map((d) => d.getTime())));
const maxDate = (...dates: (Date | null | undefined)[]) => new Date(Math.max(...dates.filter((d): d is Date => !!d).map((d) => d.getTime())));
const ago = (ms: number) => new Date(NOW.getTime() - ms);

/** Ngày cách hôm nay `days` ngày, lúc `hour`:`minute` giờ Việt Nam */
function dayAt(days: number, hour: number, minute = 0): Date {
  const d = new Date(NOW.getTime() + Math.round(days * DAY));
  d.setHours(hour, minute, 0, 0);
  return d;
}
/** Thời điểm ngẫu nhiên trong [from, to] (làm tròn phút) */
function between(rnd: () => number, from: Date, to: Date): Date {
  const t = from.getTime() + rnd() * Math.max(0, to.getTime() - from.getTime());
  return new Date(Math.floor(t / MINUTE) * MINUTE);
}
function hashCode(text: string): number {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));
const toHtml = (text?: string) => (!text ? '' : /^\s*</.test(text) ? text : `<p>${text}</p>`);

type Ids = Map<string, bigint>;
interface Member {
  key: string;
  id: bigint;
  ability: number;
  joinedAt: Date;
  /** Hết là thành viên lúc này (bị gỡ / tự rời) — hoạt động sau mốc này không tồn tại */
  until: Date | null;
}

/** Hàng thông báo chờ ghi (ghi một lần cuối cùng, theo thứ tự thời gian) */
interface NotificationRow {
  recipientId: bigint;
  courseId: bigint | null;
  eventKey: string;
  type: NotificationType;
  title: string;
  message: string;
  targetType: string | null;
  targetId: bigint | null;
  readAt: Date | null;
  createdAt: Date;
}
const notifications: NotificationRow[] = [];
const audits: Prisma.AuditLogCreateManyInput[] = [];

/** Thông báo cũ hơn 2 ngày coi như đã đọc; mới hơn để chưa đọc (chuông có số khi mở app) */
const readStateFor = (createdAt: Date) => (createdAt.getTime() < NOW.getTime() - 2 * DAY ? new Date(createdAt.getTime() + 3 * HOUR) : null);

function notify(
  recipients: bigint[],
  courseId: bigint | null,
  n: { eventKey: string; type: NotificationType; title: string; message: string; targetType?: string | null; targetId?: bigint | null },
  createdAt: Date,
) {
  for (const recipientId of recipients) {
    notifications.push({
      recipientId,
      courseId,
      eventKey: n.eventKey,
      type: n.type,
      title: truncateText(n.title, TITLE_MAX_LENGTH),
      message: truncateText(n.message, MESSAGE_MAX_LENGTH),
      targetType: n.targetType ?? (courseId ? NotificationTarget.COURSE : null),
      targetId: n.targetId ?? courseId,
      readAt: readStateFor(createdAt),
      createdAt,
    });
  }
}

function audit(entry: {
  actorId: bigint | null;
  action: string;
  entityType: string;
  entityId: bigint;
  before?: Prisma.InputJsonValue;
  after?: Prisma.InputJsonValue;
  at: Date;
}) {
  audits.push({
    actorId: entry.actorId,
    actorType: entry.actorId ? ActorType.USER : ActorType.SYSTEM,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    beforeData: entry.before ?? Prisma.JsonNull,
    afterData: entry.after ?? Prisma.JsonNull,
    ipAddress: '127.0.0.1',
    userAgent: SEED_AGENT,
    occurredAt: entry.at,
  });
}

// =============================================================================
// TÀI KHOẢN
// =============================================================================
async function seedUsers(): Promise<Ids> {
  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const ids: Ids = new Map();
  const batches: (typeof USERS)[] = [];
  for (let i = 0; i < USERS.length; i += 25) batches.push(USERS.slice(i, i + 25));
  for (const batch of batches) {
    const rows = await Promise.all(
      batch.map((u, i) => {
        const data = {
          fullName: u.fullName,
          role: u.role,
          status: u.status ?? UserStatus.ACTIVE,
          lockReason: u.lockReason ?? null,
          mustChangePassword: u.mustChangePassword ?? false,
          passwordHash: u.googleOnly ? null : passwordHash,
          googleSub: u.googleOnly ? `seed-test-google-${u.key}` : null,
          avatarUrl: u.avatarUrl ?? null,
        };
        // Ngày tạo tài khoản: nhân sự ~1 năm trước, học viên rải trong 6 tháng gần đây, tài khoản mới vài ngày trước
        const createdAt =
          u.role === UserRole.STUDENT ? ago((u.key === 'hv.moi' ? 2 : 30 + ((i * 7) % 150)) * DAY) : ago((u.key === 'gv5' ? 1 : 400) * DAY);
        return prisma.user.upsert({
          where: { email: u.email },
          update: data,
          create: { email: u.email, ...data, createdAt },
          select: { id: true },
        });
      }),
    );
    batch.forEach((u, i) => ids.set(u.key, rows[i].id));
  }
  return ids;
}

// =============================================================================
// DỌN DỮ LIỆU KIỂM THỬ CŨ (chạy lại seed)
// =============================================================================
async function cleanup(ids: Ids) {
  const codes = COURSES.map((c) => c.code);
  const inCourses = { course: { courseCode: { in: codes } } };
  const userIds = [...ids.values()];
  // FK Restrict (dữ liệu học tập) → xóa theo thứ tự phụ thuộc trước khi xóa khóa học
  await prisma.gradeHistory.deleteMany({ where: { gradeItem: inCourses } });
  await prisma.grade.deleteMany({ where: { gradeItem: inCourses } });
  await prisma.submission.deleteMany({ where: { assignment: inCourses } });
  await prisma.quizAttempt.deleteMany({ where: { quiz: inCourses } });
  const { count } = await prisma.course.deleteMany({ where: { courseCode: { in: codes } } });
  const sets = await prisma.questionSet.findMany({ where: { ownerId: { in: userIds }, name: { startsWith: SET_PREFIX } }, select: { id: true } });
  await prisma.questionBank.deleteMany({ where: { setId: { in: sets.map((s) => s.id) } } });
  await prisma.questionSet.deleteMany({ where: { id: { in: sets.map((s) => s.id) } } });
  await prisma.calendarEvent.deleteMany({ where: { scope: CalendarEventScope.PERSONAL, createdBy: { in: userIds } } });
  await prisma.notification.deleteMany({ where: { recipientId: { in: userIds } } });
  await prisma.auditLog.deleteMany({ where: { userAgent: SEED_AGENT } });
  await prisma.aiRequestLog.deleteMany({ where: { promptVersion: AI_PROMPT_VERSION } });
  if (count > 0) console.log(`🧹 Đã xóa ${count} khóa học kiểm thử cũ`);
}

// =============================================================================
// NỘI DUNG BÀI NỘP / NHẬN XÉT
// =============================================================================
const ANSWERS = [
  '<p>Em đã hoàn thành đủ các yêu cầu. Link mã nguồn: https://github.com/hocvien/bai-tap</p>',
  '<p>Bài làm của em gồm 3 phần như đề yêu cầu. Phần 3 em chưa chắc chắn, mong thầy/cô góp ý.</p>',
  '<p>Em nộp lại bản đã sửa lỗi hiển thị trên điện thoại.</p><ul><li>Sửa bố cục</li><li>Thêm chú thích</li></ul>',
  '<p>Trả lời:</p><pre><code>function sum(a, b) {\n  return a + b;\n}</code></pre>',
  '<p>Em xin phép nộp trễ do bị ốm, có giấy xác nhận kèm theo.</p>',
];
const FEEDBACK = {
  great: ['<p>Rất tốt! Trình bày rõ ràng, đúng yêu cầu.</p>', '<p>Xuất sắc, mã nguồn sạch và có chú thích đầy đủ.</p>'],
  good: ['<p>Bài làm tốt, cần chú ý đặt tên biến rõ nghĩa hơn.</p>', '<p>Đạt yêu cầu. Phần giao diện trên điện thoại còn lỗi nhỏ.</p>'],
  weak: ['<p>Còn thiếu phần 3. Em xem lại bài giảng tuần trước nhé.</p>', '<p>Bài làm sơ sài, chưa đáp ứng yêu cầu tối thiểu.</p>'],
  zero: ['<p>Bài nộp không đúng đề / tệp hỏng không mở được.</p>'],
};
function feedbackFor(ratio: number, rnd: () => number): string | null {
  if (rnd() < 0.15) return null; // một số bài chỉ có điểm, không nhận xét
  const pool = ratio === 0 ? FEEDBACK.zero : ratio >= 0.85 ? FEEDBACK.great : ratio >= 0.6 ? FEEDBACK.good : FEEDBACK.weak;
  return pool[Math.floor(rnd() * pool.length)];
}

// =============================================================================
// KHÓA HỌC
// =============================================================================
interface CourseContext {
  spec: CourseSpec;
  id: bigint;
  ownerId: bigint;
  rnd: () => number;
  members: Member[];
  /** Tất cả học viên từng ghi danh (nhận thông báo — kể cả đã rời: minh họa "nội dung không còn khả dụng") */
  allStudentIds: bigint[];
  lessonIds: Map<string, bigint>;
  moduleIds: bigint[];
  objectiveIds: bigint[][];
  questions: { id: bigint; key: string; version: number; content: string; type: QuestionType; difficulty: number; explanation: string | null; skill: { id: string; name: string } | null; choices: { id: bigint; content: string; isCorrect: boolean; orderIndex: number }[] }[];
  assignmentIds: Map<string, bigint>;
  quizIds: Map<string, bigint>;
  stats: { lessons: number; assignments: number; quizzes: number; submissions: number; attempts: number; grades: number };
}

function courseDates(spec: CourseSpec) {
  if (!spec.schedule) return { startDate: null, endDate: null, weekCount: null };
  // Tuần học bắt đầu thứ Hai: tuần hiện tại là tuần `now` của học kỳ
  const monday = dayAt(0, 0);
  monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
  const start = new Date(monday.getTime() - (spec.schedule.now - 1) * 7 * DAY);
  const end = new Date(start.getTime() + (spec.schedule.count * 7 - 1) * DAY);
  return { startDate: start, endDate: end, weekCount: spec.schedule.count };
}

async function seedCourse(spec: CourseSpec, ids: Ids) {
  const userId = (key: string) => {
    const id = ids.get(key);
    if (!id) throw new Error(`Seed ${spec.code}: không có tài khoản "${key}"`);
    return id;
  };
  const rnd = createRandom(hashCode(spec.code));
  const ownerId = userId(spec.owner);
  const { startDate, endDate, weekCount } = courseDates(spec);
  const createdAt = startDate ? new Date(Math.min(startDate.getTime() - 14 * DAY, NOW.getTime() - DAY)) : ago(2 * HOUR);

  const course = await prisma.course.create({
    data: {
      courseCode: spec.code,
      name: spec.name,
      description: spec.description ? sanitizeRichHtml(spec.description) : null,
      status: spec.status,
      joinEnabled: spec.joinEnabled ?? true,
      ownerId,
      startDate,
      endDate,
      weekCount,
      createdAt,
    },
  });
  if (spec.gradeConfig) {
    await prisma.gradeConfig.create({
      data: {
        courseId: course.id,
        assignmentWeight: dec(spec.gradeConfig.assignmentWeight),
        quizWeight: dec(spec.gradeConfig.quizWeight),
        missingAsZero: spec.gradeConfig.missingAsZero ?? false,
        aggregation: spec.gradeConfig.aggregation ?? GradeAggregation.MEAN_OF_PERCENT,
      },
    });
  }

  // ---------- Ghi danh ----------
  const removed = new Map((spec.removed ?? []).map((r) => [r.student, r.daysAgo]));
  const left = new Map((spec.left ?? []).map((r) => [r.student, r.daysAgo]));
  const members: Member[] = spec.students.map((key, i) => {
    const endedDaysAgo = removed.get(key) ?? left.get(key);
    // Đa số vào lớp tuần đầu; vài học viên cuối danh sách mới vào gần đây (thông báo "Học viên mới tham gia")
    const joinedAt =
      i >= spec.students.length - 2 && spec.students.length > 10
        ? ago((i === spec.students.length - 1 ? 0.2 : 1.5) * DAY)
        : minDate(new Date(createdAt.getTime() + (1 + (i % 5)) * DAY), ago(3 * DAY));
    return {
      key,
      id: userId(key),
      ability: USER_BY_KEY.get(key)?.ability ?? 0,
      joinedAt: maxDate(joinedAt, createdAt),
      until: endedDaysAgo !== undefined ? ago(endedDaysAgo * DAY) : null,
    };
  });
  const enrollments = members.length
    ? await prisma.enrollment.createManyAndReturn({
        data: members.map((m) => ({
          courseId: course.id,
          studentId: m.id,
          status: m.until ? EnrollmentStatus.REMOVED : EnrollmentStatus.ACTIVE,
          joinedAt: m.joinedAt,
          removedAt: m.until,
        })),
        select: { id: true, studentId: true },
      })
    : [];
  const enrollmentOf = new Map(enrollments.map((e) => [e.studentId, e.id]));
  for (const m of members.filter((x) => x.until)) {
    const isLeft = left.has(m.key);
    audit({
      actorId: isLeft ? m.id : ownerId,
      action: isLeft ? AuditAction.ENROLLMENT_LEFT : AuditAction.ENROLLMENT_REMOVED,
      entityType: 'Enrollment',
      entityId: enrollmentOf.get(m.id)!,
      before: { status: EnrollmentStatus.ACTIVE },
      after: { status: EnrollmentStatus.REMOVED, courseId: course.id.toString(), studentId: m.id.toString() },
      at: m.until!,
    });
    if (!isLeft) {
      notify([m.id], course.id, {
        eventKey: buildNotificationEventKey(`enrollment:updated:${course.id}:${m.id}:removed:${m.until!.toISOString()}`),
        type: NotificationType.ENROLLMENT_UPDATED,
        title: `Bạn đã được gỡ khỏi khóa học «${spec.name}»`,
        message: `Giáo viên đã gỡ bạn khỏi khóa học «${spec.name}». Bài nộp và điểm của bạn vẫn được giữ lại; hãy liên hệ giáo viên nếu đây là nhầm lẫn.`,
      }, m.until!);
    }
  }
  // Giáo viên: học viên mới tham gia trong 2 ngày gần đây (gộp theo giờ như CourseService.notifyOwnerJoined)
  for (const m of members.filter((x) => x.joinedAt.getTime() > NOW.getTime() - 2 * DAY)) {
    const bucket = m.joinedAt.toISOString().slice(0, 13);
    const name = USER_BY_KEY.get(m.key)?.fullName ?? 'Một học viên';
    notify([ownerId], course.id, {
      eventKey: buildNotificationEventKey(NotificationEventSeed.enrollmentReceived(course.id, bucket)),
      type: NotificationType.ENROLLMENT_NEW,
      title: `Học viên mới tham gia «${spec.name}»`,
      message: `${name} vừa tham gia khóa học «${spec.name}» bằng mã khóa học.`,
    }, m.joinedAt);
  }

  const ctx: CourseContext = {
    spec,
    id: course.id,
    ownerId,
    rnd,
    members,
    allStudentIds: members.map((m) => m.id),
    lessonIds: new Map(),
    moduleIds: [],
    objectiveIds: [],
    questions: [],
    assignmentIds: new Map(),
    quizIds: new Map(),
    stats: { lessons: 0, assignments: 0, quizzes: 0, submissions: 0, attempts: 0, grades: 0 },
  };

  // ---------- Chủ đề, học liệu, mục tiêu học tập ----------
  const progressLessons: { id: bigint; week: number }[] = [];
  const activityQueue: { moduleId: bigint; moduleDeletedAt: Date | null; order: number; kind: 'assignment' | 'quiz'; spec: AssignmentSpec | QuizSpec }[] = [];
  for (const [mi, m] of spec.modules.entries()) {
    const moduleDeletedAt = m.deletedDaysAgo !== undefined ? ago(m.deletedDaysAgo * DAY) : null;
    const mod = await prisma.module.create({
      data: {
        courseId: course.id,
        title: m.title,
        orderIndex: mi + 1,
        isDefault: mi === 0,
        hiddenFromCourse: m.hidden ?? false,
        plannedWeek: m.week ?? null,
        createdAt,
      },
    });
    if (moduleDeletedAt) {
      await prisma.module.update({ where: { id: mod.id }, data: { deletedAt: moduleDeletedAt, deletedBy: ownerId, orderIndex: trashedOrderIndex(mod.id) } });
      audit({ actorId: ownerId, action: AuditAction.MODULE_DELETED, entityType: 'Module', entityId: mod.id, before: { title: m.title, courseId: course.id.toString() }, after: { trashedAt: moduleDeletedAt.toISOString(), lessons: m.lessons.length, assignments: m.assignments?.length ?? 0, quizzes: m.quizzes?.length ?? 0 }, at: moduleDeletedAt });
    }
    ctx.moduleIds.push(mod.id);

    const objectiveIds: bigint[] = [];
    for (const [oi, [content, bloomLevel]] of (m.objectives ?? []).entries()) {
      const o = await prisma.learningObjective.create({ data: { moduleId: mod.id, content, bloomLevel, orderIndex: oi + 1, createdBy: ownerId } });
      objectiveIds.push(o.id);
    }
    ctx.objectiveIds.push(objectiveIds);

    let order = 0;
    for (const l of m.lessons) {
      order++;
      const lesson = await createLesson(ctx, mod.id, m.title, l, order, moduleDeletedAt);
      if (lesson.trackable && !m.hidden && !moduleDeletedAt && !l.deletedDaysAgo) progressLessons.push({ id: lesson.id, week: m.week ?? 1 });
    }
    for (const a of m.assignments ?? []) activityQueue.push({ moduleId: mod.id, moduleDeletedAt, order: ++order, kind: 'assignment', spec: a });
    for (const q of m.quizzes ?? []) activityQueue.push({ moduleId: mod.id, moduleDeletedAt, order: ++order, kind: 'quiz', spec: q });
  }

  // ---------- Tiến độ học ----------
  const currentWeek = spec.schedule?.now ?? 1;
  const weekStart = (week: number) => new Date((startDate ?? createdAt).getTime() + (week - 1) * 7 * DAY);
  const progressRows: Prisma.LessonProgressCreateManyInput[] = [];
  for (const m of members) {
    const diligence = clamp(0.6 + m.ability * 0.2, 0.15, 0.98);
    for (const l of progressLessons) {
      if (l.week > currentWeek) continue;
      if (rnd() >= diligence) continue;
      const done = between(rnd, maxDate(weekStart(l.week), m.joinedAt), minDate(new Date(weekStart(l.week).getTime() + 10 * DAY), m.until, ago(HOUR)));
      if (done.getTime() < m.joinedAt.getTime()) continue;
      progressRows.push({ lessonId: l.id, studentId: m.id, isCompleted: true, completedAt: done });
    }
  }
  if (progressRows.length) await prisma.lessonProgress.createMany({ data: progressRows });

  // ---------- Ngân hàng câu hỏi ----------
  if (spec.questions?.length) await seedQuestions(ctx);

  // ---------- Bài tập & đề kiểm tra ----------
  for (const item of activityQueue) {
    if (item.kind === 'assignment') await seedAssignment(ctx, item.moduleId, item.order, item.spec as AssignmentSpec, item.moduleDeletedAt);
    else await seedQuiz(ctx, item.moduleId, item.order, item.spec as QuizSpec, item.moduleDeletedAt);
  }

  await seedCourseEvents(ctx);
  await seedAnnouncements(ctx);
  if (spec.aiDrafts?.length) await seedAiDrafts(ctx);

  if (spec.status !== CourseStatus.ACTIVE) {
    const to = spec.status;
    const at = endDate ? minDate(new Date(endDate.getTime() + DAY), ago(DAY)) : ago(DAY);
    audit({ actorId: ownerId, action: AuditAction.COURSE_STATUS_CHANGED, entityType: 'Course', entityId: course.id, before: { status: CourseStatus.ACTIVE }, after: { status: to, reason: to === CourseStatus.CLOSED ? 'Kết thúc học kỳ' : 'Lưu trữ khóa học cũ' }, at });
  }

  const s = ctx.stats;
  console.log(
    `✅ ${spec.code.padEnd(9)} ${spec.status.padEnd(8)} ${String(members.length).padStart(2)} HV · ${String(s.lessons).padStart(2)} học liệu · ${String(s.assignments).padStart(2)} bài tập (${s.submissions} bài nộp) · ${String(s.quizzes).padStart(2)} đề (${s.attempts} lượt) · ${s.grades} điểm — ${spec.name}`,
  );
}

async function createLesson(ctx: CourseContext, moduleId: bigint, moduleTitle: string, l: LessonSpec, order: number, moduleDeletedAt: Date | null) {
  const type = l.type ?? (l.files?.length ? (l.files.length > 1 ? LessonType.FOLDER : LessonType.FILE) : l.url ? LessonType.URL : LessonType.PAGE);
  const status = l.status ?? LessonStatus.PUBLISHED;
  const fields = buildLessonFields(type, {
    title: l.title,
    content: toHtml(l.content),
    description: toHtml(l.description),
    externalUrl: l.url,
    settings: l.settings,
  });
  const deletedAt = moduleDeletedAt ?? (l.deletedDaysAgo !== undefined ? ago(l.deletedDaysAgo * DAY) : null);
  const lesson = await prisma.lesson.create({
    data: {
      moduleId,
      createdBy: ctx.ownerId,
      type,
      ...fields,
      settings: fields.settings as Prisma.InputJsonValue,
      orderIndex: order,
      status,
      publishedAt: status === LessonStatus.PUBLISHED ? ago((20 - order) * DAY) : null,
      deletedAt,
      deletedBy: deletedAt ? ctx.ownerId : null,
    },
  });
  if (deletedAt && !moduleDeletedAt) {
    await prisma.lesson.update({ where: { id: lesson.id }, data: { orderIndex: trashedOrderIndex(lesson.id) } });
    audit({ actorId: ctx.ownerId, action: AuditAction.LESSON_DELETED, entityType: 'Lesson', entityId: lesson.id, before: { title: l.title }, after: { trashedAt: deletedAt.toISOString() }, at: deletedAt });
  }
  if (l.files?.length) {
    await prisma.resource.createMany({
      data: l.files.map(([fileName, sizeKb]) => ({
        parentType: ResourceParent.LESSON,
        lessonId: lesson.id,
        uploadedBy: ctx.ownerId,
        fileName,
        storageKey: `raw:classroom-hub/seed-test/${ctx.spec.code.toLowerCase()}/${fileName}`,
        fileSizeBytes: BigInt(sizeKb * 1024),
        mimeType: mimeOf(fileName),
      })),
    });
  }
  ctx.lessonIds.set(l.title, lesson.id);
  ctx.stats.lessons++;
  if (status === LessonStatus.PUBLISHED && type !== LessonType.LABEL && !deletedAt) {
    // Thông báo học liệu mới (trừ "Văn bản và phương tiện"), rải theo thứ tự trong khóa
    const createdAt = lesson.publishedAt!;
    notify(ctx.allStudentIds, ctx.id, NotificationMessages.lessonPublished({ ...lesson, moduleTitle }), createdAt);
  }
  return { id: lesson.id, trackable: status === LessonStatus.PUBLISHED && type !== LessonType.LABEL };
}

function mimeOf(fileName: string): string {
  const ext = fileName.split('.').pop()?.toLowerCase();
  const map: Record<string, string> = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    zip: 'application/zip',
    html: 'text/html',
    css: 'text/css',
    csv: 'text/csv',
    sql: 'application/sql',
    ipynb: 'application/x-ipynb+json',
  };
  return map[ext ?? ''] ?? 'application/octet-stream';
}

// =============================================================================
// NGÂN HÀNG CÂU HỎI (+ nhãn kỹ năng)
// =============================================================================
async function seedQuestions(ctx: CourseContext) {
  const set = await prisma.questionSet.create({ data: { ownerId: ctx.ownerId, name: `${SET_PREFIX}${ctx.spec.code}` } });
  const skills = new Map<string, { id: string; name: string }>();
  for (const q of ctx.spec.questions ?? []) {
    let skill: { id: string; name: string } | null = null;
    if (q.skill) {
      if (!skills.has(q.skill)) {
        const row = await prisma.learningSkill.create({ data: { courseId: ctx.id, name: q.skill, key: q.skill.toLocaleLowerCase('vi') } });
        skills.set(q.skill, { id: row.id.toString(), name: q.skill });
      }
      skill = skills.get(q.skill)!;
    }
    const choices = q.choices.map((raw, i) => ({ content: raw.replace(/^\*/, ''), isCorrect: raw.startsWith('*'), orderIndex: i + 1 }));
    const correct = choices.filter((c) => c.isCorrect).length;
    const row = await prisma.questionBank.create({
      data: {
        ownerId: ctx.ownerId,
        setId: set.id,
        content: q.content,
        questionType: correct > 1 ? QuestionType.MULTIPLE : QuestionType.SINGLE,
        defaultScore: dec(1),
        status: q.retired ? QuestionStatus.RETIRED : QuestionStatus.ACTIVE,
        explanation: q.explanation ?? null,
        sourceLessonId: q.lesson ? (ctx.lessonIds.get(q.lesson) ?? null) : null,
        objectiveId: q.objective ? (ctx.objectiveIds[q.objective[0]]?.[q.objective[1]] ?? null) : null,
        choices: { create: choices },
      },
      include: { choices: { orderBy: { orderIndex: 'asc' } } },
    });
    ctx.questions.push({
      id: row.id,
      key: row.questionKey,
      version: row.version,
      content: row.content,
      type: row.questionType,
      difficulty: q.difficulty ?? 0,
      explanation: row.explanation,
      skill,
      choices: row.choices,
    });
  }
}

// =============================================================================
// BÀI TẬP + BÀI NỘP + CHẤM ĐIỂM
// =============================================================================
async function seedAssignment(ctx: CourseContext, moduleId: bigint, order: number, a: AssignmentSpec, moduleDeletedAt: Date | null) {
  const { rnd, spec } = ctx;
  const status = a.status ?? ActivityStatus.PUBLISHED;
  const maxScore = a.maxScore ?? 10;
  const openAt = dayAt(a.open, 7);
  const dueAt = a.dueHours !== undefined ? new Date(NOW.getTime() + a.dueHours * HOUR) : dayAt(a.due, 23, 59);
  const cutoffAt = a.cutoff !== undefined ? dayAt(a.cutoff, 23, 59) : null;
  const published = status !== ActivityStatus.DRAFT;
  const publishedAt = published ? minDate(new Date(openAt.getTime() - 2 * HOUR), ago(HOUR)) : null;
  const releasedAt = a.manualRelease === 'released' ? minDate(new Date(dueAt.getTime() + 6 * DAY), ago(DAY)) : null;
  const deletedAt = moduleDeletedAt ?? (a.deletedDaysAgo !== undefined ? ago(a.deletedDaysAgo * DAY) : null);

  const assignment = await prisma.assignment.create({
    data: {
      courseId: ctx.id,
      moduleId,
      createdBy: ctx.ownerId,
      title: a.title,
      description: sanitizeRichHtml(toHtml(a.description)) || null,
      maxScore: dec(maxScore),
      openAt,
      dueAt,
      cutoffAt,
      manualGradeRelease: a.manualRelease !== undefined,
      gradesReleasedAt: releasedAt,
      status,
      publishedAt,
      allowLateSubmission: a.allowLate ?? false,
      allowTextSubmission: a.text ?? true,
      allowFileSubmission: a.file ?? true,
      orderIndex: order,
      hiddenFromCourse: a.hidden ?? false,
      deletedAt,
      deletedBy: deletedAt ? ctx.ownerId : null,
      createdAt: minDate(publishedAt, ago(DAY)),
    },
  });
  if (deletedAt && !moduleDeletedAt) {
    await prisma.assignment.update({ where: { id: assignment.id }, data: { orderIndex: trashedOrderIndex(assignment.id) } });
    audit({ actorId: ctx.ownerId, action: AuditAction.ASSIGNMENT_DELETED, entityType: 'Assignment', entityId: assignment.id, before: { title: a.title }, after: { trashedAt: deletedAt.toISOString() }, at: deletedAt });
  }
  const gradeItem = await prisma.gradeItem.create({ data: { courseId: ctx.id, category: GradeCategory.ASSIGNMENT, assignmentId: assignment.id, maxScore: dec(maxScore) } });
  ctx.assignmentIds.set(a.title, assignment.id);
  ctx.stats.assignments++;
  if (published && !a.hidden) notify(ctx.allStudentIds, ctx.id, NotificationMessages.assignmentPublished(assignment), publishedAt!);

  // ---------- Hạn riêng ----------
  const overrideDue = new Map<string, { dueAt: Date; cutoffAt: Date | null }>();
  for (const o of a.overrides ?? []) {
    const member = ctx.members.find((m) => m.key === o.student);
    if (!member) continue;
    const oDue = o.due !== undefined ? dayAt(o.due, 23, 59) : dueAt;
    const oCutoff = o.cutoff !== undefined ? dayAt(o.cutoff, 23, 59) : null;
    overrideDue.set(o.student, { dueAt: oDue, cutoffAt: oCutoff });
    const created = await prisma.assignmentOverride.create({ data: { assignmentId: assignment.id, studentId: member.id, dueAt: oDue, cutoffAt: oCutoff, createdBy: ctx.ownerId, createdAt: ago(DAY) } });
    audit({ actorId: ctx.ownerId, action: AuditAction.OVERRIDE_CHANGED, entityType: 'Assignment', entityId: assignment.id, after: { studentId: member.id.toString(), dueAt: oDue.toISOString(), cutoffAt: oCutoff?.toISOString() ?? null, overrideId: created.id.toString() }, at: ago(DAY) });
    notify([member.id], ctx.id, {
      eventKey: buildNotificationEventKey(NotificationEventSeed.scheduleChanged(NotificationTarget.ASSIGNMENT, assignment.id, `override:${member.id}:${oDue.toISOString()}|${oCutoff?.toISOString() ?? 'none'}`)),
      type: NotificationType.ACTIVITY_UPDATED,
      title: `Bạn được gia hạn bài tập: ${a.title}`,
      message: [`Hạn nộp của bạn: ${formatVnDateTime(oDue)}`, oCutoff ? `Nhận bài trễ tới: ${formatVnDateTime(oCutoff)}` : null].filter(Boolean).join(' · '),
      targetType: NotificationTarget.ASSIGNMENT,
      targetId: assignment.id,
    }, ago(DAY));
  }

  if (!published || openAt > NOW || spec.status === CourseStatus.ACTIVE && (spec.schedule?.now ?? 1) <= 0) return;

  // ---------- Bài nộp ----------
  const duePassed = dueAt < NOW;
  const baseRate = a.submitRate ?? (duePassed ? 0.88 : 0.5);
  const gradedRate = a.gradedRate ?? (dueAt.getTime() < NOW.getTime() - 3 * DAY ? 1 : 0);
  const closedAt = status === ActivityStatus.CLOSED ? ago(DAY) : null;
  const skip = new Set(a.skip ?? []);
  const subs: { member: Member; submittedAt: Date; firstSubmittedAt: Date; isLate: boolean; content: string | null; file: string | null }[] = [];
  for (const m of ctx.members) {
    if (skip.has(m.key)) continue;
    if (rnd() >= clamp(baseRate + m.ability * 0.12, 0.03, 0.995)) continue;
    const own = overrideDue.get(m.key);
    const effDue = own?.dueAt ?? dueAt;
    const effCutoff = own?.cutoffAt ?? cutoffAt;
    const windowStart = maxDate(openAt, m.joinedAt);
    const hardEnd = minDate(m.until, closedAt, ago(10 * MINUTE));
    let submittedAt: Date;
    let isLate = false;
    const lateChance = (a.lateRate ?? 0.1) + (m.ability < -0.5 ? 0.15 : 0);
    if ((a.allowLate ?? false) && effDue < NOW && rnd() < lateChance) {
      const lateEnd = minDate(effCutoff ?? new Date(effDue.getTime() + 4 * DAY), hardEnd);
      if (lateEnd <= effDue) continue;
      submittedAt = between(rnd, new Date(effDue.getTime() + HOUR), lateEnd);
      isLate = true;
    } else {
      const end = minDate(effDue, hardEnd);
      if (end <= windowStart) continue;
      // Học viên giỏi nộp sớm, học viên yếu sát hạn
      const t = clamp(0.85 - m.ability * 0.25 + (rnd() - 0.5) * 0.3, 0.05, 0.99);
      submittedAt = new Date(Math.floor((windowStart.getTime() + t * (end.getTime() - windowStart.getTime())) / MINUTE) * MINUTE);
    }
    const allowText = a.text ?? true;
    const allowFile = a.file ?? true;
    const useText = allowText && (!allowFile || rnd() < 0.6);
    const useFile = allowFile && (!useText || rnd() < 0.4);
    const resubmitted = rnd() < 0.2;
    subs.push({
      member: m,
      submittedAt,
      firstSubmittedAt: resubmitted ? maxDate(windowStart, new Date(submittedAt.getTime() - (2 + rnd() * 30) * HOUR)) : submittedAt,
      isLate,
      content: useText ? ANSWERS[Math.floor(rnd() * (isLate ? ANSWERS.length : ANSWERS.length - 1))] : null,
      file: useFile ? `${m.key}-${spec.code.toLowerCase()}-bt${order}.${rnd() < 0.7 ? 'zip' : 'pdf'}` : null,
    });
  }
  if (!subs.length && !a.paperGrades) return;

  const created = subs.length
    ? await prisma.submission.createManyAndReturn({
        data: subs.map((s) => ({
          assignmentId: assignment.id,
          studentId: s.member.id,
          content: s.content ? sanitizeRichHtml(s.content) : null,
          isLate: s.isLate,
          submittedAt: s.submittedAt,
          firstSubmittedAt: s.firstSubmittedAt,
        })),
        select: { id: true, studentId: true },
      })
    : [];
  const submissionOf = new Map(created.map((s) => [s.studentId, s.id]));
  ctx.stats.submissions += created.length;
  const fileRows = subs.filter((s) => s.file).map((s) => ({
    parentType: ResourceParent.SUBMISSION,
    submissionId: submissionOf.get(s.member.id)!,
    uploadedBy: s.member.id,
    fileName: s.file!,
    storageKey: `raw:classroom-hub/seed-test/${spec.code.toLowerCase()}/submissions/${assignment.id}/${s.file}`,
    fileSizeBytes: BigInt(Math.floor(50 + rnd() * 4000) * 1024),
    mimeType: mimeOf(s.file!),
    createdAt: s.submittedAt,
  }));
  if (fileRows.length) await prisma.resource.createMany({ data: fileRows });

  // Giáo viên: thông báo bài nộp mới trong 2 ngày gần đây (gộp theo bài tập + giờ như SubmissionService)
  for (const s of subs.filter((x) => x.submittedAt.getTime() > NOW.getTime() - 2 * DAY)) {
    const name = USER_BY_KEY.get(s.member.key)?.fullName ?? 'Học viên';
    notify([ctx.ownerId], ctx.id, {
      eventKey: buildNotificationEventKey(NotificationEventSeed.submissionReceived(assignment.id, s.submittedAt.toISOString().slice(0, 13))),
      type: NotificationType.SUBMISSION_NEW,
      title: `Bài nộp mới: ${a.title}`,
      message: `${name} vừa ${s.firstSubmittedAt < s.submittedAt ? 'cập nhật bài nộp' : 'nộp bài'}${s.isLate ? ' (nộp trễ)' : ''}.`,
      targetType: NotificationTarget.ASSIGNMENT,
      targetId: assignment.id,
    }, s.submittedAt);
  }

  // ---------- Chấm điểm ----------
  const round = (x: number) => (maxScore >= 50 ? Math.round(x) : Math.round(x * 4) / 4);
  const graded = subs.filter(() => rnd() < gradedRate);
  const gradeRows: { member: Member; score: number; feedback: string | null; gradedAt: Date; paper: boolean; regrade: number | null }[] = [];
  let regradesLeft = a.regrades ?? 0;
  for (const s of graded) {
    let ratio = clamp(0.66 + s.member.ability * 0.14 + (rnd() - 0.5) * 0.22, 0.05, 1);
    if (s.isLate) ratio *= 0.85;
    if (rnd() < 0.03) ratio = 0;
    const score = round(ratio * maxScore);
    const gradedAt = minDate(new Date(maxDate(s.submittedAt, dueAt).getTime() + (0.5 + rnd() * 3) * DAY), ago(2 * HOUR));
    const regrade = regradesLeft-- > 0 ? Math.min(maxScore, score + round(maxScore * 0.1)) : null;
    gradeRows.push({ member: s.member, score, feedback: feedbackFor(score / maxScore, rnd), gradedAt, paper: false, regrade });
  }
  // Điểm nhập thẳng (nộp giấy): học viên không có bài nộp trên hệ thống
  const noSubmission = ctx.members.filter((m) => !submissionOf.has(m.id) && !m.until && !skip.has(m.key));
  for (const m of noSubmission.slice(0, a.paperGrades ?? 0)) {
    gradeRows.push({ member: m, score: round(maxScore * 0.7), feedback: '<p>Nộp bản giấy tại lớp.</p>', gradedAt: minDate(new Date(dueAt.getTime() + DAY), ago(HOUR)), paper: true, regrade: null });
  }
  if (!gradeRows.length) return;

  const grades = await prisma.grade.createManyAndReturn({
    data: gradeRows.map((g) => ({
      gradeItemId: gradeItem.id,
      studentId: g.member.id,
      score: dec(g.regrade ?? g.score),
      feedback: g.feedback ? sanitizeRichHtml(g.feedback) : null,
      gradingMethod: GradingMethod.MANUAL,
      gradedBy: ctx.ownerId,
      gradedAt: g.gradedAt,
    })),
    select: { id: true, studentId: true },
  });
  const gradeOf = new Map(grades.map((g) => [g.studentId, g.id]));
  ctx.stats.grades += grades.length;
  const histories: Prisma.GradeHistoryCreateManyInput[] = [];
  for (const g of gradeRows) {
    const feedback = g.feedback ? sanitizeRichHtml(g.feedback) : null;
    histories.push({
      gradeId: gradeOf.get(g.member.id)!,
      gradeItemId: gradeItem.id,
      studentId: g.member.id,
      oldScore: null,
      newScore: dec(g.score),
      newFeedback: feedback,
      actorType: ActorType.USER,
      actorId: ctx.ownerId,
      reason: g.paper ? 'Nhập điểm trực tiếp trong sổ điểm' : 'Chấm bài nộp',
      changedAt: g.gradedAt,
    });
    if (g.regrade !== null) {
      histories.push({
        gradeId: gradeOf.get(g.member.id)!,
        gradeItemId: gradeItem.id,
        studentId: g.member.id,
        oldScore: dec(g.score),
        newScore: dec(g.regrade),
        oldFeedback: feedback,
        newFeedback: feedback,
        actorType: ActorType.USER,
        actorId: ctx.ownerId,
        reason: 'Phúc khảo: cộng điểm phần trình bày',
        changedAt: minDate(new Date(g.gradedAt.getTime() + DAY), ago(HOUR)),
      });
    }
  }
  const historyRows = await prisma.gradeHistory.createManyAndReturn({ data: histories, select: { id: true, studentId: true, newScore: true, changedAt: true } });
  const graders = gradeRows.filter((g) => !g.paper).map((g) => g.member.id);
  if (graders.length) await prisma.submission.updateMany({ where: { assignmentId: assignment.id, studentId: { in: graders } }, data: { status: SubmissionStatus.GRADED } });

  // Thông báo điểm: chỉ khi học viên đã được xem điểm (không công bố thủ công, hoặc đã công bố)
  const visible = a.manualRelease === undefined || a.manualRelease === 'released';
  if (visible && published) {
    for (const h of historyRows) {
      const g = gradeRows.find((x) => x.member.id === h.studentId)!;
      const n = NotificationMessages.gradePosted({
        gradeHistoryId: h.id,
        activity: { kind: 'ASSIGNMENT', id: assignment.id, title: a.title },
        score: h.newScore!,
        maxScore: dec(maxScore),
        isUpdate: h.newScore!.toString() !== dec(g.score).toString(),
        feedback: g.feedback,
      });
      notify([h.studentId], ctx.id, n, releasedAt ? maxDate(releasedAt, h.changedAt) : h.changedAt);
    }
  }
  if (releasedAt) {
    audit({ actorId: ctx.ownerId, action: AuditAction.GRADES_RELEASED, entityType: 'Assignment', entityId: assignment.id, after: { releasedAt: releasedAt.toISOString(), grades: grades.length }, at: releasedAt });
  }
}

// =============================================================================
// ĐỀ KIỂM TRA + LƯỢT LÀM + ĐIỂM TỰ ĐỘNG
// =============================================================================
async function seedQuiz(ctx: CourseContext, moduleId: bigint, order: number, q: QuizSpec, moduleDeletedAt: Date | null) {
  const { rnd, spec } = ctx;
  const status = q.status ?? ActivityStatus.PUBLISHED;
  const scoring = q.scoring ?? true;
  const method = q.grading ?? AttemptGradingMethod.HIGHEST;
  const openAt = dayAt(q.open, 7);
  const dueAt = dayAt(q.due, 23, 59);
  const closedAt = q.closedDaysAgo !== undefined ? ago(q.closedDaysAgo * DAY) : null;
  const published = status !== ActivityStatus.DRAFT;
  const publishedAt = published ? minDate(new Date(openAt.getTime() - 3 * HOUR), ago(HOUR)) : null;
  const deletedAt = moduleDeletedAt ?? (q.deletedDaysAgo !== undefined ? ago(q.deletedDaysAgo * DAY) : null);
  const maxAttempts = q.maxAttempts ?? 1;

  const quiz = await prisma.quiz.create({
    data: {
      courseId: ctx.id,
      moduleId,
      createdBy: ctx.ownerId,
      title: q.title,
      instructions: sanitizeRichHtml(toHtml(q.instructions)) || null,
      openAt,
      dueAt,
      durationMinutes: q.duration ?? null,
      maxAttempts,
      scoringEnabled: scoring,
      answerReview: q.review ?? AnswerReviewMode.NEVER,
      allowResponseReview: q.responseReview ?? true,
      attemptGrading: method,
      shuffleQuestions: q.shuffleQuestions ?? false,
      shuffleChoices: q.shuffleChoices ?? false,
      orderIndex: order,
      status,
      publishedAt,
      closedAt,
      hiddenFromCourse: q.hidden ?? false,
      deletedAt,
      deletedBy: deletedAt ? ctx.ownerId : null,
      createdAt: minDate(publishedAt, ago(DAY)),
    },
  });
  if (deletedAt && !moduleDeletedAt) {
    await prisma.quiz.update({ where: { id: quiz.id }, data: { orderIndex: trashedOrderIndex(quiz.id) } });
    audit({ actorId: ctx.ownerId, action: AuditAction.QUIZ_DELETED, entityType: 'Quiz', entityId: quiz.id, before: { title: q.title }, after: { trashedAt: deletedAt.toISOString() }, at: deletedAt });
  }
  ctx.quizIds.set(q.title, quiz.id);
  ctx.stats.quizzes++;

  // Câu hỏi của đề: snapshot đóng băng như QuizService.buildSnapshot (+ nhãn kỹ năng)
  const items: { id: bigint; position: number; maxScore: Prisma.Decimal; snapshot: Prisma.InputJsonObject; difficulty: number; creditAll: boolean; correct: bigint[]; wrong: bigint[]; type: QuestionType }[] = [];
  let total = new Prisma.Decimal(0);
  for (const [i, qi] of q.questions.entries()) {
    const question = ctx.questions[qi];
    if (!question) throw new Error(`Seed ${spec.code}: đề "${q.title}" tham chiếu câu hỏi #${qi} không tồn tại`);
    const score = dec(q.scores?.[i] ?? 1);
    const snapshot: Prisma.InputJsonObject = {
      questionId: question.id.toString(),
      questionKey: question.key,
      version: question.version,
      content: question.content,
      questionType: question.type,
      defaultScore: formatScore(score),
      ...(question.explanation ? { explanation: question.explanation } : {}),
      ...(question.skill ? { skill: question.skill } : {}),
      choices: question.choices.map((c) => ({ id: c.id.toString(), content: c.content, isCorrect: c.isCorrect, orderIndex: c.orderIndex })),
    };
    const creditAll = q.creditAll === i;
    const row = await prisma.quizQuestion.create({ data: { quizId: quiz.id, questionId: question.id, orderIndex: i + 1, maxScore: score, questionSnapshot: snapshot, creditAll } });
    items.push({
      id: row.id,
      position: i + 1,
      maxScore: score,
      snapshot,
      difficulty: question.difficulty,
      creditAll,
      correct: question.choices.filter((c) => c.isCorrect).map((c) => c.id),
      wrong: question.choices.filter((c) => !c.isCorrect).map((c) => c.id),
      type: question.type,
    });
    total = total.plus(score);
  }
  const gradeItem = scoring
    ? await prisma.gradeItem.create({ data: { courseId: ctx.id, category: GradeCategory.QUIZ, quizId: quiz.id, maxScore: published ? total : dec(0) } })
    : null;
  if (published && !q.hidden) notify(ctx.allStudentIds, ctx.id, NotificationMessages.quizPublished(quiz), publishedAt!);
  if (q.creditAll !== undefined) {
    audit({ actorId: ctx.ownerId, action: AuditAction.QUIZ_REGRADED, entityType: 'Quiz', entityId: quiz.id, after: { quizQuestionId: items[q.creditAll].id.toString(), mode: 'CREDIT_ALL' }, at: minDate(new Date(dueAt.getTime() + DAY), ago(HOUR)) });
  }

  // ---------- Hạn riêng / thêm lượt / thêm phút ----------
  const overrides = new Map<string, { extraAttempts: number; extraMinutes: number; dueAt: Date | null }>();
  for (const o of q.overrides ?? []) {
    const member = ctx.members.find((m) => m.key === o.student);
    if (!member) continue;
    const oDue = o.due !== undefined ? dayAt(o.due, 23, 59) : null;
    overrides.set(o.student, { extraAttempts: o.extraAttempts ?? 0, extraMinutes: o.extraMinutes ?? 0, dueAt: oDue });
    const row = await prisma.quizOverride.create({ data: { quizId: quiz.id, studentId: member.id, extraAttempts: o.extraAttempts ?? 0, extraMinutes: o.extraMinutes ?? 0, dueAt: oDue, createdBy: ctx.ownerId, createdAt: ago(DAY) } });
    audit({ actorId: ctx.ownerId, action: AuditAction.OVERRIDE_CHANGED, entityType: 'QuizOverride', entityId: row.id, after: { quizId: quiz.id.toString(), studentId: member.id.toString(), extraAttempts: o.extraAttempts ?? 0, extraMinutes: o.extraMinutes ?? 0, dueAt: oDue?.toISOString() ?? null }, at: ago(DAY) });
  }

  if (!published || openAt > NOW) return;

  // ---------- Lượt làm ----------
  const participation = q.participation ?? (dueAt < NOW ? 0.92 : 0.6);
  const retakeRate = q.retakeRate ?? (maxAttempts > 1 ? 0.25 : 0);
  const skip = new Set([...(q.skip ?? []), ...(q.inProgress ?? []), ...(q.expired ?? [])]);
  type Plan = { member: Member; number: number; startedAt: Date; deadlineAt: Date | null; submittedAt: Date | null; status: AttemptStatus; answerUpTo: number };
  const plans: Plan[] = [];
  const durationOf = (m: Member) => (q.duration ? q.duration + (overrides.get(m.key)?.extraMinutes ?? 0) : null);
  const effDueOf = (m: Member) => overrides.get(m.key)?.dueAt ?? dueAt;

  for (const m of ctx.members) {
    if (skip.has(m.key)) continue;
    if (rnd() >= clamp(participation + m.ability * 0.08, 0, 1)) continue;
    const allowed = maxAttempts + (overrides.get(m.key)?.extraAttempts ?? 0);
    let count = 1;
    while (count < allowed && rnd() < retakeRate) count++;
    const end = minDate(effDueOf(m), closedAt, m.until, ago(2 * HOUR));
    const start = maxDate(openAt, m.joinedAt);
    if (end <= start) continue;
    let cursor = start;
    for (let n = 1; n <= count; n++) {
      const slot = between(rnd, cursor, new Date(cursor.getTime() + (end.getTime() - cursor.getTime()) / (count - n + 1)));
      const used = (durationOf(m) ?? 40) * (0.35 + rnd() * 0.6) * MINUTE;
      const deadline = durationOf(m) ? minDate(new Date(slot.getTime() + durationOf(m)! * MINUTE), effDueOf(m)) : effDueOf(m);
      const submittedAt = minDate(new Date(slot.getTime() + used), deadline, end);
      if (submittedAt <= slot) break;
      plans.push({ member: m, number: n, startedAt: slot, deadlineAt: deadline, submittedAt, status: AttemptStatus.GRADED, answerUpTo: items.length });
      cursor = new Date(submittedAt.getTime() + 10 * MINUTE);
      if (cursor >= end) break;
    }
  }
  // Đang làm dở (còn hạn) và đã hết giờ nhưng chưa nộp (hệ thống sẽ tự chốt)
  for (const [keys, expired] of [[q.inProgress ?? [], false], [q.expired ?? [], true]] as const) {
    for (const key of keys) {
      const m = ctx.members.find((x) => x.key === key);
      if (!m || m.until) continue;
      const duration = durationOf(m) ?? 30;
      const startedAt = expired ? ago((duration + 25) * MINUTE) : ago(Math.min(8, duration / 3) * MINUTE);
      const deadlineAt = q.duration ? minDate(new Date(startedAt.getTime() + duration * MINUTE), effDueOf(m)) : effDueOf(m);
      plans.push({ member: m, number: 1, startedAt, deadlineAt, submittedAt: null, status: AttemptStatus.IN_PROGRESS, answerUpTo: Math.ceil(items.length / 2) });
    }
  }
  if (!plans.length) return;

  const attempts = await prisma.quizAttempt.createManyAndReturn({
    data: plans.map((p) => ({
      quizId: quiz.id,
      studentId: p.member.id,
      attemptNumber: p.number,
      status: p.status,
      startedAt: p.startedAt,
      deadlineAt: p.deadlineAt,
      submittedAt: p.submittedAt,
      gradedAt: p.submittedAt,
      createdAt: p.startedAt,
    })),
    select: { id: true, studentId: true, attemptNumber: true },
  });
  const attemptId = (p: Plan) => attempts.find((a) => a.studentId === p.member.id && a.attemptNumber === p.number)!.id;
  ctx.stats.attempts += attempts.length;

  // Câu hỏi của từng lượt: thứ tự câu / đáp án có thể bị đảo (giống lúc bắt đầu làm bài)
  const aqRows: Prisma.AttemptQuestionCreateManyInput[] = [];
  const shuffled = <T>(list: T[]) => {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  };
  for (const p of plans) {
    const ordered = q.shuffleQuestions ? shuffled(items) : items;
    ordered.forEach((it, idx) => {
      const snap = it.snapshot as { choices: Prisma.InputJsonObject[] };
      const snapshot = q.shuffleChoices ? { ...it.snapshot, choices: shuffled(snap.choices) } : it.snapshot;
      aqRows.push({ attemptId: attemptId(p), quizQuestionId: it.id, orderIndex: idx + 1, maxScore: it.maxScore, questionSnapshot: snapshot });
    });
  }
  const attemptQuestions = await prisma.attemptQuestion.createManyAndReturn({ data: aqRows, select: { id: true, attemptId: true, quizQuestionId: true, orderIndex: true } });

  // Trả lời + chấm bằng đúng hàm chấm của hệ thống
  const planByAttempt = new Map(plans.map((p) => [attemptId(p), p]));
  const itemById = new Map(items.map((it) => [it.id, it]));
  const answers: { attemptQuestionId: bigint; isCorrect: boolean | null; awardedScore: Prisma.Decimal | null; answeredAt: Date; choices: bigint[] }[] = [];
  const totals = new Map<bigint, Prisma.Decimal>();
  for (const aq of attemptQuestions) {
    const p = planByAttempt.get(aq.attemptId)!;
    const it = itemById.get(aq.quizQuestionId)!;
    if (aq.orderIndex > p.answerUpTo) continue;
    // Lượt sau làm tốt hơn lượt trước một chút
    const pCorrect = sigmoid(1.3 * (p.member.ability + 0.35 * (p.number - 1)) - it.difficulty + 0.5);
    let chosen: bigint[];
    if (rnd() < pCorrect) chosen = it.correct;
    else if (it.type === QuestionType.MULTIPLE && it.correct.length > 1 && rnd() < 0.5) chosen = it.correct.slice(0, -1); // chọn thiếu
    else chosen = it.wrong.length ? [it.wrong[Math.floor(rnd() * it.wrong.length)]] : it.correct;
    const answeredAt = p.submittedAt ? between(rnd, p.startedAt, p.submittedAt) : between(rnd, p.startedAt, minDate(p.deadlineAt, NOW));
    if (p.status === AttemptStatus.IN_PROGRESS) {
      answers.push({ attemptQuestionId: aq.id, isCorrect: null, awardedScore: null, answeredAt, choices: chosen });
      continue;
    }
    const graded = gradeQuestion(parseSnapshot(it.snapshot), chosen.map(String), it.maxScore, { creditAll: it.creditAll });
    answers.push({ attemptQuestionId: aq.id, isCorrect: graded.isCorrect, awardedScore: graded.awardedScore, answeredAt, choices: chosen });
    totals.set(aq.attemptId, (totals.get(aq.attemptId) ?? new Prisma.Decimal(0)).plus(graded.awardedScore));
  }
  const answerRows = await prisma.attemptAnswer.createManyAndReturn({
    data: answers.map(({ choices: _c, ...a }) => a),
    select: { id: true, attemptQuestionId: true },
  });
  const answerOf = new Map(answerRows.map((a) => [a.attemptQuestionId, a.id]));
  await prisma.attemptAnswerChoice.createMany({ data: answers.flatMap((a) => a.choices.map((choiceId) => ({ attemptAnswerId: answerOf.get(a.attemptQuestionId)!, choiceId }))) });
  // Câu bỏ trống trong lượt đã nộp: vẫn chấm 0 điểm (như gradeAndFinalize)
  for (const p of plans.filter((x) => x.status === AttemptStatus.GRADED)) {
    const id = attemptId(p);
    const total = totals.get(id) ?? new Prisma.Decimal(0);
    await prisma.quizAttempt.update({ where: { id }, data: { totalScore: total } });
  }

  // ---------- Điểm ghi sổ (AUTO) theo chính sách của đề ----------
  if (!gradeItem) return;
  const byStudent = new Map<bigint, { attemptNumber: number; totalScore: Prisma.Decimal | null; submittedAt: Date }[]>();
  for (const p of plans.filter((x) => x.status === AttemptStatus.GRADED)) {
    const list = byStudent.get(p.member.id) ?? [];
    list.push({ attemptNumber: p.number, totalScore: totals.get(attemptId(p)) ?? new Prisma.Decimal(0), submittedAt: p.submittedAt! });
    byStudent.set(p.member.id, list);
  }
  const autoRows: { studentId: bigint; score: Prisma.Decimal; at: Date }[] = [];
  for (const [studentId, list] of byStudent) {
    const agg = aggregateAttemptScores(method, list)!;
    const capped = agg.greaterThan(gradeItem.maxScore) ? gradeItem.maxScore : agg;
    autoRows.push({ studentId, score: capped, at: list[list.length - 1].submittedAt });
  }
  if (!autoRows.length) return;
  const grades = await prisma.grade.createManyAndReturn({
    data: autoRows.map((r) => ({ gradeItemId: gradeItem.id, studentId: r.studentId, score: r.score, gradingMethod: GradingMethod.AUTO, gradedBy: null, gradedAt: r.at })),
    select: { id: true, studentId: true },
  });
  ctx.stats.grades += grades.length;
  const gradeOf = new Map(grades.map((g) => [g.studentId, g.id]));
  await prisma.gradeHistory.createMany({
    data: autoRows.map((r) => ({ gradeId: gradeOf.get(r.studentId)!, gradeItemId: gradeItem.id, studentId: r.studentId, oldScore: null, newScore: r.score, actorType: ActorType.SYSTEM, reason: 'Chấm tự động đề kiểm tra', changedAt: r.at })),
  });

  // Học viên đã xem đáp án (đề cho xem sau khi đóng, đã qua hạn)
  if ((q.review ?? AnswerReviewMode.NEVER) === AnswerReviewMode.AFTER_CLOSE && dueAt < NOW) {
    const viewers = [...byStudent.keys()].filter(() => rnd() < 0.6);
    if (viewers.length) await prisma.quizAnswerReveal.createMany({ data: viewers.map((studentId) => ({ quizId: quiz.id, studentId, revealedAt: minDate(new Date(dueAt.getTime() + DAY), ago(HOUR)) })) });
  }

  // Giáo viên sửa tay điểm (MANUAL ghi đè điểm tự động)
  for (const mg of q.manualGrades ?? []) {
    const member = ctx.members.find((m) => m.key === mg.student);
    if (!member) continue;
    const score = dec(Math.min(mg.score, Number(gradeItem.maxScore)));
    const feedback = mg.feedback ? sanitizeRichHtml(toHtml(mg.feedback)) : null;
    const at = minDate(new Date(dueAt.getTime() + 2 * DAY), ago(HOUR));
    const existing = autoRows.find((r) => r.studentId === member.id);
    const grade = await prisma.grade.upsert({
      where: { uk_grades_grade_item_student: { gradeItemId: gradeItem.id, studentId: member.id } },
      create: { gradeItemId: gradeItem.id, studentId: member.id, score, feedback, gradingMethod: GradingMethod.MANUAL, gradedBy: ctx.ownerId, gradedAt: at },
      update: { score, feedback, gradingMethod: GradingMethod.MANUAL, gradedBy: ctx.ownerId, gradedAt: at },
    });
    const history = await prisma.gradeHistory.create({
      data: { gradeId: grade.id, gradeItemId: gradeItem.id, studentId: member.id, oldScore: existing?.score ?? null, newScore: score, newFeedback: feedback, actorType: ActorType.USER, actorId: ctx.ownerId, reason: mg.reason, changedAt: at },
    });
    notify([member.id], ctx.id, NotificationMessages.gradePosted({ gradeHistoryId: history.id, activity: { kind: 'QUIZ', id: quiz.id, title: q.title }, score, maxScore: gradeItem.maxScore, isUpdate: !!existing, feedback }), at);
  }
}

// =============================================================================
// LỊCH, THÔNG BÁO LỚP, AI
// =============================================================================
async function seedCourseEvents(ctx: CourseContext) {
  for (const ev of ctx.spec.events ?? []) {
    const startAt = dayAt(ev.day, ev.hour ?? 9);
    const endAt = new Date(startAt.getTime() + (ev.minutes ?? 0) * MINUTE);
    const link =
      ev.link?.type === 'LESSON'
        ? { linkedLessonId: ctx.lessonIds.get(ev.link.title) }
        : ev.link?.type === 'ASSIGNMENT'
          ? { linkedAssignmentId: ctx.assignmentIds.get(ev.link.title) }
          : ev.link?.type === 'QUIZ'
            ? { linkedQuizId: ctx.quizIds.get(ev.link.title) }
            : {};
    if (ev.link && !Object.values(link)[0]) throw new Error(`Seed ${ctx.spec.code}: sự kiện "${ev.title}" liên kết tới "${ev.link.title}" không tồn tại`);
    const createdAt = minDate(new Date(startAt.getTime() - 3 * DAY), ago(10 * HOUR));
    const event = await prisma.calendarEvent.create({
      data: { courseId: ctx.id, createdBy: ctx.ownerId, scope: CalendarEventScope.COURSE, itemType: CalendarItemType.EVENT, title: ev.title, description: ev.description ?? null, location: ev.location ?? null, startAt, endAt, sourceType: EventSource.MANUAL, createdAt, ...link },
    });
    notify(ctx.allStudentIds, ctx.id, NotificationMessages.courseEventCreated(event), createdAt);
    if (ev.cancelled) {
      const cancelledAt = ago(5 * HOUR);
      notify(ctx.allStudentIds, ctx.id, NotificationMessages.courseEventCancelled(event), cancelledAt);
      audit({ actorId: ctx.ownerId, action: AuditAction.CALENDAR_EVENT_DELETED, entityType: 'CalendarEvent', entityId: event.id, before: { title: ev.title, startAt: startAt.toISOString() }, at: cancelledAt });
      await prisma.calendarEvent.delete({ where: { id: event.id } });
    }
  }
}

async function seedAnnouncements(ctx: CourseContext) {
  for (const a of ctx.spec.announcements ?? []) {
    const createdAt = ago(a.hoursAgo * HOUR);
    const content = sanitizeRichHtml(a.content);
    const row = await prisma.announcement.create({
      data: { courseId: ctx.id, authorId: ctx.ownerId, title: a.title, content, status: a.cancelled ? AnnouncementStatus.CANCELLED : AnnouncementStatus.ACTIVE, createdAt, updatedAt: a.cancelled ? ago(2 * HOUR) : createdAt },
    });
    if (a.cancelled) {
      audit({ actorId: ctx.ownerId, action: AuditAction.ANNOUNCEMENT_CANCELLED, entityType: 'Announcement', entityId: row.id, before: { status: AnnouncementStatus.ACTIVE }, after: { status: AnnouncementStatus.CANCELLED }, at: ago(2 * HOUR) });
      continue;
    }
    notify(ctx.allStudentIds, ctx.id, {
      eventKey: buildNotificationEventKey(`announcement:new:${row.id}`),
      type: NotificationType.ANNOUNCEMENT_NEW,
      title: `Thông báo lớp: ${a.title}`,
      message: htmlToPlainText(content),
      targetType: NotificationTarget.ANNOUNCEMENT,
      targetId: row.id,
    }, createdAt);
  }
}

async function seedAiDrafts(ctx: CourseContext) {
  const log = await prisma.aiRequestLog.create({
    data: { userId: ctx.ownerId, feature: AiFeature.AI_1, provider: 'gemini', model: 'gemini-2.5-flash', resolvedModel: 'gemini-2.5-flash', promptVersion: AI_PROMPT_VERSION, source: { courseId: ctx.id.toString() }, status: AiRequestStatus.SUCCESS, attemptCount: 1, inputTokens: 3120, outputTokens: 1460, usageComplete: true, createdAt: ago(3 * HOUR), finishedAt: ago(3 * HOUR - 9000), durationMs: 9000 },
  });
  const set = await prisma.questionSet.findFirstOrThrow({ where: { ownerId: ctx.ownerId, name: `${SET_PREFIX}${ctx.spec.code}` } });
  for (const [i, d] of (ctx.spec.aiDrafts ?? []).entries()) {
    const lessonId = ctx.lessonIds.get(d.lesson);
    if (!lessonId) throw new Error(`Seed ${ctx.spec.code}: câu hỏi AI tham chiếu bài học "${d.lesson}" không tồn tại`);
    const choices = d.choices.map((raw) => ({ content: raw.replace(/^\*/, ''), isCorrect: raw.startsWith('*') }));
    const type = choices.filter((c) => c.isCorrect).length > 1 ? QuestionType.MULTIPLE : QuestionType.SINGLE;
    const status = d.status ? AiDraftStatus[d.status] : AiDraftStatus.PENDING;
    let questionId: bigint | null = null;
    if (status === AiDraftStatus.ACCEPTED) {
      const q = await prisma.questionBank.create({
        data: { ownerId: ctx.ownerId, setId: set.id, content: d.content, questionType: type, explanation: d.explanation, sourceLessonId: lessonId, choices: { create: choices.map((c, idx) => ({ ...c, orderIndex: idx + 1 })) } },
      });
      questionId = q.id;
    }
    await prisma.aiQuestionDraft.create({
      data: { ownerId: ctx.ownerId, lessonId, aiRequestId: log.id, questionType: type, content: d.content, choices, explanation: d.explanation, status, edited: d.edited ?? false, questionId, createdAt: new Date(log.createdAt.getTime() + i * 1000), reviewedAt: status === AiDraftStatus.PENDING ? null : ago(HOUR) },
    });
  }
}

/** Nhật ký gọi AI đủ trạng thái cho trang thống kê AI của quản trị viên */
async function seedAiLogs(ids: Ids) {
  const gv1 = ids.get('gv1')!;
  const gv2 = ids.get('gv2')!;
  const rows: Prisma.AiRequestLogCreateManyInput[] = [];
  const features = [AiFeature.AI_1, AiFeature.AI_3, AiFeature.GV_1, AiFeature.GV_2];
  const rnd = createRandom(7);
  for (let i = 0; i < 40; i++) {
    const createdAt = ago((i * 0.7 + rnd()) * DAY);
    const r = rnd();
    const status = r < 0.75 ? AiRequestStatus.SUCCESS : r < 0.87 ? AiRequestStatus.FAILED : r < 0.95 ? AiRequestStatus.REJECTED : AiRequestStatus.INTERRUPTED;
    const ok = status === AiRequestStatus.SUCCESS;
    const durationMs = Math.floor(2000 + rnd() * 25_000);
    rows.push({
      userId: i % 3 === 0 ? gv2 : gv1,
      feature: features[i % features.length],
      provider: i % 9 === 0 ? 'openai-compatible' : 'gemini',
      model: 'gemini-2.5-flash',
      resolvedModel: ok ? 'gemini-2.5-flash' : null,
      promptVersion: AI_PROMPT_VERSION,
      status,
      errorCode: status === AiRequestStatus.FAILED ? 'PROVIDER_TIMEOUT' : status === AiRequestStatus.REJECTED ? 'QUOTA_EXCEEDED' : null,
      attemptCount: ok ? 1 : 2,
      inputTokens: ok ? Math.floor(1500 + rnd() * 6000) : null,
      outputTokens: ok ? Math.floor(400 + rnd() * 2500) : null,
      usageComplete: ok,
      createdAt,
      finishedAt: new Date(createdAt.getTime() + durationMs),
      durationMs,
    });
  }
  await prisma.aiRequestLog.createMany({ data: rows });
}

async function seedPersonalEvents(ids: Ids) {
  const courses = await prisma.course.findMany({ where: { courseCode: { in: COURSES.map((c) => c.code) } }, select: { id: true, courseCode: true } });
  const byCode = new Map(courses.map((c) => [c.courseCode, c.id]));
  await prisma.calendarEvent.createMany({
    data: PERSONAL_EVENTS.map((ev) => {
      const startAt = dayAt(ev.day, ev.hour ?? 9);
      return {
        courseId: null,
        tagCourseId: ev.tagCourse ? (byCode.get(ev.tagCourse) ?? null) : null,
        createdBy: ids.get(ev.user)!,
        scope: CalendarEventScope.PERSONAL,
        itemType: ev.task ? CalendarItemType.TASK : CalendarItemType.EVENT,
        title: ev.title,
        description: ev.description ?? null,
        location: ev.location ?? null,
        isCompleted: ev.done ?? false,
        startAt,
        endAt: new Date(startAt.getTime() + (ev.minutes ?? 0) * MINUTE),
        sourceType: EventSource.MANUAL,
      };
    }),
  });
}

/** Nhật ký quản trị: khóa tài khoản, mời giáo viên, đặt lại mật khẩu, đăng nhập sai… */
function seedAdminAudits(ids: Ids) {
  const admin = ids.get('admin')!;
  audit({ actorId: admin, action: AuditAction.USER_STATUS_CHANGED, entityType: 'User', entityId: ids.get('gv4')!, before: { status: UserStatus.ACTIVE }, after: { status: UserStatus.LOCKED, reason: USER_BY_KEY.get('gv4')!.lockReason }, at: ago(9 * DAY) });
  audit({ actorId: admin, action: AuditAction.USER_STATUS_CHANGED, entityType: 'User', entityId: ids.get('hv.khoa')!, before: { status: UserStatus.ACTIVE }, after: { status: UserStatus.LOCKED, reason: USER_BY_KEY.get('hv.khoa')!.lockReason }, at: ago(4 * DAY) });
  audit({ actorId: admin, action: AuditAction.USER_INVITED, entityType: 'User', entityId: ids.get('gv5')!, after: { email: USER_BY_KEY.get('gv5')!.email, role: UserRole.TEACHER }, at: ago(DAY) });
  audit({ actorId: admin, action: AuditAction.USER_FORCE_PASSWORD_RESET, entityType: 'User', entityId: ids.get('hv.doimk')!, after: { mustChangePassword: true }, at: ago(2 * DAY) });
  for (let i = 0; i < 4; i++) {
    audit({ actorId: ids.get('hv002')!, action: AuditAction.LOGIN_FAILED, entityType: 'User', entityId: ids.get('hv002')!, after: { reason: 'INVALID_PASSWORD' }, at: ago((3 + i * 0.01) * HOUR) });
  }
  audit({ actorId: ids.get('hv001')!, action: AuditAction.LOGIN_SUCCEEDED, entityType: 'User', entityId: ids.get('hv001')!, at: ago(HOUR) });
  // Cảnh báo hệ thống (thông báo không thuộc khóa học nào)
  notify([ids.get('admin')!, ids.get('gv1')!, ids.get('hv001')!], null, {
    eventKey: buildNotificationEventKey('seed-test:system:maintenance'),
    type: NotificationType.SYSTEM_ALERT,
    title: 'Bảo trì hệ thống đêm Chủ nhật',
    message: 'Hệ thống tạm ngưng từ 23:00 đến 23:30 Chủ nhật này để nâng cấp. Vui lòng lưu bài làm trước thời gian trên.',
    targetType: null,
    targetId: null,
  }, ago(20 * HOUR));
}

// =============================================================================
// CHẠY
// =============================================================================
/** Khóa học trùng mã với danh mục nhưng KHÔNG thuộc tài khoản kiểm thử → dữ liệu thật, tuyệt đối không xóa */
async function assertNoForeignCourses() {
  const foreign = await prisma.course.findMany({
    where: { courseCode: { in: COURSES.map((c) => c.code) }, owner: { email: { not: { endsWith: `@${EMAIL_DOMAIN}` } } } },
    select: { courseCode: true },
  });
  if (foreign.length) {
    throw new Error(`Mã khóa học ${foreign.map((c) => c.courseCode).join(', ')} đang thuộc tài khoản thật — dừng để không xóa nhầm dữ liệu.`);
  }
}

/** Gỡ toàn bộ dữ liệu kiểm thử: 12 khóa học + tài khoản @eduhub.test (tài khoản còn dính dữ liệu ở khóa thật thì khóa lại) */
async function removeAll() {
  const users = await prisma.user.findMany({ where: { email: { endsWith: `@${EMAIL_DOMAIN}` } }, select: { id: true, email: true } });
  await cleanup(new Map(users.map((u) => [u.email, u.id])));
  let deleted = 0;
  const locked: string[] = [];
  for (const u of users) {
    try {
      await prisma.user.delete({ where: { id: u.id } });
      deleted++;
    } catch {
      // Còn bài nộp / điểm / nội dung ở khóa học khác → không xóa được: khóa tài khoản và bỏ mật khẩu công khai
      await prisma.user.update({ where: { id: u.id }, data: { status: UserStatus.LOCKED, passwordHash: null, lockReason: 'Tài khoản kiểm thử đã gỡ' } });
      await prisma.refreshToken.updateMany({ where: { userId: u.id, revoked: false }, data: { revoked: true, revokedAt: new Date() } });
      locked.push(u.email);
    }
  }
  console.log(`🧹 Đã gỡ dữ liệu kiểm thử: xóa ${deleted} tài khoản${locked.length ? `, khóa ${locked.length} tài khoản còn dữ liệu ở khóa học khác (${locked.join(', ')})` : ''}.`);
}

async function main() {
  const args = process.argv.slice(2);
  // Mật khẩu công khai trong repo + xóa / tạo lại dữ liệu → production chỉ chạy khi chủ động thêm --allow-production
  if (process.env.NODE_ENV === 'production' && (!args.includes('--allow-production') || args.includes('--if-empty'))) {
    if (args.includes('--if-empty')) return;
    console.error('❌ Từ chối chạy seed kiểm thử khi NODE_ENV=production. Chỉ dùng cho DEMO: thêm cờ --allow-production.');
    process.exitCode = 1;
    return;
  }
  if (args.includes('--remove')) {
    await assertNoForeignCourses();
    await removeAll();
    return;
  }
  if (args.includes('--excel')) {
    const file = await exportExcel(prisma);
    console.log(`📊 Đã xuất file Excel: ${file}`);
    return;
  }
  if (args.includes('--if-empty')) {
    if (process.env.SEED_AUTO === 'false') return;
    if ((await prisma.user.count()) > 0) return;
    console.log('🆕 CSDL chưa có dữ liệu → tự động nạp bộ dữ liệu kiểm thử (tắt bằng SEED_AUTO=false)…');
  }

  await assertNoForeignCourses();
  const started = Date.now();
  console.log(`🌱 Seed dữ liệu kiểm thử — mốc thời gian: ${formatVnDateTime(NOW)}`);
  const ids = await seedUsers();
  console.log(`✅ ${USERS.length} tài khoản (@${EMAIL_DOMAIN})`);
  await cleanup(ids);

  for (const spec of COURSES) await seedCourse(spec, ids);
  await seedPersonalEvents(ids);
  await seedAiLogs(ids);
  seedAdminAudits(ids);

  await prisma.auditLog.createMany({ data: audits });
  notifications.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  let notified = 0;
  for (let i = 0; i < notifications.length; i += 2000) {
    notified += (await prisma.notification.createMany({ data: notifications.slice(i, i + 2000), skipDuplicates: true })).count;
  }
  console.log(`✅ ${notified} thông báo, ${audits.length} dòng nhật ký hệ thống, ${PERSONAL_EVENTS.length} lịch cá nhân`);

  // File hướng dẫn sinh tại máy (không commit); lỗi khi ghi file (vd. đang mở trong Excel) không làm hỏng seed
  let excel = '';
  try {
    excel = await exportExcel(prisma);
  } catch (e) {
    console.warn(`⚠️  Không ghi được file Excel hướng dẫn (đang mở trong Excel?): ${(e as Error).message}`);
  }

  console.log(`
🎉 Xong sau ${((Date.now() - started) / 1000).toFixed(1)} giây. Mật khẩu chung: ${PASSWORD}

  admin@${EMAIL_DOMAIN}     Quản trị viên
  gv1@${EMAIL_DOMAIN}       Giáo viên chính (WEBT26A — khóa đủ mọi trạng thái)
  hv001@${EMAIL_DOMAIN}     Học viên tiêu biểu (10 khóa)
  hv.moi@${EMAIL_DOMAIN}    Học viên chưa vào lớp nào (test tham gia bằng mã)

  Danh sách đầy đủ + kịch bản kiểm thử: ${excel || 'chạy "npm run seed:test:excel" để xuất'}
`);
}

main()
  .catch((e) => {
    console.error('❌ Lỗi khi seed dữ liệu kiểm thử:', e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
