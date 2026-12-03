import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import { AppModule } from '../src/app.module.js';
import { JobQueue } from '../src/common/jobs/job-queue.js';
import { NotifyJobType } from '../src/modules/notification/notification.service.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { QuizGradeSyncService } from '../src/modules/quiz-attempt/quiz-grade-sync.service.js';
import {
  ActivityStatus,
  AttemptStatus,
  CourseStatus,
  EnrollmentStatus,
  GradeCategory,
  GradingMethod,
  SubmissionStatus,
  UserRole,
  UserStatus,
} from '../src/generated/prisma/enums.js';
import { Prisma } from '../src/generated/prisma/client.js';

/**
 * Sổ điểm: giáo viên sửa điểm thủ công (upsert Grade + GradeHistory), ghi đè điểm quiz không bị chấm lại,
 * xuất CSV / Excel; học viên chỉ xem điểm của mình (IDOR → 404).
 */
describe('Gradebook (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  let teacher: { id: bigint; token: string };
  let otherTeacher: { id: bigint; token: string };
  let student: { id: bigint; token: string };
  let student2: { id: bigint; token: string };
  let outsider: { id: bigint; token: string };
  let courseId: bigint;
  let moduleId: bigint;
  let assignmentItemId: bigint;
  let quizId: bigint;
  let quizItemId: bigint;
  let draftItemId: bigint;
  const DAY = 24 * 60 * 60 * 1000;

  const base = () => `/courses/${courseId.toString()}/gradebook`;
  const cell = (itemId: bigint, studentId: bigint) => `${base()}/items/${itemId.toString()}/students/${studentId.toString()}`;
  const auth = (t: { token: string }) => ({ Authorization: `Bearer ${t.token}` });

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
        data: { email: `e2e_gb_${prefix}_${now}@eduhub.com`, fullName: `E2E ${prefix}`, passwordHash, role, status: UserStatus.ACTIVE },
      });
      return { id: user.id, token: jwtService.sign({ sub: user.id.toString(), role: user.role, email: user.email }, { secret: jwtSecret }) };
    };
    teacher = await makeUser('teacher', UserRole.TEACHER);
    otherTeacher = await makeUser('teacher2', UserRole.TEACHER);
    student = await makeUser('student', UserRole.STUDENT);
    student2 = await makeUser('student2', UserRole.STUDENT);
    outsider = await makeUser('outsider', UserRole.STUDENT);

    const course = await prisma.course.create({
      data: { name: 'Khóa học E2E Gradebook', courseCode: `E2G${now.toString().slice(-5)}`, ownerId: teacher.id, status: CourseStatus.ACTIVE },
    });
    courseId = course.id;
    moduleId = (await prisma.module.create({ data: { courseId, title: 'Chung', orderIndex: 1, isDefault: true } })).id;
    for (const s of [student, student2]) {
      await prisma.enrollment.create({ data: { courseId, studentId: s.id, status: EnrollmentStatus.ACTIVE } });
    }

    // Bài tập đã công bố (thang 10) + bài nộp của student
    const assignment = await prisma.assignment.create({
      data: {
        courseId, moduleId, createdBy: teacher.id, title: 'Bài tập E2E', maxScore: new Prisma.Decimal(10),
        openAt: new Date(now - DAY), dueAt: new Date(now + DAY), status: ActivityStatus.PUBLISHED, publishedAt: new Date(),
      },
    });
    assignmentItemId = (await prisma.gradeItem.create({
      data: { courseId, category: GradeCategory.ASSIGNMENT, assignmentId: assignment.id, maxScore: new Prisma.Decimal(10) },
    })).id;
    await prisma.submission.create({ data: { assignmentId: assignment.id, studentId: student.id, content: '<p>bài</p>', submittedAt: new Date() } });

    // Đề kiểm tra đã công bố (thang 4) — điểm tự động sẽ được đồng bộ từ lượt làm
    quizId = (await prisma.quiz.create({
      data: {
        courseId, moduleId, createdBy: teacher.id, title: 'Quiz E2E', openAt: new Date(now - DAY), dueAt: new Date(now + DAY),
        maxAttempts: 2, status: ActivityStatus.PUBLISHED, publishedAt: new Date(),
      },
    })).id;
    quizItemId = (await prisma.gradeItem.create({
      data: { courseId, category: GradeCategory.QUIZ, quizId, maxScore: new Prisma.Decimal(4) },
    })).id;

    // Bài tập nháp → không xuất hiện trong sổ điểm, không nhập điểm được
    const draft = await prisma.assignment.create({
      data: {
        courseId, moduleId, createdBy: teacher.id, title: 'Nháp', maxScore: new Prisma.Decimal(10),
        openAt: new Date(now + DAY), dueAt: new Date(now + 2 * DAY), status: ActivityStatus.DRAFT,
      },
    });
    draftItemId = (await prisma.gradeItem.create({
      data: { courseId, category: GradeCategory.ASSIGNMENT, assignmentId: draft.id, maxScore: new Prisma.Decimal(10) },
    })).id;
  });

  afterAll(async () => {
    if (courseId) {
      // CS-63: bài nộp, lượt làm, điểm, lịch sử điểm là Restrict → xóa con trước cha rồi mới xóa khóa học
      await prisma.gradeHistory.deleteMany({ where: { gradeItem: { courseId } } });
      await prisma.grade.deleteMany({ where: { gradeItem: { courseId } } });
      await prisma.resource.deleteMany({ where: { submission: { assignment: { courseId } } } });
      await prisma.submission.deleteMany({ where: { assignment: { courseId } } });
      await prisma.quizAttempt.deleteMany({ where: { quiz: { courseId } } });
      await prisma.course.deleteMany({ where: { id: courseId } });
    }
    await prisma.user.deleteMany({
      where: { id: { in: [teacher.id, otherTeacher.id, student.id, student2.id, outsider.id] } },
    });
    await app.close();
  });

  it('1. Giáo viên chủ khóa học nhập điểm thủ công: Grade MANUAL + GradeHistory, bài nộp chuyển GRADED; lưu lại không đổi → không thêm lịch sử', async () => {
    const server = app.getHttpServer();
    const r1 = await request(server)
      .patch(cell(assignmentItemId, student.id))
      .set(auth(teacher))
      .send({ score: 8.5, feedback: 'Làm tốt\n\nCần chú ý định dạng.', reason: 'Chấm trong sổ điểm' });
    expect(r1.status).toBe(200);
    expect(r1.body.data).toMatchObject({ score: '8.50', scoreOn10: '8.50', gradingMethod: 'MANUAL', overridden: false });
    expect(r1.body.data.feedback).toContain('<p>Làm tốt</p>');

    const submission = await prisma.submission.findFirstOrThrow({ where: { studentId: student.id, assignment: { courseId } } });
    expect(submission.status).toBe(SubmissionStatus.GRADED);

    const history = await request(server).get(`${cell(assignmentItemId, student.id)}/history`).set(auth(teacher));
    expect(history.status).toBe(200);
    expect(history.body.data.history).toHaveLength(1);
    expect(history.body.data.history[0]).toMatchObject({ oldScore: null, newScore: '8.50', actorType: 'USER', reason: 'Chấm trong sổ điểm' });

    // Sửa lần 2 → lịch sử ghi điểm cũ / mới
    const r2 = await request(server).patch(cell(assignmentItemId, student.id)).set(auth(teacher)).send({ score: 9 });
    expect(r2.body.data.score).toBe('9.00');
    expect(r2.body.data.feedback).toContain('Làm tốt'); // không gửi feedback → giữ nguyên
    // Lưu lại y nguyên → idempotent
    await request(server).patch(cell(assignmentItemId, student.id)).set(auth(teacher)).send({ score: 9 });
    const histories = await prisma.gradeHistory.findMany({ where: { gradeItemId: assignmentItemId, studentId: student.id } });
    expect(histories).toHaveLength(2);
    expect(histories.some((h) => h.oldScore?.toFixed(2) === '8.50' && h.newScore?.toFixed(2) === '9.00')).toBe(true);
  });

  it('2. Validate & phân quyền: quá thang điểm 400; đầu điểm nháp 409; học viên ngoài khóa 404; giáo viên khác / học viên gọi → 404', async () => {
    const server = app.getHttpServer();
    expect((await request(server).patch(cell(assignmentItemId, student.id)).set(auth(teacher)).send({ score: 10.5 })).status).toBe(400);
    expect((await request(server).patch(cell(assignmentItemId, student.id)).set(auth(teacher)).send({ score: -1 })).status).toBe(400);
    expect((await request(server).patch(cell(draftItemId, student.id)).set(auth(teacher)).send({ score: 5 })).status).toBe(409);
    expect((await request(server).patch(cell(assignmentItemId, outsider.id)).set(auth(teacher)).send({ score: 5 })).status).toBe(404);
    expect((await request(server).patch(cell(assignmentItemId, student.id)).set(auth(otherTeacher)).send({ score: 5 })).status).toBe(404);
    expect((await request(server).patch(cell(assignmentItemId, student.id)).set(auth(student)).send({ score: 5 })).status).toBe(404);
    expect((await request(server).get(`${base()}/export`).set(auth(otherTeacher))).status).toBe(404);
  });

  it('3. Ghi đè điểm đề kiểm tra: giáo viên sửa tay → MANUAL, đồng bộ điểm tự động sau đó không đè lại', async () => {
    const server = app.getHttpServer();
    const sync = app.get(QuizGradeSyncService);

    // Lượt làm đã chấm 2/4 → điểm sổ tự động 2.00
    await prisma.quizAttempt.create({
      data: { quizId, studentId: student.id, attemptNumber: 1, status: AttemptStatus.GRADED, startedAt: new Date(), submittedAt: new Date(), gradedAt: new Date(), totalScore: new Prisma.Decimal(2) },
    });
    await sync.syncStudentGrade(quizId, student.id);
    let grade = await prisma.grade.findUniqueOrThrow({ where: { uk_grades_grade_item_student: { gradeItemId: quizItemId, studentId: student.id } } });
    expect(grade.score.toFixed(2)).toBe('2.00');
    expect(grade.gradingMethod).toBe(GradingMethod.AUTO);

    // Giáo viên ghi đè 3.5
    const r = await request(server).patch(cell(quizItemId, student.id)).set(auth(teacher)).send({ score: 3.5, reason: 'Lỗi đề câu 2' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ score: '3.50', gradingMethod: 'MANUAL', overridden: true });

    // Lượt mới đạt 4/4 → sync nhưng điểm ghi đè vẫn giữ
    await prisma.quizAttempt.create({
      data: { quizId, studentId: student.id, attemptNumber: 2, status: AttemptStatus.GRADED, startedAt: new Date(), submittedAt: new Date(), gradedAt: new Date(), totalScore: new Prisma.Decimal(4) },
    });
    await sync.syncStudentGrade(quizId, student.id);
    grade = await prisma.grade.findUniqueOrThrow({ where: { uk_grades_grade_item_student: { gradeItemId: quizItemId, studentId: student.id } } });
    expect(grade.score.toFixed(2)).toBe('3.50');
    expect(grade.gradingMethod).toBe(GradingMethod.MANUAL);

    // Ma trận giáo viên phản ánh điểm ghi đè
    const matrix = await request(server).get(base()).set(auth(teacher));
    const row = matrix.body.data.rows.find((x: { student: { id: string } }) => x.student.id === student.id.toString());
    expect(row.grades[quizItemId.toString()]).toMatchObject({ score: '3.50', gradingMethod: 'MANUAL' });

    // Trang đề kiểm tra hiển thị đúng điểm sổ đã ghi đè (không tự tính lại từ các lượt làm) + cờ đã điều chỉnh
    const quizPath = `/courses/${courseId}/quizzes/${quizId}/attempts`;
    const mine = await request(server).get(`${quizPath}/me`).set(auth(student));
    expect(mine.status).toBe(200);
    expect(mine.body.data).toMatchObject({ gradeScore: '3.50', gradeOverridden: true });
    const list = await request(server).get(quizPath).set(auth(teacher));
    const listRow = list.body.data.items.find((x: { student: { id: string } }) => x.student.id === student.id.toString());
    expect(listRow).toMatchObject({ gradeScore: '3.50', gradeOverridden: true, bestScore: '4.00' });
  });

  it('4. Xuất sổ điểm: CSV có BOM + tên học viên; Excel là tệp xlsx hợp lệ; định dạng lạ → 400', async () => {
    const server = app.getHttpServer();
    const csv = await request(server).get(`${base()}/export?format=csv`).set(auth(teacher));
    expect(csv.status).toBe(200);
    expect(csv.headers['content-type']).toContain('text/csv');
    expect(csv.headers['content-disposition']).toContain('.csv');
    const text = csv.text ?? csv.body.toString();
    expect(text.charCodeAt(0)).toBe(0xfeff);
    expect(text).toContain('E2E student');
    expect(text).toContain('Bài tập E2E (/10)');
    // Khóa có cả bài tập lẫn đề kiểm tra → đủ hai cột TB với trọng số gọn (không "50.00%")
    expect(text).toContain('TB Bài tập (50%)');
    expect(text).toContain('TB Đề kiểm tra (50%)');
    expect(text).not.toContain('Nháp'); // đầu điểm nháp không xuất

    const xlsx = await request(server).get(`${base()}/export?format=xlsx`).set(auth(teacher)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(xlsx.status).toBe(200);
    expect(xlsx.headers['content-type']).toContain('spreadsheetml');
    expect((xlsx.body as Buffer).subarray(0, 2).toString()).toBe('PK');

    expect((await request(server).get(`${base()}/export?format=pdf`).set(auth(teacher))).status).toBe(400);
  });

  it('5. Học viên xem điểm của mình: có điểm, nhận xét, lịch sử, TB lớp; không thấy đầu điểm nháp; học viên khác / giáo viên → 404', async () => {
    const server = app.getHttpServer();
    const me = await request(server).get(`${base()}/me`).set(auth(student));
    expect(me.status).toBe(200);
    expect(me.body.data.course.id).toBe(courseId.toString());
    expect(me.body.data.course).not.toHaveProperty('courseCode');
    expect(me.body.data.items.map((i: { id: string }) => i.id).sort()).toEqual([assignmentItemId.toString(), quizItemId.toString()].sort());
    const asg = me.body.data.items.find((i: { id: string }) => i.id === assignmentItemId.toString());
    expect(asg.grade).toMatchObject({ score: '9.00', scoreOn10: '9.00' });
    expect(asg.grade.feedback).toContain('Làm tốt');
    expect(asg.history.length).toBeGreaterThanOrEqual(2);
    // Lớp chỉ có 2 học viên (< 5) → không công bố trung bình lớp, tránh suy ra điểm bạn cùng lớp
    expect(asg.classAverage).toBeNull();
    expect(asg.classAverageHidden).toBe(true);
    expect(me.body.data.classAverages).toMatchObject({ assignmentAvg: null, quizAvg: null, finalScore: null, minGradedStudents: 5 });
    // Bài tập 9/10 → 9.00; quiz 3.5/4 → 8.75; trọng số 50/50 → 8.875 ≈ 8.88
    expect(me.body.data.summary).toMatchObject({ assignmentAvg: '9.00', quizAvg: '8.75', finalScore: '8.88', gradedCount: 2, itemCount: 2 });

    // student2 chưa có điểm nào → ô null, không lộ điểm của student
    const me2 = await request(server).get(`${base()}/me`).set(auth(student2));
    expect(me2.status).toBe(200);
    expect(me2.body.data.items.every((i: { grade: unknown }) => i.grade === null)).toBe(true);
    expect(JSON.stringify(me2.body.data)).not.toContain('Làm tốt');

    expect((await request(server).get(`${base()}/me`).set(auth(outsider))).status).toBe(404);
    expect((await request(server).get(`${base()}/me`).set(auth(teacher))).status).toBe(404);
  });

  it('6. Xóa điểm: lịch sử được giữ (thêm dòng "đã xóa"); bài nộp về chưa chấm; xóa ghi đè quiz → tính lại điểm tự động', async () => {
    const server = app.getHttpServer();

    // Bài tập: xóa điểm 9.00 của student
    const del = await request(server).delete(cell(assignmentItemId, student.id)).set(auth(teacher)).send({ reason: 'Nhập nhầm' });
    expect(del.status).toBe(200);
    expect(del.body.data.current).toBeNull();
    const hist = del.body.data.history as { oldScore: string | null; newScore: string | null; reason: string }[];
    expect(hist[0]).toMatchObject({ oldScore: '9.00', newScore: null, reason: 'Nhập nhầm' });
    expect(hist.length).toBeGreaterThanOrEqual(3); // các lần chấm trước vẫn còn
    const sub = await prisma.submission.findFirstOrThrow({ where: { studentId: student.id, assignment: { courseId } } });
    expect(sub.status).toBe(SubmissionStatus.SUBMITTED);
    // Xóa lần nữa → 404 (không còn điểm)
    expect((await request(server).delete(cell(assignmentItemId, student.id)).set(auth(teacher))).status).toBe(404);
    // Học viên vẫn thấy lịch sử của đầu điểm đã bị xóa điểm
    const me = await request(server).get(`${base()}/me`).set(auth(student));
    const asg = me.body.data.items.find((i: { id: string }) => i.id === assignmentItemId.toString());
    expect(asg.grade).toBeNull();
    expect(asg.history[0]).toMatchObject({ newScore: null });

    // Đề kiểm tra: điểm ghi đè 3.50 → xóa → hệ thống tính lại theo lượt làm (HIGHEST = 4.00, AUTO)
    expect((await request(server).delete(cell(quizItemId, student.id)).set(auth(teacher))).status).toBe(200);
    const g = await prisma.grade.findUniqueOrThrow({ where: { uk_grades_grade_item_student: { gradeItemId: quizItemId, studentId: student.id } } });
    expect(g.gradingMethod).toBe(GradingMethod.AUTO);
    expect(g.score.toFixed(2)).toBe('4.00');

    // Phân quyền: học viên / giáo viên khác → 404
    expect((await request(server).delete(cell(quizItemId, student.id)).set(auth(student))).status).toBe(404);
    expect((await request(server).delete(cell(quizItemId, student.id)).set(auth(otherTeacher))).status).toBe(404);
  });

  it('7. Nhập điểm cho học viên chưa nộp bài: hiện ở trang bài tập của học viên + danh sách bài nộp; không hạ được thang điểm dưới điểm đã chấm', async () => {
    const server = app.getHttpServer();
    const item = await prisma.gradeItem.findUniqueOrThrow({ where: { id: assignmentItemId }, select: { assignmentId: true } });
    const asgId = item.assignmentId!.toString();

    // student2 chưa nộp bài → giáo viên nhập điểm 8 trong sổ điểm (nộp giấy)
    expect((await request(server).patch(cell(assignmentItemId, student2.id)).set(auth(teacher)).send({ score: 8, feedback: 'Nộp giấy' })).status).toBe(200);

    const mine = await request(server).get(`/courses/${courseId}/assignments/${asgId}/submission`).set(auth(student2));
    expect(mine.status).toBe(200);
    expect(mine.body.data.submission).toBeNull();
    expect(mine.body.data.grade).toMatchObject({ score: '8.00' });
    // Đã có điểm → không nộp bài online nữa (tránh điểm lệch bài làm)
    expect(mine.body.data.window).toMatchObject({ canSubmit: false, reason: 'GRADE_RECORDED' });
    const late = await request(server)
      .put(`/courses/${courseId}/assignments/${asgId}/submission`)
      .set(auth(student2))
      .field('content', '<p>Nộp sau khi đã có điểm</p>');
    expect(late.status).toBe(409);

    const list = await request(server).get(`/courses/${courseId}/assignments/${asgId}/submissions`).set(auth(teacher));
    const row = list.body.data.items.find((r: { student: { id: string } }) => r.student.id === student2.id.toString());
    expect(row).toMatchObject({ submission: null, grade: { score: '8.00' } });
    expect(list.body.data.summary.graded).toBeGreaterThanOrEqual(1);

    // Hạ thang điểm từ 10 xuống 5 khi đã có điểm 8 → 409, thang điểm giữ nguyên
    const lower = await request(server).patch(`/courses/${courseId}/assignments/${asgId}`).set(auth(teacher)).send({ maxScore: 5 });
    expect(lower.status).toBe(409);
    expect((await prisma.gradeItem.findUniqueOrThrow({ where: { id: assignmentItemId } })).maxScore.toFixed(2)).toBe('10.00');
  });

  it('8. CS-05 / CS-01 / CS-02: công bố điểm thủ công, cho 0 học viên chưa nộp, quy đổi thang điểm', async () => {
    const server = app.getHttpServer();
    const now = Date.now();
    const asg = await prisma.assignment.create({
      data: {
        courseId, moduleId, createdBy: teacher.id, title: 'Bài công bố sau', maxScore: new Prisma.Decimal(10),
        openAt: new Date(now - 2 * DAY), dueAt: new Date(now - DAY), status: ActivityStatus.PUBLISHED, publishedAt: new Date(),
        manualGradeRelease: true,
      },
    });
    const itemId = (await prisma.gradeItem.create({
      data: { courseId, category: GradeCategory.ASSIGNMENT, assignmentId: asg.id, maxScore: new Prisma.Decimal(10) },
    })).id;
    const asgUrl = `/courses/${courseId}/assignments/${asg.id}`;
    // Thông báo phát qua hàng đợi notify (BE-COMMS) → chạy việc đang chờ trước khi đếm
    const gradeNotifications = async () => {
      await (app.get(JobQueue) as unknown as { drain: (o: { types: string[] }) => Promise<number> }).drain({
        types: Object.values(NotifyJobType),
      });
      return prisma.notification.count({ where: { recipientId: student.id, type: 'GRADE_POSTED', targetId: asg.id } });
    };

    expect((await request(server).patch(cell(itemId, student.id)).set(auth(teacher)).send({ score: 7, feedback: 'Khá' })).status).toBe(200);
    expect((await request(server).patch(cell(itemId, student.id)).set(auth(teacher)).send({ score: 7.5 })).status).toBe(200);
    // Chưa công bố → học viên không thấy điểm ở sổ điểm lẫn trang bài tập, chưa có thông báo
    const me = await request(server).get(`${base()}/me`).set(auth(student));
    const hidden = me.body.data.items.find((i: { id: string }) => i.id === itemId.toString());
    expect(hidden).toMatchObject({ gradeHidden: true, grade: null, history: [] });
    const page = await request(server).get(`${asgUrl}/submission`).set(auth(student));
    expect(page.body.data).toMatchObject({ grade: null, gradeHidden: true });
    expect(await gradeNotifications()).toBe(0);

    // CS-01: cho 0 học viên chưa nộp (student2)
    const fill = await request(server).post(`${base()}/items/${itemId}/fill-missing-zero`).set(auth(teacher));
    expect(fill.status).toBe(200);
    expect(fill.body.data.created).toBe(1);
    const zero = await prisma.grade.findFirstOrThrow({ where: { gradeItemId: itemId, studentId: student2.id } });
    expect(zero.score.toFixed(2)).toBe('0.00');

    // Công bố → mỗi học viên một thông báo; công bố lần hai → 409
    const rel = await request(server).post(`${asgUrl}/release-grades`).set(auth(teacher));
    expect(rel.status).toBe(200);
    expect(rel.body.data.gradesReleasedAt).toBeTruthy();
    expect(await gradeNotifications()).toBe(1);
    expect((await request(server).post(`${asgUrl}/release-grades`).set(auth(teacher))).status).toBe(409);
    const after = await request(server).get(`${base()}/me`).set(auth(student));
    const shown = after.body.data.items.find((i: { id: string }) => i.id === itemId.toString());
    expect(shown.grade).toMatchObject({ score: '7.50' });
    // CS-06: lịch sử của học viên chỉ có điểm cũ → mới, không có nhận xét / lý do / người sửa
    expect(Object.keys(shown.history[0]).sort()).toEqual(['changedAt', 'id', 'newScore', 'oldScore']);

    // Sửa điểm sau khi công bố → thu hồi thông báo cũ, vẫn chỉ còn một thông báo
    expect((await request(server).patch(cell(itemId, student.id)).set(auth(teacher)).send({ score: 8 })).status).toBe(200);
    expect(await gradeNotifications()).toBe(1);

    // CS-02: đổi thang 10 → 20 khi đã có điểm: không chọn → 409; rescale → điểm nhân đôi
    expect((await request(server).patch(asgUrl).set(auth(teacher)).send({ maxScore: 20 })).status).toBe(409);
    const rescale = await request(server).patch(asgUrl).set(auth(teacher)).send({ maxScore: 20, rescale: true });
    expect(rescale.status).toBe(200);
    const scaled = await prisma.grade.findFirstOrThrow({ where: { gradeItemId: itemId, studentId: student.id } });
    expect(scaled.score.toFixed(2)).toBe('16.00');
    expect((await prisma.gradeItem.findUniqueOrThrow({ where: { id: itemId } })).maxScore.toFixed(2)).toBe('20.00');
  });
});
