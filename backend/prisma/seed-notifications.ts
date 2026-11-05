/**
 * Dữ liệu mẫu cho CH-146 (thông báo): thông báo lớp + thông báo của sinh viên, sinh ra từ chính dữ liệu môn học mẫu
 * (bài tập, đề kiểm tra, học liệu, sự kiện, điểm) bằng đúng hàm soạn nội dung / khóa chống trùng của hệ thống thật.
 * Gọi sau khi seed xong các môn học (seed.ts). Thông báo / thông báo lớp có FK cascade theo khóa học
 * nên chạy lại seed (xóa môn mẫu) sẽ tự dọn bản cũ.
 */
import type { PrismaClient } from '../src/generated/prisma/client.js';
import {
  ActivityStatus,
  AnnouncementStatus,
  CalendarEventScope,
  CalendarItemType,
  EventSource,
  GradingMethod,
  LessonStatus,
  LessonType,
  NotificationType,
} from '../src/generated/prisma/enums.js';
import { NotificationMessages } from '../src/modules/notification/notification-messages.js';
import {
  buildNotificationEventKey,
  MESSAGE_MAX_LENGTH,
  NotificationTarget,
  TITLE_MAX_LENGTH,
  truncateText,
} from '../src/modules/notification/notification.constants.js';
import { htmlToPlainText, sanitizeRichHtml } from '../src/modules/learning-content/utils/html-sanitizer.js';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);

/** Thông báo lớp mẫu theo mã môn: đăng cách đây `hoursAgo` giờ */
const SEED_ANNOUNCEMENTS: Record<string, { title: string; content: string; hoursAgo: number }[]> = {
  WEBNC26A: [
    {
      title: 'Lịch kiểm tra giữa kỳ',
      content:
        '<p>Bài kiểm tra giữa kỳ làm <b>trực tuyến trên hệ thống</b>, thời gian 45 phút. ' +
        'Các bạn ôn lại Chương 1 – 3 và làm thử đề luyện tập trước nhé.</p>',
      hoursAgo: 4 * 24,
    },
    {
      title: 'Đổi phòng học tuần này',
      content: '<p>Buổi học thứ Năm tuần này chuyển sang phòng <b>A3-204</b> do phòng cũ bảo trì máy chiếu.</p>',
      hoursAgo: 5,
    },
    // Dữ liệu "khó" để kiểm tra hiển thị: tiêu đề rất dài, nội dung > 500 ký tự (máy chủ cắt "…"),
    // đường link dài liền mạch, nhiều đoạn + danh sách + emoji
    {
      title:
        'THÔNG BÁO QUAN TRỌNG: Điều chỉnh lịch học, lịch kiểm tra giữa kỳ và hạn nộp bài tập lớn của học phần do trùng lịch Hội thao sinh viên toàn Trường năm học 2026-2027',
      content:
        '<p>Chào các bạn 👋,</p>' +
        '<p>Do Trường tổ chức <b>Hội thao sinh viên</b> từ ngày 16/11 đến hết ngày 22/11, lớp mình điều chỉnh lịch như sau:</p>' +
        '<ul><li>Buổi học thứ Ba (17/11) chuyển sang <b>học trực tuyến qua Google Meet</b>, link đặt trong mục Chung.</li>' +
        '<li>Bài kiểm tra giữa kỳ dời sang <b>thứ Năm 26/11</b>, thời gian làm bài và hình thức giữ nguyên.</li>' +
        '<li>Hạn nộp Bài tập lớn số 2 gia hạn thêm <b>5 ngày</b>; các nhóm đã nộp có thể nộp lại bản cập nhật.</li></ul>' +
        '<p>Tài liệu ôn tập đã tải lên thư mục chung: https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_tai-lieu-on-tap-giua-ky-lap-trinh-web-nang-cao-hk1-2026-2027</p>' +
        '<p>Bạn nào tham gia đội tuyển thi đấu cần xin phép vắng thì gửi email cho thầy kèm giấy xác nhận của Đoàn trường trước thứ Hai tuần sau để thầy sắp xếp bài kiểm tra bù. Mọi thắc mắc về điểm quá trình, các bạn nhắn trực tiếp trên hệ thống hoặc gặp thầy vào giờ tiếp sinh viên chiều thứ Tư tại phòng giảng viên.</p>',
      hoursAgo: 0.5,
    },
    {
      title: 'Link nộp bài',
      content: '<p>https://classroomhub.edu.vn/student/content/courses/WEBNC26A/assignments/bai-tap-lon-so-2/submit?redirect=%2Fstudent%2Fcontent%2Fcourses%2FWEBNC26A&utm_source=announcement</p>',
      hoursAgo: 2,
    },
  ],
  TKPMK26X: [
    {
      title: 'Nộp đề cương đồ án nhóm',
      content: '<p>Các nhóm nộp đề cương đồ án (tối đa 3 trang) trước buổi học tuần sau để giảng viên góp ý.</p>',
      hoursAgo: 26,
    },
  ],
  JAVAK26M: [
    {
      title: 'Tài liệu tham khảo bổ sung',
      content: '<p>Thầy đã cập nhật thêm slide về <i>Collections Framework</i> trong mục tài liệu của Chương 2.</p>',
      hoursAgo: 2 * 24 + 3,
    },
  ],
};

interface Row {
  recipientId: bigint;
  courseId: bigint;
  eventKey: string;
  type: NotificationType;
  title: string;
  message: string;
  targetType: string;
  targetId: bigint;
  readAt: Date | null;
  createdAt: Date;
}

/** Thông báo cũ hơn 2 ngày coi như đã đọc; mới hơn thì để chưa đọc (có số trên chuông khi mở app) */
function readStateFor(createdAt: Date): Date | null {
  return createdAt.getTime() < Date.now() - 2 * DAY ? new Date(createdAt.getTime() + 2 * HOUR) : null;
}

export async function seedNotifications(prisma: PrismaClient, courseCodes: string[]): Promise<{ notifications: number; announcements: number }> {
  const courses = await prisma.course.findMany({
    where: { courseCode: { in: courseCodes } },
    select: { id: true, courseCode: true, ownerId: true, enrollments: { select: { studentId: true } } },
  });

  const rows: Row[] = [];
  let announcementCount = 0;

  for (const course of courses) {
    // Cả sinh viên đã bị xóa khỏi lớp (REMOVED) cũng từng nhận thông báo → minh họa "Nội dung không còn khả dụng"
    const students = course.enrollments.map((e) => e.studentId);
    if (students.length === 0) continue;

    const forAll = (
      n: { eventKey: string; type: NotificationType; title: string; message: string; targetType?: string | null; targetId?: bigint | null },
      createdAt: Date,
    ) => {
      for (const recipientId of students) {
        rows.push({
          recipientId,
          courseId: course.id,
          eventKey: n.eventKey,
          type: n.type,
          title: truncateText(n.title, TITLE_MAX_LENGTH),
          message: truncateText(n.message, MESSAGE_MAX_LENGTH),
          targetType: n.targetType ?? NotificationTarget.COURSE,
          targetId: n.targetId ?? course.id,
          readAt: readStateFor(createdAt),
          createdAt,
        });
      }
    };

    // Đăng trước khi mở bài; bài mở trong tương lai thì coi như vừa đăng cách đây vài giờ
    let upcomingIndex = 0;
    const publishedAtOf = (openAt: Date) =>
      openAt.getTime() <= Date.now() ? new Date(openAt.getTime() - 2 * HOUR) : ago(++upcomingIndex * 3 * HOUR);

    // ---- Bài tập & đề kiểm tra đã đăng ----
    const assignments = await prisma.assignment.findMany({
      where: { courseId: course.id, status: { in: [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED] } },
      select: { id: true, title: true, dueAt: true, openAt: true, description: true },
    });
    for (const a of assignments) forAll(NotificationMessages.assignmentPublished(a), publishedAtOf(a.openAt));

    const quizzes = await prisma.quiz.findMany({
      where: { courseId: course.id, status: { in: [ActivityStatus.PUBLISHED, ActivityStatus.CLOSED] } },
      select: { id: true, title: true, openAt: true, dueAt: true, durationMinutes: true },
    });
    for (const q of quizzes) forAll(NotificationMessages.quizPublished(q), publishedAtOf(q.openAt));

    // ---- Học liệu đã đăng (trừ "Văn bản và phương tiện"): rải đều theo thứ tự trong khóa ----
    const lessons = await prisma.lesson.findMany({
      where: { module: { courseId: course.id }, status: LessonStatus.PUBLISHED, type: { not: LessonType.LABEL } },
      select: { id: true, type: true, title: true, description: true, orderIndex: true, module: { select: { title: true, orderIndex: true } } },
      orderBy: [{ module: { orderIndex: 'asc' } }, { orderIndex: 'asc' }],
    });
    lessons.forEach((l, i) => {
      const createdAt = ago((lessons.length - i) * 1.5 * DAY - 6 * HOUR);
      forAll(NotificationMessages.lessonPublished({ ...l, moduleTitle: l.module.title }), createdAt);
    });

    // ---- Sự kiện của khóa học (giáo viên tạo thủ công) ----
    const events = await prisma.calendarEvent.findMany({
      where: { courseId: course.id, scope: CalendarEventScope.COURSE, sourceType: EventSource.MANUAL },
      select: { id: true, title: true, startAt: true, endAt: true, location: true },
    });
    for (const e of events) {
      const twoDaysBefore = new Date(e.startAt.getTime() - 2 * DAY);
      forAll(NotificationMessages.courseEventCreated(e), twoDaysBefore.getTime() <= Date.now() ? twoDaysBefore : ago(8 * HOUR));
    }

    // ---- Thông báo lớp (tạo bản ghi + thông báo cho sinh viên) ----
    for (const a of SEED_ANNOUNCEMENTS[course.courseCode] ?? []) {
      const createdAt = ago(a.hoursAgo * HOUR);
      const content = sanitizeRichHtml(a.content);
      const announcement = await prisma.announcement.create({
        data: {
          courseId: course.id,
          authorId: course.ownerId,
          title: a.title,
          content,
          status: AnnouncementStatus.ACTIVE,
          createdAt,
          updatedAt: createdAt,
        },
        select: { id: true },
      });
      announcementCount++;
      forAll(
        {
          // Cùng khóa / nội dung với AnnouncementService (buildAnnouncementEventKey)
          eventKey: buildNotificationEventKey(`announcement:new:${announcement.id}`),
          type: NotificationType.ANNOUNCEMENT_NEW,
          title: `Thông báo lớp: ${a.title}`,
          message: htmlToPlainText(content),
        },
        createdAt,
      );
    }

    // ---- Điểm giáo viên chấm / nhập tay: gửi riêng từng sinh viên, khóa theo bản ghi lịch sử điểm mới nhất ----
    const grades = await prisma.grade.findMany({
      where: { gradingMethod: GradingMethod.MANUAL, gradeItem: { courseId: course.id } },
      select: {
        studentId: true,
        score: true,
        feedback: true,
        gradedAt: true,
        gradeItem: {
          select: {
            maxScore: true,
            assignment: { select: { id: true, title: true } },
            quiz: { select: { id: true, title: true } },
          },
        },
        histories: { orderBy: { id: 'desc' }, take: 1, select: { id: true } },
      },
    });
    for (const g of grades) {
      const history = g.histories[0];
      const activity = g.gradeItem.assignment
        ? { kind: 'ASSIGNMENT' as const, ...g.gradeItem.assignment }
        : g.gradeItem.quiz
          ? { kind: 'QUIZ' as const, ...g.gradeItem.quiz }
          : null;
      if (!history || !activity) continue;
      const n = NotificationMessages.gradePosted({
        gradeHistoryId: history.id,
        activity,
        score: g.score,
        maxScore: g.gradeItem.maxScore,
        isUpdate: false,
        feedback: g.feedback,
      });
      const createdAt = g.gradedAt.getTime() <= Date.now() ? g.gradedAt : ago(HOUR);
      rows.push({
        recipientId: g.studentId,
        courseId: course.id,
        eventKey: n.eventKey,
        type: n.type,
        title: truncateText(n.title, TITLE_MAX_LENGTH),
        message: truncateText(n.message, MESSAGE_MAX_LENGTH),
        targetType: n.targetType!,
        targetId: n.targetId!,
        readAt: readStateFor(createdAt),
        createdAt,
      });
    }
  }

  // ---- Minh họa nội dung gốc đã bị xóa (BR-EDU-142): sự kiện đã báo rồi giáo viên hủy ----
  const web = courses.find((c) => c.courseCode === 'WEBNC26A');
  if (web && web.enrollments.length > 0) {
    const startAt = ago(-3 * DAY);
    startAt.setHours(18, 0, 0, 0);
    const cancelled = await prisma.calendarEvent.create({
      data: {
        courseId: web.id,
        createdBy: web.ownerId,
        scope: CalendarEventScope.COURSE,
        itemType: CalendarItemType.EVENT,
        title: 'Buổi học bù (đã hủy)',
        location: 'Phòng A3-204',
        startAt,
        endAt: new Date(startAt.getTime() + 2 * HOUR),
        sourceType: EventSource.MANUAL,
      },
    });
    const n = NotificationMessages.courseEventCreated(cancelled);
    const createdAt = ago(30 * HOUR);
    for (const e of web.enrollments) {
      rows.push({
        recipientId: e.studentId,
        courseId: web.id,
        eventKey: n.eventKey,
        type: n.type,
        title: n.title,
        message: n.message,
        targetType: n.targetType!,
        targetId: n.targetId!,
        readAt: readStateFor(createdAt),
        createdAt,
      });
    }
    await prisma.calendarEvent.delete({ where: { id: cancelled.id } });
  }

  // Thêm theo thứ tự thời gian để id tăng dần theo thời điểm (danh sách sắp theo id mới nhất trước)
  rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  const { count } = await prisma.notification.createMany({ data: rows, skipDuplicates: true });
  return { notifications: count, announcements: announcementCount };
}
