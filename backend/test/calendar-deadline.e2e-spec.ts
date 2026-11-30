import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  ActivityStatus,
  AttemptStatus,
  CourseStatus,
  EnrollmentStatus,
  GradeCategory,
  GradingMethod,
  UserRole,
  UserStatus,
} from '../src/generated/prisma/enums.js';
import { Prisma } from '../src/generated/prisma/client.js';
import { JobQueue } from '../src/common/jobs/job-queue.js';
import { NotifyJobType } from '../src/modules/notification/notification.service.js';

/**
 * Lịch: hạn bài tập / đề kiểm tra tự gộp vào danh sách sự kiện lúc đọc (không sinh CalendarEvent),
 * chỉ hoạt động đã công bố của khóa học người dùng có quyền thấy; không sửa / xóa được qua API sự kiện.
 */
describe('Calendar deadlines (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  let teacher: { id: bigint; token: string };
  let student: { id: bigint; token: string };
  let outsider: { id: bigint; token: string };
  let courseId: bigint;
  let assignmentId: bigint;
  let quizId: bigint;
  const DAY = 24 * 60 * 60 * 1000;
  const auth = (t: { token: string }) => ({ Authorization: `Bearer ${t.token}` });
  /**
   * NC-A3: thông báo cho cả lớp được phát bởi việc nền (hàng đợi `notify`). Worker tắt khi NODE_ENV=test →
   * chạy các việc notify.* đang chờ (`drain`) rồi đọc; vài lượt ngắn phòng khi worker nền đang giữ việc.
   */
  const eventually = async <T>(read: () => Promise<T>, check: (value: T) => boolean): Promise<T> => {
    const queue = app.get(JobQueue, { strict: false }) as unknown as { drain?: (o: { types: string[] }) => Promise<number> };
    let value!: T;
    for (let round = 0; round < 20; round++) {
      await queue?.drain?.({ types: Object.values(NotifyJobType) });
      value = await read();
      if (check(value)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    return value;
  };
  const sameTypes = (expected: string[]) => (list: { type: string }[]) =>
    JSON.stringify(list.map((n) => n.type).sort()) === JSON.stringify([...expected].sort());

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, transformOptions: { enableImplicitConversion: true } }));
    await app.init();
    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);

    const passwordHash = await bcrypt.hash('Password123@', 10);
    const now = Date.now();
    const jwtSecret = process.env.JWT_SECRET || process.env.JWT_ACCESS_SECRET || 'eduhub_super_secret_jwt_access_key_2026_dev_hcmute';
    const makeUser = async (prefix: string, role: UserRole) => {
      const user = await prisma.user.create({
        data: { email: `e2e_cal_${prefix}_${now}@eduhub.com`, fullName: `E2E ${prefix}`, passwordHash, role, status: UserStatus.ACTIVE },
      });
      return { id: user.id, token: jwtService.sign({ sub: user.id.toString(), role: user.role, email: user.email }, { secret: jwtSecret }) };
    };
    teacher = await makeUser('teacher', UserRole.TEACHER);
    student = await makeUser('student', UserRole.STUDENT);
    outsider = await makeUser('outsider', UserRole.STUDENT);

    const course = await prisma.course.create({
      data: { name: 'Khóa học E2E Calendar', courseCode: `E2C${now.toString().slice(-5)}`, ownerId: teacher.id, status: CourseStatus.ACTIVE },
    });
    courseId = course.id;
    const moduleId = (await prisma.module.create({ data: { courseId, title: 'Chung', orderIndex: 1, isDefault: true } })).id;
    await prisma.enrollment.create({ data: { courseId, studentId: student.id, status: EnrollmentStatus.ACTIVE } });

    assignmentId = (await prisma.assignment.create({
      data: {
        courseId, moduleId, createdBy: teacher.id, title: 'BT hạn ngày mai', maxScore: new Prisma.Decimal(10),
        openAt: new Date(now - DAY), dueAt: new Date(now + DAY), status: ActivityStatus.PUBLISHED, publishedAt: new Date(),
      },
    })).id;
    await prisma.assignment.create({
      data: {
        courseId, moduleId, createdBy: teacher.id, title: 'BT nháp', maxScore: new Prisma.Decimal(10),
        openAt: new Date(now), dueAt: new Date(now + DAY), status: ActivityStatus.DRAFT,
      },
    });
    quizId = (await prisma.quiz.create({
      data: {
        courseId, moduleId, createdBy: teacher.id, title: 'Quiz hạn 3 ngày', openAt: new Date(now - DAY), dueAt: new Date(now + 3 * DAY),
        maxAttempts: 1, status: ActivityStatus.PUBLISHED, publishedAt: new Date(),
      },
    })).id;
    // Sự kiện thủ công của khóa học để kiểm tra gộp + sắp xếp
    await prisma.calendarEvent.create({
      data: { courseId, createdBy: teacher.id, scope: 'COURSE', title: 'Buổi học', startAt: new Date(now + 2 * DAY), endAt: new Date(now + 2 * DAY + 3_600_000) },
    });
  });

  afterAll(async () => {
    if (courseId) await prisma.course.deleteMany({ where: { id: courseId } });
    await prisma.user.deleteMany({ where: { id: { in: [teacher.id, student.id, outsider.id] } } });
    await app.close();
  });

  it('1. Học viên trong khóa thấy hạn bài tập + hạn đề (đã công bố), không thấy bài nháp; sắp theo thời gian', async () => {
    const res = await request(app.getHttpServer()).get('/calendar-events').set(auth(student));
    expect(res.status).toBe(200);
    const events: { id: string; sourceType: string; sourceId: string | null; canEdit: boolean; startAt: string; title: string; courseId: string | null }[] = res.body.data;
    const mine = events.filter((e) => e.courseId === courseId.toString());
    expect(mine.map((e) => e.id)).toEqual(expect.arrayContaining([`assignment-${assignmentId}`, `quiz-${quizId}`]));
    expect(mine.some((e) => e.title.includes('BT nháp'))).toBe(false);

    const asg = mine.find((e) => e.id === `assignment-${assignmentId}`)!;
    expect(asg).toMatchObject({ sourceType: 'ASSIGNMENT_DEADLINE', sourceId: assignmentId.toString(), canEdit: false, title: 'Hạn nộp: BT hạn ngày mai', course: { courseCode: null } });
    const quiz = mine.find((e) => e.id === `quiz-${quizId}`)!;
    expect(quiz).toMatchObject({ sourceType: 'QUIZ_DEADLINE', canEdit: false });
    // Tổng quan hoạt động cho popup: thang điểm, tình trạng của chính học viên (không lộ số liệu lớp)
    expect((asg as unknown as { activity: unknown }).activity).toMatchObject({ title: 'BT hạn ngày mai', maxScore: '10.00', my: { state: 'NOT_SUBMITTED' }, stats: null });
    expect((quiz as unknown as { activity: unknown }).activity).toMatchObject({ maxAttempts: 1, my: { attemptsUsed: 0, inProgress: false }, stats: null });

    // Thứ tự: hạn BT (ngày mai) < buổi học (2 ngày) < hạn quiz (3 ngày)
    const times = mine.map((e) => new Date(e.startAt).getTime());
    expect([...times].sort((a, b) => a - b)).toEqual(times);
  });

  it('2. Người ngoài khóa không thấy; giáo viên phụ trách thấy; lọc scope=PERSONAL / courseId khác loại bỏ deadline', async () => {
    const server = app.getHttpServer();
    const out = await request(server).get('/calendar-events').set(auth(outsider));
    expect(out.body.data.some((e: { courseId: string | null }) => e.courseId === courseId.toString())).toBe(false);

    const t = await request(server).get('/calendar-events').set(auth(teacher));
    const tAsg = t.body.data.find((e: { id: string }) => e.id === `assignment-${assignmentId}`);
    expect(tAsg.activity).toMatchObject({ my: null, stats: { done: 0, total: 1 } });

    const personal = await request(server).get('/calendar-events?scope=PERSONAL').set(auth(student));
    expect(personal.body.data.some((e: { sourceType: string }) => e.sourceType !== 'MANUAL')).toBe(false);

    const filtered = await request(server).get(`/calendar-events?courseId=${courseId}`).set(auth(student));
    expect(filtered.body.data.some((e: { id: string }) => e.id === `quiz-${quizId}`)).toBe(true);

    // Khoảng thời gian: chỉ 0–2 ngày → không có hạn quiz (3 ngày)
    const from = new Date().toISOString();
    const to = new Date(Date.now() + 2 * DAY).toISOString();
    const ranged = await request(server).get(`/calendar-events?from=${from}&to=${to}`).set(auth(student));
    expect(ranged.body.data.some((e: { id: string }) => e.id === `assignment-${assignmentId}`)).toBe(true);
    expect(ranged.body.data.some((e: { id: string }) => e.id === `quiz-${quizId}`)).toBe(false);

    // Khoảng chỉ chứa ngày MỞ (hôm qua) mà không chứa hạn chót → vẫn trả về để lịch hiện mốc "Bắt đầu"
    const opened = await request(server)
      .get(`/calendar-events?from=${new Date(Date.now() - 2 * DAY).toISOString()}&to=${new Date(Date.now() - DAY / 2).toISOString()}`)
      .set(auth(student));
    const openedQuiz = opened.body.data.find((e: { id: string }) => e.id === `quiz-${quizId}`);
    expect(openedQuiz).toBeDefined();
    expect(new Date(openedQuiz.activity.openAt).getTime()).toBeLessThan(new Date(openedQuiz.endAt).getTime());
  });

  it('4. Học viên chỉ sửa / xóa được lịch do chính mình tạo; sự kiện khóa học của giáo viên là chỉ đọc', async () => {
    const server = app.getHttpServer();
    const courseEvent = await prisma.calendarEvent.create({
      data: { courseId, createdBy: teacher.id, scope: 'COURSE', title: 'Buổi học GV tạo', startAt: new Date(Date.now() + DAY), endAt: new Date(Date.now() + DAY + 3_600_000) },
    });

    // Học viên thấy sự kiện khóa học nhưng canEdit = false
    const list = await request(server).get('/calendar-events').set(auth(student));
    const seen = list.body.data.find((e: { id: string }) => e.id === courseEvent.id.toString());
    expect(seen).toMatchObject({ scope: 'COURSE', canEdit: false });

    // Học viên không sửa / xóa / đánh dấu được sự kiện của giáo viên
    expect((await request(server).patch(`/calendar-events/${courseEvent.id}`).set(auth(student)).send({ title: 'Sửa trộm' })).status).toBe(403);
    expect((await request(server).delete(`/calendar-events/${courseEvent.id}`).set(auth(student))).status).toBe(403);
    expect((await prisma.calendarEvent.findUniqueOrThrow({ where: { id: courseEvent.id } })).title).toBe('Buổi học GV tạo');

    // Học viên tạo lịch cá nhân → canEdit = true, sửa / xóa được
    const created = await request(server)
      .post('/calendar-events')
      .set(auth(student))
      .send({ title: 'Tự học', scope: 'PERSONAL', startAt: new Date(Date.now() + DAY).toISOString(), durationMinutes: 60 });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({ scope: 'PERSONAL', canEdit: true });
    const personalId = created.body.data.id;

    // Học viên khác không thấy và không đụng được lịch cá nhân này (404, không lộ sự tồn tại)
    expect((await request(server).patch(`/calendar-events/${personalId}`).set(auth(outsider)).send({ title: 'x' })).status).toBe(404);
    expect((await request(server).delete(`/calendar-events/${personalId}`).set(auth(outsider))).status).toBe(404);

    const edited = await request(server).patch(`/calendar-events/${personalId}`).set(auth(student)).send({ title: 'Tự học Prisma' });
    expect(edited.status).toBe(200);
    expect(edited.body.data.title).toBe('Tự học Prisma');
    expect((await request(server).delete(`/calendar-events/${personalId}`).set(auth(student))).status).toBe(200);

    // Việc cần làm đã xong đổi thành sự kiện → bỏ cờ "đã xong" (sự kiện không có trạng thái xong)
    const task = await request(server)
      .post('/calendar-events')
      .set(auth(student))
      .send({ title: 'Đọc tài liệu', scope: 'PERSONAL', itemType: 'TASK', startAt: new Date(Date.now() + DAY).toISOString() });
    expect(task.status).toBe(201);
    const taskId = task.body.data.id;
    expect((await request(server).patch(`/calendar-events/${taskId}`).set(auth(student)).send({ isCompleted: true })).body.data.isCompleted).toBe(true);
    const asEvent = await request(server).patch(`/calendar-events/${taskId}`).set(auth(student)).send({ itemType: 'EVENT' });
    expect(asEvent.body.data).toMatchObject({ itemType: 'EVENT', isCompleted: false });
    await request(server).delete(`/calendar-events/${taskId}`).set(auth(student));

    // Học viên không tạo được sự kiện khóa học
    const asCourse = await request(server)
      .post('/calendar-events')
      .set(auth(student))
      .send({ title: 'Giả sự kiện lớp', scope: 'COURSE', courseId: courseId.toString(), startAt: new Date(Date.now() + DAY).toISOString() });
    expect(asCourse.status).toBe(403);
  });

  it('5. Sự kiện khóa học gắn hoạt động liên quan: chỉ hoạt động cùng khóa; học viên chỉ thấy liên kết đã công bố', async () => {
    const server = app.getHttpServer();
    const startAt = new Date(Date.now() + 2 * DAY).toISOString();

    // Danh sách hoạt động để gắn: giáo viên chủ khóa thấy (kể cả nháp); học viên bị chặn
    const linkable = await request(server).get(`/calendar-events/linkable-activities?courseId=${courseId}`).set(auth(teacher));
    expect(linkable.status).toBe(200);
    const all = linkable.body.data.flatMap((m: { items: { type: string; id: string; title: string }[] }) => m.items);
    expect(all.some((i: { type: string; id: string }) => i.type === 'ASSIGNMENT' && i.id === assignmentId.toString())).toBe(true);
    expect(all.some((i: { title: string }) => i.title === 'BT nháp')).toBe(true);
    expect((await request(server).get(`/calendar-events/linkable-activities?courseId=${courseId}`).set(auth(student))).status).toBe(403);

    // Gắn bài tập đã công bố → học viên thấy liên kết
    const linked = await request(server)
      .post('/calendar-events')
      .set(auth(teacher))
      .send({ title: 'Chữa bài tập', scope: 'COURSE', courseId: courseId.toString(), startAt, linkedType: 'ASSIGNMENT', linkedId: assignmentId.toString() });
    expect(linked.status).toBe(201);
    expect(linked.body.data.linkedActivity).toMatchObject({ type: 'ASSIGNMENT', id: assignmentId.toString(), title: 'BT hạn ngày mai' });
    const studentView = (await request(server).get('/calendar-events').set(auth(student))).body.data.find((e: { id: string }) => e.id === linked.body.data.id);
    expect(studentView.linkedActivity).toMatchObject({ type: 'ASSIGNMENT', id: assignmentId.toString() });

    // Gắn bài tập nháp → giáo viên thấy, học viên KHÔNG thấy liên kết
    const draft = await prisma.assignment.findFirstOrThrow({ where: { courseId, title: 'BT nháp' } });
    const toDraft = await request(server)
      .patch(`/calendar-events/${linked.body.data.id}`)
      .set(auth(teacher))
      .send({ linkedType: 'ASSIGNMENT', linkedId: draft.id.toString() });
    expect(toDraft.body.data.linkedActivity).toMatchObject({ id: draft.id.toString() });
    const hidden = (await request(server).get('/calendar-events').set(auth(student))).body.data.find((e: { id: string }) => e.id === linked.body.data.id);
    expect(hidden.linkedActivity).toBeNull();

    // Bỏ liên kết bằng null
    const cleared = await request(server).patch(`/calendar-events/${linked.body.data.id}`).set(auth(teacher)).send({ linkedType: null, linkedId: null });
    expect(cleared.body.data.linkedActivity).toBeNull();

    // Hoạt động của khóa khác / thiếu id / gắn vào lịch cá nhân → 400
    const other = await prisma.course.create({ data: { name: 'Khác', courseCode: `E2X${Date.now().toString().slice(-5)}`, ownerId: teacher.id } });
    const otherModule = await prisma.module.create({ data: { courseId: other.id, title: 'Chung', orderIndex: 1, isDefault: true } });
    const otherAsg = await prisma.assignment.create({
      data: { courseId: other.id, moduleId: otherModule.id, createdBy: teacher.id, title: 'BT khóa khác', maxScore: new Prisma.Decimal(10), openAt: new Date(), dueAt: new Date(Date.now() + DAY), status: ActivityStatus.PUBLISHED },
    });
    const cross = await request(server)
      .post('/calendar-events')
      .set(auth(teacher))
      .send({ title: 'x', scope: 'COURSE', courseId: courseId.toString(), startAt, linkedType: 'ASSIGNMENT', linkedId: otherAsg.id.toString() });
    expect(cross.status).toBe(400);
    expect((await request(server).post('/calendar-events').set(auth(teacher)).send({ title: 'x', scope: 'COURSE', courseId: courseId.toString(), startAt, linkedType: 'QUIZ' })).status).toBe(400);
    expect((await request(server).post('/calendar-events').set(auth(student)).send({ title: 'x', scope: 'PERSONAL', startAt, linkedType: 'QUIZ', linkedId: quizId.toString() })).status).toBe(400);
    await prisma.course.delete({ where: { id: other.id } });

    // Xóa hoạt động → sự kiện vẫn còn, liên kết tự bỏ (ON DELETE SET NULL)
    const tmp = await request(server)
      .post('/calendar-events')
      .set(auth(teacher))
      .send({ title: 'Gắn đề', scope: 'COURSE', courseId: courseId.toString(), startAt, linkedType: 'QUIZ', linkedId: quizId.toString() });
    expect(tmp.body.data.linkedActivity).toMatchObject({ type: 'QUIZ' });
    await prisma.quiz.delete({ where: { id: quizId } });
    const after = await prisma.calendarEvent.findUniqueOrThrow({ where: { id: BigInt(tmp.body.data.id) } });
    expect(after.linkedQuizId).toBeNull();
  });

  it('6. Giáo viên tạo bài tập qua API → hạn nộp tự xuất hiện trên lịch học viên khi công bố, cập nhật khi đổi hạn / đóng', async () => {
    const server = app.getHttpServer();
    const mod = await prisma.module.findFirstOrThrow({ where: { courseId } });
    const findDeadline = async (who: { token: string }, id: string) =>
      ((await request(server).get('/calendar-events').set(auth(who))).body.data as { id: string; startAt: string; sourceStatus?: string; title: string }[]).find(
        (e) => e.id === `assignment-${id}`,
      );

    // 1) Tạo bài tập (nháp) → chưa lên lịch học viên
    const due1 = new Date(Date.now() + 4 * DAY);
    const created = await request(server)
      .post(`/courses/${courseId}/assignments`)
      .set(auth(teacher))
      .send({ moduleId: mod.id.toString(), title: 'BT tạo qua API', maxScore: 10, openAt: new Date().toISOString(), dueAt: due1.toISOString() });
    expect(created.status).toBe(201);
    const id = created.body.data.id as string;
    expect(created.body.data.status).toBe('DRAFT');
    expect(await findDeadline(student, id)).toBeUndefined();

    // 2) Công bố → học viên trong lớp thấy ngay, đúng hạn; người ngoài lớp không thấy
    expect((await request(server).post(`/courses/${courseId}/assignments/${id}/publish`).set(auth(teacher))).status).toBeLessThan(300);
    const seen = await findDeadline(student, id);
    expect(seen).toMatchObject({ title: 'Hạn nộp: BT tạo qua API', sourceStatus: 'PUBLISHED' });
    expect(new Date(seen!.startAt).getTime()).toBe(due1.getTime());
    expect(await findDeadline(outsider, id)).toBeUndefined();

    // 3) Đổi hạn → lịch cập nhật theo (không có bản ghi CalendarEvent cũ bị lệch)
    const due2 = new Date(Date.now() + 6 * DAY);
    const patched = await request(server).patch(`/courses/${courseId}/assignments/${id}`).set(auth(teacher)).send({ dueAt: due2.toISOString() });
    expect(patched.status).toBe(200);
    expect(new Date((await findDeadline(student, id))!.startAt).getTime()).toBe(due2.getTime());
    const personalDue = new Date(due2.getTime() + DAY);
    await prisma.assignmentOverride.create({
      data: { assignmentId: BigInt(id), studentId: student.id, dueAt: personalDue },
    });
    const personalRange = { from: personalDue.toISOString(), to: new Date(personalDue.getTime() + DAY).toISOString() };
    const personalCalendar = await request(server).get('/calendar-events').query(personalRange).set(auth(student)).expect(200);
    expect(personalCalendar.body.data).toContainEqual(expect.objectContaining({ id: `assignment-${id}`, startAt: personalDue.toISOString() }));
    expect(new Date((await findDeadline(teacher, id))!.startAt).getTime()).toBe(due2.getTime());

    // 4) Đóng bài tập → vẫn trên lịch, gắn trạng thái Đã đóng
    expect((await request(server).post(`/courses/${courseId}/assignments/${id}/close`).set(auth(teacher))).status).toBeLessThan(300);
    expect(await findDeadline(student, id)).toMatchObject({ sourceStatus: 'CLOSED' });

    // Không sinh bản ghi sự kiện nào trong bảng calendar_events cho hạn nộp
    expect(await prisma.calendarEvent.count({ where: { title: { contains: 'BT tạo qua API' } } })).toBe(0);
  });

  it('3. Không thể sửa / xóa sự kiện deadline qua API sự kiện (mã không hợp lệ → 400)', async () => {
    const server = app.getHttpServer();
    // Mã khóa học không phải số nguyên dương → 400 (trước đây "1.5" lọt qua IsNumberString rồi BigInt() ném lỗi 500)
    for (const bad of ['1.5', '-1', '0', 'abc']) {
      expect((await request(server).get(`/calendar-events?courseId=${bad}`).set(auth(student))).status).toBe(400);
    }
    expect(
      (await request(server).post('/calendar-events').set(auth(teacher)).send({ title: 'x', scope: 'COURSE', courseId: '1.5', startAt: new Date().toISOString() })).status,
    ).toBe(400);
    expect((await request(server).patch(`/calendar-events/assignment-${assignmentId}`).set(auth(teacher)).send({ title: 'x' })).status).toBe(400);
    expect((await request(server).delete(`/calendar-events/quiz-${quizId}`).set(auth(teacher))).status).toBe(400);
  });

  it('7. Khóa học đã lưu trữ: hạn nộp và sự kiện khóa học không còn trên lịch (giáo viên và học viên)', async () => {
    const server = app.getHttpServer();
    const ids = async (who: { token: string }) =>
      ((await request(server).get('/calendar-events').set(auth(who))).body.data as { courseId: string | null }[]).filter((e) => e.courseId === courseId.toString()).length;
    expect(await ids(student)).toBeGreaterThan(0);
    await prisma.course.update({ where: { id: courseId }, data: { status: CourseStatus.ARCHIVED } });
    try {
      expect(await ids(student)).toBe(0);
      expect(await ids(teacher)).toBe(0);
    } finally {
      await prisma.course.update({ where: { id: courseId }, data: { status: CourseStatus.ACTIVE } });
    }
  });

  it('8. Popup hạn nộp: điểm nhập thẳng trong sổ điểm → học viên "đã chấm"; thống kê lớp bỏ lượt đang làm và học viên đã rời lớp', async () => {
    const server = app.getHttpServer();
    const find = async (who: { token: string }, id: string) =>
      (await request(server).get('/calendar-events').set(auth(who))).body.data.find((e: { id: string }) => e.id === id);

    // Giáo viên nhập điểm thẳng trong sổ (học viên chưa nộp online) → lịch học viên hiện "đã chấm", không còn "chưa nộp"
    const item = await prisma.gradeItem.create({
      data: { courseId, category: GradeCategory.ASSIGNMENT, assignmentId, maxScore: new Prisma.Decimal(10) },
    });
    await prisma.grade.create({
      data: { gradeItemId: item.id, studentId: student.id, score: new Prisma.Decimal(8), gradingMethod: GradingMethod.MANUAL, gradedBy: teacher.id, gradedAt: new Date() },
    });
    expect((await find(student, `assignment-${assignmentId}`)).activity.my.state).toBe('GRADED');

    // Lượt đang làm dở chưa tính "đã làm"; học viên đã rời lớp không được đếm
    const mod = await prisma.module.findFirstOrThrow({ where: { courseId } });
    const quiz8 = await prisma.quiz.create({
      data: {
        courseId, moduleId: mod.id, createdBy: teacher.id, title: 'Quiz thống kê', openAt: new Date(Date.now() - DAY), dueAt: new Date(Date.now() + DAY),
        maxAttempts: 1, status: ActivityStatus.PUBLISHED, publishedAt: new Date(),
      },
    });
    const attempt = await prisma.quizAttempt.create({
      data: { quizId: quiz8.id, studentId: student.id, attemptNumber: 1, status: AttemptStatus.IN_PROGRESS, startedAt: new Date() },
    });
    expect((await find(teacher, `quiz-${quiz8.id}`)).activity.stats).toMatchObject({ done: 0, total: 1 });
    await prisma.quizAttempt.update({ where: { id: attempt.id }, data: { status: AttemptStatus.GRADED, submittedAt: new Date(), gradedAt: new Date(), totalScore: new Prisma.Decimal(1) } });
    expect((await find(teacher, `quiz-${quiz8.id}`)).activity.stats).toMatchObject({ done: 1, total: 1 });
    await prisma.enrollment.updateMany({ where: { courseId, studentId: student.id }, data: { status: EnrollmentStatus.REMOVED } });
    try {
      expect((await find(teacher, `quiz-${quiz8.id}`)).activity.stats).toMatchObject({ done: 0, total: 0 });
    } finally {
      await prisma.enrollment.updateMany({ where: { courseId, studentId: student.id }, data: { status: EnrollmentStatus.ACTIVE } });
      await prisma.quizAttempt.delete({ where: { id: attempt.id } });
      await prisma.quiz.delete({ where: { id: quiz8.id } });
      await prisma.grade.deleteMany({ where: { gradeItemId: item.id } });
      await prisma.gradeItem.delete({ where: { id: item.id } });
    }
  });

  it('9. CS-31: đổi giờ sự kiện khóa học → thông báo MỚI "đã thay đổi"; hủy buổi chưa diễn ra → "đã hủy"; ghi bù buổi đã qua → không báo', async () => {
    const server = app.getHttpServer();
    const notificationsOf = () =>
      prisma.notification.findMany({ where: { recipientId: student.id, courseId }, select: { type: true, title: true } });
    // Phát hết thông báo còn xếp hàng từ các bước trước rồi mới xóa sạch để bắt đầu
    await eventually(notificationsOf, () => true);
    await prisma.notification.deleteMany({ where: { recipientId: student.id } });

    const start = new Date(Date.now() + 5 * DAY);
    const created = await request(server)
      .post('/calendar-events')
      .set(auth(teacher))
      .send({ title: 'Học bù', scope: 'COURSE', courseId: courseId.toString(), startAt: start.toISOString(), durationMinutes: 90 });
    expect(created.status).toBe(201);
    const eventId = created.body.data.id;
    expect((await eventually(notificationsOf, sameTypes(['EVENT_NEW']))).map((n) => n.type)).toEqual(['EVENT_NEW']);

    // Chỉ đổi tiêu đề → sửa ngầm
    await request(server).patch(`/calendar-events/${eventId}`).set(auth(teacher)).send({ title: 'Học bù tuần 5' }).expect(200);
    expect((await notificationsOf()).map((n) => n.type)).toEqual(['EVENT_NEW']);

    // Dời giờ → thông báo mới (người đã đọc thông báo cũ vẫn được báo)
    await request(server)
      .patch(`/calendar-events/${eventId}`)
      .set(auth(teacher))
      .send({ startAt: new Date(start.getTime() - 2 * DAY).toISOString(), durationMinutes: 90 })
      .expect(200);
    const afterMove = await eventually(notificationsOf, sameTypes(['ACTIVITY_UPDATED', 'EVENT_NEW']));
    expect(afterMove.map((n) => n.type).sort()).toEqual(['ACTIVITY_UPDATED', 'EVENT_NEW']);
    expect(afterMove.find((n) => n.type === 'ACTIVITY_UPDATED')!.title).toBe('Sự kiện đã thay đổi: Học bù tuần 5');

    // Hủy → thông báo cũ được thu hồi, học viên nhận "đã hủy"
    await request(server).delete(`/calendar-events/${eventId}`).set(auth(teacher)).expect(200);
    expect((await eventually(notificationsOf, sameTypes(['EVENT_CANCELLED']))).map((n) => n.type)).toEqual(['EVENT_CANCELLED']);

    // Ghi bù một buổi đã kết thúc → không có "Sự kiện mới"
    const past = await request(server)
      .post('/calendar-events')
      .set(auth(teacher))
      .send({ title: 'Buổi đã dạy', scope: 'COURSE', courseId: courseId.toString(), startAt: new Date(Date.now() - 2 * DAY).toISOString(), durationMinutes: 60 });
    expect(past.status).toBe(201);
    expect((await notificationsOf()).map((n) => n.type)).toEqual(['EVENT_CANCELLED']);
    await prisma.calendarEvent.delete({ where: { id: BigInt(past.body.data.id) } });
    await prisma.notification.deleteMany({ where: { recipientId: student.id } });
  });

  it('10. NC-A2: thống kê lớp bằng truy vấn tổng hợp cho kết quả y hệt cách đếm từng dòng (DB thật)', async () => {
    const server = app.getHttpServer();
    const mod = await prisma.module.findFirstOrThrow({ where: { courseId } });
    const passwordHash = await bcrypt.hash('Password123@', 4);
    const stamp = Date.now();
    // Thêm 2 học viên: một đang học, một đã rời lớp
    const [active2, removed] = await Promise.all(
      ['active2', 'removed'].map((p) =>
        prisma.user.create({ data: { email: `e2e_cal_${p}_${stamp}@eduhub.com`, fullName: p, passwordHash, role: UserRole.STUDENT, status: UserStatus.ACTIVE } }),
      ),
    );
    await prisma.enrollment.createMany({
      data: [
        { courseId, studentId: active2.id, status: EnrollmentStatus.ACTIVE },
        { courseId, studentId: removed.id, status: EnrollmentStatus.REMOVED },
      ],
    });
    const a10 = await prisma.assignment.create({
      data: {
        courseId, moduleId: mod.id, createdBy: teacher.id, title: 'BT thống kê', maxScore: new Prisma.Decimal(10),
        openAt: new Date(Date.now() - DAY), dueAt: new Date(Date.now() + DAY), status: ActivityStatus.PUBLISHED, publishedAt: new Date(),
      },
    });
    const q10 = await prisma.quiz.create({
      data: {
        courseId, moduleId: mod.id, createdBy: teacher.id, title: 'Đề thống kê', openAt: new Date(Date.now() - DAY), dueAt: new Date(Date.now() + DAY),
        maxAttempts: 3, status: ActivityStatus.PUBLISHED, publishedAt: new Date(),
      },
    });
    try {
      // Bài nộp: 2 học viên đang học + 1 người đã rời lớp (không được tính)
      await prisma.submission.createMany({
        data: [student.id, active2.id, removed.id].map((studentId) => ({ assignmentId: a10.id, studentId })),
      });
      // Lượt làm: học viên 1 làm 2 lượt đã nộp (đếm 1 người), học viên 2 chỉ có lượt đang làm (không tính),
      // người đã rời lớp có lượt đã nộp (không tính)
      const submitted = { status: AttemptStatus.GRADED, startedAt: new Date(), submittedAt: new Date(), gradedAt: new Date(), totalScore: new Prisma.Decimal(1) };
      await prisma.quizAttempt.createMany({
        data: [
          { quizId: q10.id, studentId: student.id, attemptNumber: 1, ...submitted },
          { quizId: q10.id, studentId: student.id, attemptNumber: 2, ...submitted },
          { quizId: q10.id, studentId: active2.id, attemptNumber: 1, status: AttemptStatus.IN_PROGRESS, startedAt: new Date() },
          { quizId: q10.id, studentId: removed.id, attemptNumber: 1, ...submitted },
        ],
      });

      const events = (await request(server).get('/calendar-events').set(auth(teacher))).body.data as { id: string; activity: { stats: unknown } }[];
      expect(events.find((e) => e.id === `assignment-${a10.id}`)!.activity.stats).toEqual({ done: 2, total: 2 });
      expect(events.find((e) => e.id === `quiz-${q10.id}`)!.activity.stats).toEqual({ done: 1, total: 2 });

      // NC-A5: bài tập / đề đã vào thùng rác không còn trên lịch
      await prisma.assignment.update({ where: { id: a10.id }, data: { deletedAt: new Date(), deletedBy: teacher.id } });
      await prisma.quiz.update({ where: { id: q10.id }, data: { deletedAt: new Date(), deletedBy: teacher.id } });
      const after = (await request(server).get('/calendar-events').set(auth(student))).body.data as { id: string }[];
      expect(after.some((e) => e.id === `assignment-${a10.id}` || e.id === `quiz-${q10.id}`)).toBe(false);
    } finally {
      await prisma.quizAttempt.deleteMany({ where: { quizId: q10.id } });
      await prisma.submission.deleteMany({ where: { assignmentId: a10.id } });
      await prisma.quiz.delete({ where: { id: q10.id } });
      await prisma.assignment.delete({ where: { id: a10.id } });
      await prisma.enrollment.deleteMany({ where: { studentId: { in: [active2.id, removed.id] } } });
      await prisma.user.deleteMany({ where: { id: { in: [active2.id, removed.id] } } });
    }
  });
});
