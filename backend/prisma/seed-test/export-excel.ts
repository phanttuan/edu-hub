/**
 * Xuất file Excel hướng dẫn kiểm thử từ dữ liệu ĐANG CÓ trong CSDL (chạy sau `npm run seed:test`):
 *   docs/test-data/EduHub-du-lieu-kiem-thu.xlsx
 * Các trang tính: Hướng dẫn · Tài khoản · Khóa học · Bài tập · Đề kiểm tra · Kịch bản kiểm thử.
 */
import ExcelJS from 'exceljs';
import { mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { PrismaClient } from '../../src/generated/prisma/client.js';
import { ActivityStatus, AttemptStatus, CourseStatus, EnrollmentStatus, UserRole, UserStatus } from '../../src/generated/prisma/enums.js';
import { formatVnDateTime } from '../../src/modules/notification/notification.constants.js';
import { COURSES } from './courses.js';
import { EMAIL_DOMAIN, PASSWORD, USERS } from './people.js';

// docs/ của repo (đã nằm trong .gitignore → file sinh trên từng máy, không commit)
export const EXCEL_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'docs', 'test-data', 'EduHub-du-lieu-kiem-thu.xlsx');

const BRAND = 'FF0F6CBF';
const DAY = 24 * 60 * 60 * 1000;

const ROLE_VI: Record<UserRole, string> = { ADMIN: 'Quản trị viên', TEACHER: 'Giáo viên', STUDENT: 'Học viên' };
const COURSE_STATUS_VI: Record<CourseStatus, string> = { ACTIVE: 'Đang hoạt động', CLOSED: 'Đã kết thúc', ARCHIVED: 'Đã lưu trữ' };
const ACTIVITY_VI: Record<ActivityStatus, string> = { DRAFT: 'Bản nháp', PUBLISHED: 'Đã đăng', CLOSED: 'Đã đóng' };
const GRADING_VI = { HIGHEST: 'Lần cao nhất', LATEST: 'Lần gần nhất', AVERAGE: 'Trung bình các lần' } as const;
const REVIEW_VI = { NEVER: 'Không cho xem', AFTER_LAST_ATTEMPT: 'Sau lượt cuối', AFTER_CLOSE: 'Sau khi đóng đề' } as const;

/** "+3 ngày", "−5 ngày", "Hôm nay", "+5 giờ" so với lúc xuất file */
function relativeLabel(date: Date | null, now: Date): string {
  if (!date) return '';
  const diff = date.getTime() - now.getTime();
  if (Math.abs(diff) < DAY) {
    const hours = Math.round(diff / (60 * 60 * 1000));
    return hours === 0 ? 'Bây giờ' : hours > 0 ? `Còn ${hours} giờ` : `${-hours} giờ trước`;
  }
  const days = Math.round(diff / DAY);
  return days > 0 ? `Còn ${days} ngày` : `${-days} ngày trước`;
}

function styleSheet(ws: ExcelJS.Worksheet, widths: number[]) {
  ws.columns.forEach((col, i) => {
    col.width = widths[i] ?? 16;
    col.alignment = { vertical: 'top', wrapText: true };
  });
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND } };
  header.alignment = { vertical: 'middle', wrapText: true };
  header.height = 30;
  ws.views = [{ state: 'frozen', ySplit: 1 }];
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: ws.columnCount } };
}

function highlight(row: ExcelJS.Row, argb: string) {
  row.eachCell({ includeEmpty: true }, (cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb } };
  });
}

export async function exportExcel(prisma: PrismaClient): Promise<string> {
  const now = new Date();
  const codes = COURSES.map((c) => c.code);
  const wb = new ExcelJS.Workbook();
  wb.creator = 'EduHub seed-test';

  // ---------------------------------------------------------------------------
  // 1. Hướng dẫn
  // ---------------------------------------------------------------------------
  const guide = wb.addWorksheet('Hướng dẫn', { properties: { tabColor: { argb: BRAND } } });
  guide.columns = [{ width: 30 }, { width: 110 }];
  const lines: [string, string][] = [
    ['EduHub — Bộ dữ liệu kiểm thử', ''],
    ['Mật khẩu chung', `${PASSWORD}  (mọi tài khoản @${EMAIL_DOMAIN}, trừ hv.google — tài khoản Google không có mật khẩu)`],
    ['Tạo dữ liệu', 'cd backend → npm run seed:test   (xóa & tạo lại 12 khóa học kiểm thử, giữ nguyên dữ liệu khác)'],
    ['Tự động khi khởi động', 'npm run start:dev trên CSDL TRỐNG (chưa có tài khoản nào) sẽ tự nạp bộ dữ liệu này. Tắt bằng SEED_AUTO=false trong backend/.env.'],
    ['Xuất lại file này', 'cd backend → npm run seed:test:excel'],
    ['Mốc thời gian', `Mọi hạn chót tính theo lúc chạy seed (cột "So với hiện tại" tính lúc xuất file: ${formatVnDateTime(now)}). Dữ liệu cũ vài ngày → chạy lại seed để có lại đủ "sắp hạn / đang mở".`],
    ['Tệp đính kèm', 'Tệp học liệu / bài nộp là tệp MẪU (không có trên Cloudinary) → bấm tải sẽ báo lỗi. Muốn test tải tệp thật: tự tải lên tệp mới.'],
    ['Email', `Đuôi @${EMAIL_DOMAIN} không nhận thư thật → test quên mật khẩu / OTP bằng tài khoản tự đăng ký với email thật.`],
    ['Không dùng trên production', 'Seed tự từ chối chạy khi NODE_ENV=production.'],
    ['', ''],
    ['Trang tính', 'Nội dung'],
    ['Tài khoản', 'Toàn bộ tài khoản, vai trò, trạng thái, các khóa học tham gia và kịch bản dùng tài khoản đó (dòng tô vàng = tài khoản có kịch bản đặc biệt).'],
    ['Khóa học', '12 khóa học: mã tham gia, chủ khóa, trạng thái, lịch học, sĩ số và các tình huống kiểm thử nổi bật.'],
    ['Bài tập', 'Mọi bài tập với trạng thái, mốc thời gian, cách công bố điểm, số bài nộp / đã chấm / chờ chấm, hạn riêng.'],
    ['Đề kiểm tra', 'Mọi đề với cấu hình (số lượt, cách tính điểm, xem đáp án, giới hạn thời gian) và số lượt làm.'],
    ['Kịch bản kiểm thử', 'Danh sách ca kiểm thử theo chức năng: tài khoản dùng, các bước và kết quả mong đợi — đánh dấu Đạt / Lỗi ở cột cuối.'],
  ];
  lines.forEach(([a, b], i) => {
    const row = guide.addRow([a, b]);
    row.alignment = { vertical: 'top', wrapText: true };
    if (i === 0) row.font = { bold: true, size: 16, color: { argb: BRAND } };
    else if (a === 'Trang tính') {
      row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      highlight(row, BRAND);
    } else row.getCell(1).font = { bold: true };
  });

  // ---------------------------------------------------------------------------
  // 2. Tài khoản
  // ---------------------------------------------------------------------------
  const users = await prisma.user.findMany({
    where: { email: { endsWith: `@${EMAIL_DOMAIN}` } },
    select: {
      email: true,
      fullName: true,
      role: true,
      status: true,
      mustChangePassword: true,
      passwordHash: true,
      ownedCourses: { select: { courseCode: true }, orderBy: { id: 'asc' } },
      enrollments: { select: { status: true, course: { select: { courseCode: true } } }, orderBy: { courseId: 'asc' } },
    },
  });
  const byEmail = new Map(users.map((u) => [u.email, u]));
  const ordered = [...USERS].sort((a, b) => {
    const rank = (u: (typeof USERS)[number]) => (u.role === UserRole.ADMIN ? 0 : u.role === UserRole.TEACHER ? 1 : u.note !== 'Học viên thường' ? 2 : 3);
    return rank(a) - rank(b);
  });
  const acc = wb.addWorksheet('Tài khoản');
  acc.addRow(['STT', 'Email đăng nhập', 'Mật khẩu', 'Họ tên', 'Vai trò', 'Trạng thái', 'Đăng nhập mật khẩu?', 'Sở hữu khóa', 'Đang học', 'Đã rời / bị gỡ', 'Kịch bản / ghi chú']);
  ordered.forEach((seedUser, i) => {
    const u = byEmail.get(seedUser.email);
    if (!u) return;
    const canLogin = !u.passwordHash ? 'Không (tài khoản Google)' : u.status === UserStatus.LOCKED ? 'Không (bị khóa)' : u.mustChangePassword ? 'Có — phải đổi mật khẩu' : 'Có';
    const row = acc.addRow([
      i + 1,
      u.email,
      u.passwordHash ? PASSWORD : '—',
      u.fullName,
      ROLE_VI[u.role],
      u.status === UserStatus.LOCKED ? 'BỊ KHÓA' : 'Hoạt động',
      canLogin,
      u.ownedCourses.map((c) => c.courseCode).join(', '),
      u.enrollments.filter((e) => e.status === EnrollmentStatus.ACTIVE).map((e) => e.course.courseCode).join(', '),
      u.enrollments.filter((e) => e.status === EnrollmentStatus.REMOVED).map((e) => e.course.courseCode).join(', '),
      seedUser.note,
    ]);
    if (seedUser.note !== 'Học viên thường') highlight(row, 'FFFFF4CC');
    if (u.status === UserStatus.LOCKED) row.getCell(6).font = { bold: true, color: { argb: 'FFC00000' } };
  });
  styleSheet(acc, [6, 26, 15, 30, 14, 12, 22, 22, 34, 14, 80]);

  // ---------------------------------------------------------------------------
  // 3. Khóa học
  // ---------------------------------------------------------------------------
  const courses = await prisma.course.findMany({
    where: { courseCode: { in: codes } },
    select: {
      id: true,
      courseCode: true,
      name: true,
      status: true,
      joinEnabled: true,
      startDate: true,
      endDate: true,
      weekCount: true,
      owner: { select: { email: true, status: true } },
      enrollments: { select: { status: true } },
      modules: { select: { deletedAt: true, hiddenFromCourse: true, lessons: { select: { deletedAt: true } } } },
      _count: { select: { assignments: true, quizzes: true, announcements: true, calendarEvents: true } },
    },
  });
  const courseByCode = new Map(courses.map((c) => [c.courseCode, c]));
  const cs = wb.addWorksheet('Khóa học');
  cs.addRow(['Mã tham gia', 'Tên khóa học', 'Chủ khóa', 'Trạng thái', 'Tham gia bằng mã', 'Lịch học', 'Đang học', 'Đã rời / bị gỡ', 'Chủ đề', 'Học liệu', 'Bài tập', 'Đề kiểm tra', 'Tình huống kiểm thử']);
  for (const spec of COURSES) {
    const c = courseByCode.get(spec.code);
    if (!c) continue;
    const fmtDate = (d: Date | null) => (d ? d.toISOString().slice(0, 10).split('-').reverse().join('/') : '');
    const row = cs.addRow([
      c.courseCode,
      c.name,
      `${c.owner.email}${c.owner.status === UserStatus.LOCKED ? ' (BỊ KHÓA)' : ''}`,
      COURSE_STATUS_VI[c.status],
      c.joinEnabled ? 'Bật' : 'TẮT',
      c.startDate ? `${fmtDate(c.startDate)} → ${fmtDate(c.endDate)} (${c.weekCount} tuần, đang tuần ${spec.schedule?.now})` : 'Chưa đặt lịch',
      c.enrollments.filter((e) => e.status === EnrollmentStatus.ACTIVE).length,
      c.enrollments.filter((e) => e.status === EnrollmentStatus.REMOVED).length,
      c.modules.length,
      c.modules.reduce((n, m) => n + m.lessons.length, 0),
      c._count.assignments,
      c._count.quizzes,
      spec.scenarios.map((s) => `• ${s}`).join('\n'),
    ]);
    if (c.status !== CourseStatus.ACTIVE) highlight(row, c.status === CourseStatus.CLOSED ? 'FFFCE4D6' : 'FFE7E6E6');
  }
  styleSheet(cs, [12, 30, 26, 15, 12, 30, 9, 9, 8, 9, 8, 9, 100]);

  // ---------------------------------------------------------------------------
  // 4. Bài tập
  // ---------------------------------------------------------------------------
  const assignments = await prisma.assignment.findMany({
    where: { course: { courseCode: { in: codes } } },
    orderBy: [{ courseId: 'asc' }, { moduleId: 'asc' }, { id: 'asc' }],
    select: {
      title: true,
      status: true,
      openAt: true,
      dueAt: true,
      cutoffAt: true,
      allowLateSubmission: true,
      allowTextSubmission: true,
      allowFileSubmission: true,
      manualGradeRelease: true,
      gradesReleasedAt: true,
      hiddenFromCourse: true,
      deletedAt: true,
      maxScore: true,
      course: { select: { courseCode: true, status: true } },
      module: { select: { title: true, deletedAt: true, hiddenFromCourse: true } },
      submissions: { select: { status: true, isLate: true } },
      gradeItem: { select: { _count: { select: { grades: true } } } },
      overrides: { select: { student: { select: { email: true } } } },
    },
  });
  const as = wb.addWorksheet('Bài tập');
  as.addRow(['Khóa', 'Chủ đề', 'Bài tập', 'Trạng thái', 'Học viên thấy', 'Mở lúc', 'Hạn chót', 'So với hiện tại', 'Nộp trễ', 'Hình thức nộp', 'Điểm tối đa', 'Công bố điểm', 'Bài nộp', 'Nộp trễ (bài)', 'Đã chấm', 'Chờ chấm', 'Số điểm trong sổ', 'Hạn riêng']);
  for (const a of assignments) {
    const visible = a.deletedAt
      ? 'Trong thùng rác'
      : a.course.status !== CourseStatus.ACTIVE
        ? `Chỉ xem (khóa ${COURSE_STATUS_VI[a.course.status].toLowerCase()})`
        : a.hiddenFromCourse || a.module.hiddenFromCourse
        ? 'Ẩn'
        : a.status === ActivityStatus.DRAFT
          ? 'Không (nháp)'
          : a.status === ActivityStatus.CLOSED
            ? 'Đã đóng'
            : a.openAt > now
              ? 'Chưa mở'
              : a.dueAt > now
                ? 'Đang mở'
                : a.allowLateSubmission && (!a.cutoffAt || a.cutoffAt > now)
                  ? 'Quá hạn — còn nhận trễ'
                  : 'Quá hạn';
    const graded = a.submissions.filter((s) => s.status === 'GRADED').length;
    const row = as.addRow([
      a.course.courseCode,
      a.module.title,
      a.title,
      ACTIVITY_VI[a.status],
      visible,
      formatVnDateTime(a.openAt),
      formatVnDateTime(a.dueAt),
      relativeLabel(a.dueAt, now),
      a.allowLateSubmission ? (a.cutoffAt ? `Có, tới ${formatVnDateTime(a.cutoffAt)}` : 'Có, không giới hạn') : 'Không',
      [a.allowTextSubmission ? 'Văn bản' : null, a.allowFileSubmission ? 'Tệp' : null].filter(Boolean).join(' + '),
      Number(a.maxScore),
      a.manualGradeRelease ? (a.gradesReleasedAt ? 'Thủ công — ĐÃ công bố' : 'Thủ công — CHƯA công bố') : 'Tự động khi chấm',
      a.submissions.length,
      a.submissions.filter((s) => s.isLate).length,
      graded,
      a.submissions.length - graded,
      a.gradeItem?._count.grades ?? 0,
      a.overrides.map((o) => o.student.email.replace(`@${EMAIL_DOMAIN}`, '')).join(', '),
    ]);
    if (a.deletedAt) highlight(row, 'FFE7E6E6');
    else if (visible === 'Đang mở') highlight(row, 'FFE2EFDA');
  }
  styleSheet(as, [11, 24, 40, 11, 18, 17, 17, 13, 20, 14, 8, 20, 8, 9, 8, 9, 9, 16]);

  // ---------------------------------------------------------------------------
  // 5. Đề kiểm tra
  // ---------------------------------------------------------------------------
  const quizzes = await prisma.quiz.findMany({
    where: { course: { courseCode: { in: codes } } },
    orderBy: [{ courseId: 'asc' }, { moduleId: 'asc' }, { id: 'asc' }],
    select: {
      title: true,
      status: true,
      openAt: true,
      dueAt: true,
      closedAt: true,
      durationMinutes: true,
      maxAttempts: true,
      attemptGrading: true,
      answerReview: true,
      scoringEnabled: true,
      shuffleQuestions: true,
      shuffleChoices: true,
      hiddenFromCourse: true,
      deletedAt: true,
      course: { select: { courseCode: true } },
      module: { select: { title: true, hiddenFromCourse: true } },
      _count: { select: { quizQuestions: true } },
      attempts: { select: { status: true, studentId: true, deadlineAt: true } },
      overrides: { select: { extraAttempts: true, extraMinutes: true, dueAt: true, student: { select: { email: true } } } },
    },
  });
  const qs = wb.addWorksheet('Đề kiểm tra');
  qs.addRow(['Khóa', 'Chủ đề', 'Đề kiểm tra', 'Trạng thái', 'Học viên thấy', 'Mở lúc', 'Hạn chót', 'So với hiện tại', 'Thời gian làm', 'Số lượt', 'Tính điểm', 'Xem đáp án', 'Đảo câu / đáp án', 'Số câu', 'HV đã làm', 'Lượt đã nộp', 'Đang làm dở', 'Thêm lượt / giờ / hạn riêng']);
  for (const q of quizzes) {
    const visible = q.deletedAt
      ? 'Trong thùng rác'
      : q.hiddenFromCourse || q.module.hiddenFromCourse
        ? 'Ẩn'
        : q.status === ActivityStatus.DRAFT
          ? 'Không (nháp)'
          : q.status === ActivityStatus.CLOSED
            ? 'Đã đóng sớm'
            : q.openAt > now
              ? 'Chưa mở'
              : q.dueAt > now
                ? 'Đang mở'
                : 'Đã hết hạn';
    const inProgress = q.attempts.filter((a) => a.status === AttemptStatus.IN_PROGRESS);
    const row = qs.addRow([
      q.course.courseCode,
      q.module.title,
      q.title,
      ACTIVITY_VI[q.status],
      visible,
      formatVnDateTime(q.openAt),
      formatVnDateTime(q.dueAt),
      relativeLabel(q.dueAt, now),
      q.durationMinutes ? `${q.durationMinutes} phút` : 'Không giới hạn',
      q.maxAttempts,
      q.scoringEnabled ? GRADING_VI[q.attemptGrading] : 'Không tính điểm',
      REVIEW_VI[q.answerReview],
      `${q.shuffleQuestions ? 'Có' : 'Không'} / ${q.shuffleChoices ? 'Có' : 'Không'}`,
      q._count.quizQuestions,
      new Set(q.attempts.map((a) => a.studentId)).size,
      q.attempts.filter((a) => a.status !== AttemptStatus.IN_PROGRESS).length,
      inProgress.map((a) => (a.deadlineAt && a.deadlineAt < now ? 'hết giờ' : 'còn hạn')).join(', '),
      q.overrides
        .map((o) => `${o.student.email.replace(`@${EMAIL_DOMAIN}`, '')}: ${[o.extraAttempts ? `+${o.extraAttempts} lượt` : '', o.extraMinutes ? `+${o.extraMinutes} phút` : '', o.dueAt ? `hạn ${formatVnDateTime(o.dueAt)}` : ''].filter(Boolean).join(', ')}`)
        .join('\n'),
    ]);
    if (q.deletedAt) highlight(row, 'FFE7E6E6');
    else if (visible === 'Đang mở') highlight(row, 'FFE2EFDA');
  }
  styleSheet(qs, [11, 24, 40, 11, 15, 17, 17, 13, 13, 7, 17, 15, 12, 7, 9, 9, 12, 34]);

  // ---------------------------------------------------------------------------
  // 6. Kịch bản kiểm thử
  // ---------------------------------------------------------------------------
  const ts = wb.addWorksheet('Kịch bản kiểm thử', { properties: { tabColor: { argb: 'FF70AD47' } } });
  ts.addRow(['Mã', 'Chức năng', 'Kịch bản', 'Tài khoản', 'Ở đâu', 'Các bước', 'Kết quả mong đợi', 'Kết quả (Đạt / Lỗi)', 'Ghi chú']);
  for (const tc of TEST_CASES) ts.addRow([...tc, '', '']);
  styleSheet(ts, [8, 16, 34, 18, 22, 50, 50, 14, 24]);

  // Kiểm tra chéo: tài khoản trong danh mục phải có trong CSDL
  const missing = USERS.filter((u) => !byEmail.has(u.email)).map((u) => u.email);
  if (missing.length) console.warn(`⚠️  ${missing.length} tài khoản chưa có trong CSDL (chưa chạy seed?): ${missing.slice(0, 5).join(', ')}…`);

  mkdirSync(dirname(EXCEL_PATH), { recursive: true });
  await wb.xlsx.writeFile(EXCEL_PATH);
  return relative(process.cwd(), EXCEL_PATH);
}

const e = (key: string) => `${key}@${EMAIL_DOMAIN}`;

/** [mã, chức năng, kịch bản, tài khoản, ở đâu, các bước, kết quả mong đợi] */
const TEST_CASES: [string, string, string, string, string, string, string][] = [
  // --- Đăng nhập & tài khoản ---
  ['TK-01', 'Đăng nhập', 'Đăng nhập thành công theo từng vai trò', `${e('admin')}, ${e('gv1')}, ${e('hv001')}`, '/login', 'Nhập email + mật khẩu chung.', 'Vào đúng trang chủ theo vai trò (quản trị / giáo viên / học viên).'],
  ['TK-02', 'Đăng nhập', 'Tài khoản bị khóa', `${e('hv.khoa')}, ${e('gv4')}`, '/login', 'Đăng nhập bằng mật khẩu đúng.', 'Bị từ chối, hiện thông báo tài khoản bị khóa (kèm lý do nếu giao diện hỗ trợ).'],
  ['TK-03', 'Đăng nhập', 'Bắt buộc đổi mật khẩu lần đầu', `${e('hv.doimk')}, ${e('gv5')}`, '/login', 'Đăng nhập → hệ thống chuyển sang trang đổi mật khẩu → đặt mật khẩu mới.', 'Không vào được trang khác trước khi đổi; đổi xong vào trang chủ, lần sau dùng mật khẩu mới.'],
  ['TK-04', 'Đăng nhập', 'Tài khoản Google không có mật khẩu', e('hv.google'), '/login', 'Đăng nhập bằng mật khẩu chung.', 'Bị từ chối (tài khoản chỉ đăng nhập bằng Google).'],
  ['TK-05', 'Đăng nhập', 'Sai mật khẩu nhiều lần', e('hv002'), '/login', 'Nhập sai mật khẩu liên tiếp.', 'Báo sai thông tin; quá số lần cho phép thì tạm khóa đăng nhập; admin thấy LOGIN_FAILED trong nhật ký.'],
  // --- Quản trị ---
  ['QT-01', 'Quản trị', 'Khóa / mở khóa người dùng', e('admin'), 'Quản trị → Người dùng', `Tìm ${e('hv010')} → Khóa (nhập lý do) → đăng nhập thử bằng hv010 → Mở khóa.`, 'Khóa: hv010 bị đăng xuất / không đăng nhập được. Mở khóa: đăng nhập lại được. Nhật ký ghi USER_STATUS_CHANGED.'],
  ['QT-02', 'Quản trị', 'Mời người dùng mới', e('admin'), 'Quản trị → Người dùng', 'Mời một giáo viên với email thật của bạn.', 'Tài khoản mới bắt buộc đổi mật khẩu khi đăng nhập lần đầu; email mời được gửi.'],
  ['QT-03', 'Quản trị', 'Xem nhật ký hệ thống', e('admin'), 'Quản trị → Nhật ký', 'Lọc theo hành động (USER_STATUS_CHANGED, ENROLLMENT_REMOVED, MODULE_DELETED…).', 'Có dữ liệu cho từng loại hành động, đúng người thực hiện / thời điểm.'],
  ['QT-04', 'Quản trị', 'Thống kê sử dụng AI', e('admin'), 'Quản trị → AI', 'Xem biểu đồ / bảng theo tính năng và trạng thái.', 'Có đủ SUCCESS / FAILED / REJECTED / INTERRUPTED, tổng token, thời gian xử lý.'],
  ['QT-05', 'Quản trị', 'Quản lý khóa học của giáo viên bị khóa', e('admin'), 'Quản trị → Khóa học', 'Mở PYTT26K (chủ khóa gv4 bị khóa).', 'Admin xem được khóa học, thấy chủ khóa đang bị khóa.'],
  // --- Khóa học & ghi danh ---
  ['KH-01', 'Ghi danh', 'Tham gia bằng mã hợp lệ', e('hv.moi'), 'Học viên → Tham gia khóa học', 'Nhập mã WEBT26A.', 'Vào lớp thành công; gv1 nhận thông báo "Học viên mới tham gia".'],
  ['KH-02', 'Ghi danh', 'Mã khóa học đã tắt tham gia', e('hv.moi'), 'Tham gia khóa học', 'Nhập mã TTNT26C hoặc DATN26M.', 'Bị từ chối: khóa học không cho tham gia bằng mã.'],
  ['KH-03', 'Ghi danh', 'Mã của khóa đã kết thúc / lưu trữ / sai mã', e('hv.moi'), 'Tham gia khóa học', 'Nhập MMTT25E, KTPMT24F, rồi một mã không tồn tại (vd. ABCDEF).', 'Đều bị từ chối với thông báo phù hợp.'],
  ['KH-04', 'Ghi danh', 'Bị giáo viên gỡ thì không tự vào lại', e('hv003'), 'Tham gia khóa học', 'Nhập lại mã WEBT26A.', 'Bị từ chối: đã bị giáo viên gỡ, cần liên hệ giáo viên. Thấy thông báo "Bạn đã được gỡ khỏi khóa học".'],
  ['KH-05', 'Ghi danh', 'Tự rời thì được vào lại', e('hv004'), 'Tham gia khóa học', 'Nhập lại mã WEBT26A.', 'Tham gia lại thành công, bài nộp / điểm cũ còn nguyên.'],
  ['KH-06', 'Ghi danh', 'Giáo viên gỡ / khôi phục học viên', e('gv1'), 'WEBT26A → Thành viên', 'Khôi phục hv003 → gỡ hv020.', 'hv003 vào lại được lớp; hv020 nhận thông báo bị gỡ, mất quyền truy cập lớp.'],
  ['KH-07', 'Phân quyền', 'Giáo viên không truy cập khóa của người khác', e('gv1'), 'URL của LTDD26D (khóa gv2)', 'Mở trực tiếp đường dẫn khóa LTDD26D.', 'Bị chặn (403 / không tìm thấy).'],
  ['KH-08', 'Khóa học', 'Khóa đã kết thúc chỉ xem', `${e('gv1')}, ${e('hv001')}`, 'MMTT25E', 'GV thử thêm học liệu / bài tập; HV thử nộp bài.', 'Không thêm nội dung mới được; HV xem lại bài & điểm nhưng không nộp / làm đề.'],
  ['KH-09', 'Khóa học', 'Khóa lưu trữ hoàn toàn chỉ đọc', `${e('gv2')}, ${e('hv001')}`, 'KTPMT24F', 'GV thử sửa bất kỳ thứ gì; HV xem danh sách khóa học & lịch.', 'Mọi thao tác sửa bị chặn; HV không thấy khóa lưu trữ trong danh sách, sự kiện của khóa không hiện trên lịch.'],
  ['KH-10', 'Khóa học', 'Trạng thái trống', e('gv1'), 'EMPTY26H', 'Mở các tab: nội dung, thành viên, sổ điểm, phân tích.', 'Mọi tab hiển thị trạng thái trống rõ ràng, không lỗi.'],
  ['KH-11', 'Khóa học', 'Khóa sắp khai giảng', e('hv001'), 'UXT26G', 'Mở khóa học.', 'Chỉ thấy lời chào; học liệu nháp và đề nháp không hiện; bài tập hiển thị "chưa mở".'],
  // --- Học liệu ---
  ['HL-01', 'Học liệu', 'Đủ loại học liệu', e('hv001'), 'WEBT26A', 'Mở trang (bảng, code), tệp, thư mục, liên kết, video YouTube nhúng, nhãn.', 'Hiển thị đúng từng loại; học liệu nháp / lưu trữ không hiện với học viên.'],
  ['HL-02', 'Học liệu', 'Chủ đề ẩn', `${e('gv1')}, ${e('hv001')}`, 'WEBT26A → "Chủ đề ẩn: Đề thi các năm trước"', 'So sánh giao diện GV và HV; GV bật hiện.', 'HV không thấy chủ đề (cùng bài tập / đề trong đó) cho tới khi GV bật hiện.'],
  ['HL-03', 'Học liệu', 'Đánh dấu hoàn thành', e('hv001'), 'WEBT26A', 'Đánh dấu hoàn thành một học liệu.', 'Thanh tiến độ khóa học tăng; GV thấy tiến độ mới.'],
  ['HL-04', 'Thùng rác', 'Khôi phục / xóa vĩnh viễn', e('gv3'), 'DSAT26J → Thùng rác', 'Khôi phục "Phần 3: Sắp xếp nâng cao (đã xóa)"; xóa vĩnh viễn "Video cũ (đã xóa)".', 'Chủ đề trở lại cùng học liệu bên trong; mục xóa vĩnh viễn biến mất. Mục còn dữ liệu bài nộp / điểm bị chặn xóa hẳn.'],
  ['HL-05', 'Thùng rác', 'Mục sắp hết hạn lưu trong thùng rác', e('gv1'), 'WEBT26A → Thùng rác', 'Xem "Bài giảng cũ (trong thùng rác, sắp bị xóa vĩnh viễn)".', 'Hiện còn khoảng 2 ngày trước khi bị dọn tự động (lưu 30 ngày).'],
  // --- Bài tập ---
  ['BT-01', 'Bài tập', 'Nộp bài đang mở', e('hv001'), 'WEBT26A → Bài tập 5', 'Nộp văn bản + tệp, sau đó sửa bài nộp.', 'Nộp thành công; GV nhận thông báo "Bài nộp mới"; sửa bài cập nhật thời gian nộp.'],
  ['BT-02', 'Bài tập', 'Bài sắp hết hạn (còn vài giờ)', e('hv001'), 'WEBT26A → Bài tập 6', 'Mở trang tổng quan / lịch.', 'Hiển thị cảnh báo sắp hạn; chỉ cho nộp văn bản (không có ô tải tệp).'],
  ['BT-03', 'Bài tập', 'Quá hạn, không cho nộp trễ', e('hv002'), 'WEBT26A → Bài tập 4', 'Thử nộp bài.', 'Bị chặn: đã quá hạn.'],
  ['BT-04', 'Bài tập', 'Quá hạn nhưng còn nhận bài trễ', e('hv001'), 'DSAT26J → Bài tập 2', 'Nộp sau hạn chót, trước hạn cuối.', 'Nộp thành công, bài bị đánh dấu "Nộp trễ".'],
  ['BT-05', 'Bài tập', 'Hạn riêng (gia hạn)', `${e('hv002')}, ${e('hv005')}`, 'WEBT26A → Bài tập 5', 'Xem hạn nộp của mình.', 'Thấy hạn riêng khác cả lớp; đã nhận thông báo "Bạn được gia hạn bài tập".'],
  ['BT-06', 'Bài tập', 'Chưa mở / bản nháp / đóng sớm', e('hv001'), 'WEBT26A → Bài tập 7, 8, Bài tập bổ sung', 'Mở từng bài.', 'Bài 7: chưa mở. Bài 8 (nháp): không thấy. Bài bổ sung: đã đóng, không nộp được.'],
  ['BT-07', 'Chấm bài', 'Chấm bài chờ chấm', e('gv1'), 'WEBT26A → Bài tập 3 / 4', 'Mở danh sách bài nộp, chấm vài bài kèm nhận xét.', 'Điểm lưu vào sổ điểm, HV nhận thông báo điểm, số "chờ chấm" giảm.'],
  ['BT-08', 'Công bố điểm', 'Điểm chưa công bố', `${e('hv001')}, ${e('gv1')}`, 'WEBT26A → "Báo cáo giữa kỳ (đã chấm – CHƯA công bố điểm)"', 'HV xem điểm → GV bấm Công bố điểm → HV xem lại.', 'Trước công bố HV không thấy điểm; sau công bố thấy điểm và nhận thông báo.'],
  ['BT-09', 'Sổ điểm', 'Lịch sử sửa điểm', e('gv3'), 'DSAT26J → Bài tập 1', 'Mở lịch sử điểm của học viên được phúc khảo.', 'Có 2 lần thay đổi điểm (chấm lần đầu + phúc khảo); có điểm nhập tay "Nộp bản giấy".'],
  // --- Đề kiểm tra ---
  ['DK-01', 'Đề kiểm tra', 'Làm đề có giới hạn thời gian', e('hv001'), 'WEBT26A → Kiểm tra giữa kỳ', 'Bắt đầu làm, trả lời, nộp bài; làm lượt 2.', 'Đồng hồ đếm ngược đúng 45 phút; điểm ghi sổ = trung bình 2 lượt; không xem được đáp án.'],
  ['DK-02', 'Đề kiểm tra', 'Tiếp tục lượt đang làm dở', e('hv006'), 'WEBT26A → Kiểm tra giữa kỳ', 'Mở đề.', 'Tiếp tục đúng lượt cũ, giữ các câu đã chọn, thời gian còn lại đúng.'],
  ['DK-03', 'Đề kiểm tra', 'Lượt hết giờ tự chốt', e('hv008'), 'WEBT26A → Kiểm tra giữa kỳ', 'Mở đề.', 'Lượt cũ được hệ thống tự nộp & chấm theo các câu đã lưu; còn 1 lượt để làm tiếp.'],
  ['DK-04', 'Đề kiểm tra', 'Thêm lượt / thêm giờ / dời hạn', `${e('hv002')}, ${e('hv009')}`, 'WEBT26A → Kiểm tra giữa kỳ', 'Xem số lượt & thời gian làm.', 'hv002: 3 lượt, 60 phút. hv009: hạn chót muộn hơn cả lớp.'],
  ['DK-05', 'Đề kiểm tra', 'Nhiều lượt, xem đáp án sau lượt cuối', e('hv001'), 'WEBT26A → Luyện tập CSS', 'Làm hết 5 lượt.', 'Câu hỏi / đáp án bị đảo thứ tự mỗi lượt; điểm lấy lần cao nhất; xem đáp án sau lượt cuối.'],
  ['DK-06', 'Đề kiểm tra', 'Xem đáp án sau khi đóng đề', e('hv001'), 'WEBT26A → Kiểm tra 15 phút: HTML', 'Xem lại bài làm.', 'Thấy đáp án đúng và giải thích. Điểm hv002 bị giáo viên sửa tay (phúc khảo).'],
  ['DK-07', 'Đề kiểm tra', 'Chấm lại "cho điểm tất cả"', e('gv3'), 'DSAT26J → Kiểm tra cấu trúc tuyến tính', 'Xem kết quả / phân tích đề.', 'Câu 3 mọi lượt được trọn điểm; thống kê đúng/sai của câu vẫn thể hiện thực tế.'],
  ['DK-08', 'Đề kiểm tra', 'Đề không tính điểm', e('hv001'), 'WEBT26A → Khảo sát ý kiến giữa kỳ', 'Làm đề.', 'Không có cột điểm trong sổ điểm.'],
  ['DK-09', 'Phân tích đề', 'Phân tích đề có dữ liệu', e('gv1'), 'WEBT26A → Kiểm tra JavaScript / TTNT26C', 'Mở Phân tích đề.', 'Có độ khó, độ phân biệt từng câu; câu hỏi gắn kỹ năng (TTNT26C).'],
  // --- Sổ điểm ---
  ['SD-01', 'Sổ điểm', 'Các cách tổng hợp điểm', e('gv1'), 'WEBT26A (trung bình %), CSDLT26B (tổng điểm, thiếu = 0)', 'So sánh điểm tổng kết của cùng một học viên.', 'Điểm tổng kết khớp cấu hình trọng số và cách tổng hợp của từng khóa.'],
  ['SD-02', 'Sổ điểm', 'Xuất sổ điểm Excel', e('gv1'), 'WEBT26A → Sổ điểm', 'Bấm xuất Excel.', 'File đủ học viên, đủ cột bài tập / đề kiểm tra.'],
  ['SD-03', 'Điểm số', 'Học viên xem điểm', e('hv001'), 'Điểm số (nhiều khóa)', 'Xem điểm từng khóa.', 'Thấy điểm đã công bố, không thấy điểm chưa công bố; có nhận xét của giáo viên.'],
  // --- Thông báo, lịch ---
  ['TB-01', 'Thông báo', 'Chuông thông báo', e('hv001'), 'Biểu tượng chuông', 'Mở danh sách, lọc theo khóa, đánh dấu đã đọc.', 'Có thông báo chưa đọc đủ loại (bài tập, đề, học liệu, sự kiện, thông báo lớp, điểm, gia hạn, hệ thống).'],
  ['TB-02', 'Thông báo', 'Thông báo realtime', `${e('gv1')} + ${e('hv001')} (2 trình duyệt)`, 'WEBT26A', 'GV đăng thông báo lớp / chấm điểm.', 'HV nhận thông báo ngay không cần tải lại trang.'],
  ['TB-03', 'Thông báo lớp', 'Thông báo rất dài & đã hủy', e('hv001'), 'WEBT26A → Thông báo lớp', 'Xem danh sách.', 'Tiêu đề / nội dung dài hiển thị gọn, liên kết dài không vỡ khung; thông báo đã hủy không hiện với HV.'],
  ['LH-01', 'Lịch', 'Lịch tổng hợp nhiều khóa', e('hv001'), 'Lịch', 'Xem tuần / tháng.', 'Có hạn chót bài tập / đề, sự kiện khóa học, lịch cá nhân; không có sự kiện của khóa lưu trữ.'],
  ['LH-02', 'Lịch', 'Sự kiện gắn hoạt động', e('hv001'), 'Lịch → "Thi giữa kỳ trực tuyến"', 'Bấm "Đi tới hoạt động".', 'Mở đúng đề "Kiểm tra giữa kỳ".'],
  ['LH-03', 'Lịch', 'Việc cần làm cá nhân', e('hv001'), 'Lịch', 'Đánh dấu hoàn thành một việc; thêm sự kiện mới gắn khóa học.', 'Trạng thái cập nhật; sự kiện mới hiện đúng màu khóa học.'],
  // --- AI ---
  ['AI-01', 'AI', 'Duyệt câu hỏi AI soạn', e('gv1'), 'TTNT26C → Ngân hàng câu hỏi → Câu hỏi AI', 'Chấp nhận 1 câu, từ chối 1 câu.', 'Câu chấp nhận vào ngân hàng câu hỏi; câu từ chối chuyển trạng thái.'],
  ['AI-02', 'AI', 'Mục tiêu học tập', e('gv1'), 'TTNT26C → chủ đề', 'Xem / sửa mục tiêu (Bloom).', 'Mục tiêu hiển thị theo cấp độ Bloom, câu hỏi liên kết mục tiêu.'],
  ['AI-03', 'AI', 'Kế hoạch giảng dạy cho khóa trống', e('gv1'), 'EMPTY26H → Kế hoạch giảng dạy', 'Nhập số tuần, sinh kế hoạch (cần cấu hình khóa AI).', 'Sinh chủ đề theo tuần; áp dụng vào khóa học.'],
  // --- Giao diện ---
  ['UI-01', 'Giao diện', 'Đổi ngôn ngữ', e('hv001'), 'ENGT26L', 'Chuyển giao diện sang English.', 'Giao diện tiếng Anh, nội dung khóa (tiếng Anh, emoji) hiển thị đúng.'],
  ['UI-02', 'Giao diện', 'Tên rất dài', e('gv2'), 'ENGT26L → Thành viên / Sổ điểm', 'Tìm hv140.', 'Họ tên dài không làm vỡ bố cục bảng.'],
  ['UI-03', 'Giao diện', 'Điện thoại', e('hv001'), 'Mọi trang chính', 'Mở bằng màn hình điện thoại (hoặc DevTools 375px).', 'Bố cục không tràn ngang, thao tác được bằng chạm.'],
];
