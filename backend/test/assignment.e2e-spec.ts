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
  CourseStatus,
  EnrollmentStatus,
  GradeCategory,
  UserRole,
  UserStatus,
} from '../src/generated/prisma/enums.js';

describe('Assignment Full Lifecycle (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  let teacher: { id: bigint; token: string };
  let student: { id: bigint; token: string };
  let courseId: bigint;
  let moduleId: bigint;
  let assignmentId: string;
  let gradeItemId: string;

  const DAY = 24 * 60 * 60 * 1000;
  const iso = (offsetDays: number) => new Date(Math.floor((Date.now() + offsetDays * DAY) / 1000) * 1000).toISOString();
  const OPEN_AT = iso(-1);
  const DUE_AT = iso(7);
  const NEW_DUE_AT = iso(10);
  const CUTOFF_AT = iso(12);
  const PERSONAL_DUE_AT = iso(14);

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        transform: true,
      }),
    );
    await app.init();

    prisma = app.get(PrismaService);
    jwtService = app.get(JwtService);

    const passwordHash = await bcrypt.hash('Password123@', 10);
    const now = Date.now();
    const jwtSecret =
      process.env.JWT_SECRET ||
      process.env.JWT_ACCESS_SECRET ||
      'eduhub_super_secret_jwt_access_key_2026_dev_hcmute';

    const tUser = await prisma.user.create({
      data: {
        email: `e2e_asgn_teacher_${now}@eduhub.com`,
        fullName: 'Giáo Viên E2E Bài Tập',
        passwordHash,
        role: UserRole.TEACHER,
        status: UserStatus.ACTIVE,
      },
    });
    teacher = {
      id: tUser.id,
      token: jwtService.sign(
        { sub: tUser.id.toString(), role: tUser.role, email: tUser.email },
        { secret: jwtSecret },
      ),
    };

    const sUser = await prisma.user.create({
      data: {
        email: `e2e_asgn_student_${now}@eduhub.com`,
        fullName: 'Học Viên E2E Bài Tập',
        passwordHash,
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
      },
    });
    student = {
      id: sUser.id,
      token: jwtService.sign(
        { sub: sUser.id.toString(), role: sUser.role, email: sUser.email },
        { secret: jwtSecret },
      ),
    };

    const course = await prisma.course.create({
      data: {
        name: 'Khóa học E2E Assignment',
        courseCode: `E2E${now.toString().slice(-5)}`,
        ownerId: teacher.id,
        status: CourseStatus.ACTIVE,
      },
    });
    courseId = course.id;

    const testModule = await prisma.module.create({
      data: {
        courseId,
        title: 'Chủ đề E2E',
        orderIndex: 1,
      },
    });
    moduleId = testModule.id;

    await prisma.enrollment.create({
      data: {
        courseId,
        studentId: student.id,
        status: EnrollmentStatus.ACTIVE,
      },
    });
  });

  afterAll(async () => {
    if (courseId) {
      // CS-63: bài nộp / điểm / lịch sử điểm là Restrict → xóa con trước cha
      await prisma.gradeHistory.deleteMany({ where: { gradeItem: { courseId } } });
      await prisma.grade.deleteMany({ where: { gradeItem: { courseId } } });
      await prisma.submission.deleteMany({ where: { assignment: { courseId } } });
      await prisma.gradeItem.deleteMany({ where: { courseId } });
      await prisma.assignment.deleteMany({ where: { courseId } });
      await prisma.module.deleteMany({ where: { courseId } });
      await prisma.enrollment.deleteMany({ where: { courseId } });
      await prisma.course.deleteMany({ where: { id: courseId } });
    }
    if (teacher?.id) await prisma.user.deleteMany({ where: { id: teacher.id } });
    if (student?.id) await prisma.user.deleteMany({ where: { id: student.id } });
    await app.close();
  });

  it('1. Giáo viên tạo bài tập mới (DRAFT) kèm GradeItem cùng transaction', async () => {
    const res = await request(app.getHttpServer())
      .post(`/courses/${courseId.toString()}/assignments`)
      .set('Authorization', `Bearer ${teacher.token}`)
      .send({
        moduleId: moduleId.toString(),
        title: 'Bài tập E2E Số 1',
        description: 'Xây dựng module Assignment',
        maxScore: 10,
        openAt: OPEN_AT,
        dueAt: DUE_AT,
      });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      title: 'Bài tập E2E Số 1',
      description: 'Xây dựng module Assignment',
      maxScore: '10.00',
      status: ActivityStatus.DRAFT,
      courseId: courseId.toString(),
      moduleId: moduleId.toString(),
      createdBy: teacher.id.toString(),
    });
    expect(typeof res.body.data.id).toBe('string');
    expect(typeof res.body.data.gradeItemId).toBe('string');

    assignmentId = res.body.data.id;
    gradeItemId = res.body.data.gradeItemId;

    const dbGradeItem = await prisma.gradeItem.findUnique({
      where: { id: BigInt(gradeItemId) },
    });
    expect(dbGradeItem).not.toBeNull();
    expect(dbGradeItem?.category).toBe(GradeCategory.ASSIGNMENT);
    expect(dbGradeItem?.maxScore.toFixed(2)).toBe('10.00');
  });

  it('2. Khi bài tập đang DRAFT, sinh viên gọi danh sách sẽ không thấy bài tập này', async () => {
    const res = await request(app.getHttpServer())
      .get(`/courses/${courseId.toString()}/assignments`)
      .set('Authorization', `Bearer ${student.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });

  it('3. Giáo viên cập nhật maxScore khi DRAFT -> GradeItem.maxScore được đồng bộ', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/courses/${courseId.toString()}/assignments/${assignmentId}`)
      .set('Authorization', `Bearer ${teacher.token}`)
      .send({
        maxScore: 15.5,
      });

    expect(res.status).toBe(200);
    expect(res.body.data.maxScore).toBe('15.50');

    const dbGradeItem = await prisma.gradeItem.findUnique({
      where: { id: BigInt(gradeItemId) },
    });
    expect(dbGradeItem?.maxScore.toFixed(2)).toBe('15.50');
  });

  it('4. Giáo viên xuất bản bài tập (publish) -> chuyển sang PUBLISHED', async () => {
    const res = await request(app.getHttpServer())
      .post(`/courses/${courseId.toString()}/assignments/${assignmentId}/publish`)
      .set('Authorization', `Bearer ${teacher.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe(ActivityStatus.PUBLISHED);
    expect(res.body.data.publishedAt).toBeTruthy();
  });

  it('4b. Bài tập PUBLISHED vẫn chỉnh sửa được: gia hạn + bật nộp trễ', async () => {
    const res = await request(app.getHttpServer())
      .patch(`/courses/${courseId.toString()}/assignments/${assignmentId}`)
      .set('Authorization', `Bearer ${teacher.token}`)
      .send({ dueAt: NEW_DUE_AT, allowLateSubmission: true, cutoffAt: CUTOFF_AT });

    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe(ActivityStatus.PUBLISHED);
    expect(res.body.data.allowLateSubmission).toBe(true);
    expect(res.body.data.dueAt).toBe(NEW_DUE_AT);
    // CS-04: hạn chót nhận bài trễ trả về cùng bài tập
    expect(res.body.data.cutoffAt).toBe(CUTOFF_AT);
    expect(res.body.data.manualGradeRelease).toBe(false);
    expect(res.body.data.gradesReleasedAt).toBeNull();

    // Hạn chót sớm hơn hạn nộp → 400
    const bad = await request(app.getHttpServer())
      .patch(`/courses/${courseId.toString()}/assignments/${assignmentId}`)
      .set('Authorization', `Bearer ${teacher.token}`)
      .send({ cutoffAt: OPEN_AT });
    expect(bad.status).toBe(400);
  });

  it('5. Sinh viên lấy danh sách bài tập thấy bài PUBLISHED kèm mySubmission: null', async () => {
    const res = await request(app.getHttpServer())
      .get(`/courses/${courseId.toString()}/assignments`)
      .set('Authorization', `Bearer ${student.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      id: assignmentId,
      title: 'Bài tập E2E Số 1',
      maxScore: '15.50',
      status: ActivityStatus.PUBLISHED,
      mySubmission: null,
    });
  });

  it('6. Giáo viên đóng bài tập (close) -> chuyển sang CLOSED, sửa lại bị chặn 409', async () => {
    const closeRes = await request(app.getHttpServer())
      .post(`/courses/${courseId.toString()}/assignments/${assignmentId}/close`)
      .set('Authorization', `Bearer ${teacher.token}`);

    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.status).toBe(ActivityStatus.CLOSED);

    const patchAfterClose = await request(app.getHttpServer())
      .patch(`/courses/${courseId.toString()}/assignments/${assignmentId}`)
      .set('Authorization', `Bearer ${teacher.token}`)
      .send({ title: 'Sửa sau khi đóng' });

    expect(patchAfterClose.status).toBe(409);
  });

  it('7. CS-03: mở lại bài tập đã đóng → PUBLISHED, sửa lại được', async () => {
    const res = await request(app.getHttpServer())
      .post(`/courses/${courseId.toString()}/assignments/${assignmentId}/reopen`)
      .set('Authorization', `Bearer ${teacher.token}`);
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe(ActivityStatus.PUBLISHED);
    const again = await request(app.getHttpServer())
      .post(`/courses/${courseId.toString()}/assignments/${assignmentId}/reopen`)
      .set('Authorization', `Bearer ${teacher.token}`);
    expect(again.status).toBe(409);
  });

  it('8. CS-15: hạn riêng cho một học viên — học viên thấy hạn của mình; bỏ hạn riêng thì về hạn chung', async () => {
    const base = `/courses/${courseId.toString()}/assignments/${assignmentId}/overrides/${student.id.toString()}`;
    const put = await request(app.getHttpServer())
      .put(base)
      .set('Authorization', `Bearer ${teacher.token}`)
      .send({ dueAt: PERSONAL_DUE_AT });
    expect(put.status).toBe(200);
    expect(put.body.data.dueAt).toBe(PERSONAL_DUE_AT);

    const list = await request(app.getHttpServer())
      .get(`/courses/${courseId.toString()}/assignments/${assignmentId}/overrides`)
      .set('Authorization', `Bearer ${teacher.token}`);
    expect(list.body.data).toHaveLength(1);

    const mine = await request(app.getHttpServer())
      .get(`/courses/${courseId.toString()}/assignments/${assignmentId}`)
      .set('Authorization', `Bearer ${student.token}`);
    expect(mine.body.data.dueAt).toBe(PERSONAL_DUE_AT);
    expect(mine.body.data.hasPersonalDeadline).toBe(true);

    // Học viên không được tự gia hạn
    const forbidden = await request(app.getHttpServer())
      .put(base)
      .set('Authorization', `Bearer ${student.token}`)
      .send({ dueAt: PERSONAL_DUE_AT });
    expect(forbidden.status).toBe(403);

    const del = await request(app.getHttpServer()).delete(base).set('Authorization', `Bearer ${teacher.token}`);
    expect(del.status).toBe(200);
    expect(await prisma.assignmentOverride.count({ where: { assignmentId: BigInt(assignmentId) } })).toBe(0);
  });

  it('9. NC-A5: xóa bài đã có bài nộp → vào thùng rác (giữ bài nộp, cột điểm); biến mất khỏi danh sách và chi tiết', async () => {
    const server = app.getHttpServer();
    const auth = (u: { token: string }) => ({ Authorization: `Bearer ${u.token}` });
    await prisma.submission.create({
      data: { assignmentId: BigInt(assignmentId), studentId: student.id, content: '<p>x</p>', firstSubmittedAt: new Date() },
    });
    const removed = await request(server).delete(`/courses/${courseId}/assignments/${assignmentId}`).set(auth(teacher));
    expect(removed.status).toBe(200);
    // Dữ liệu học tập vẫn còn nguyên
    expect(await prisma.submission.count({ where: { assignmentId: BigInt(assignmentId) } })).toBe(1);
    expect(await prisma.gradeItem.count({ where: { id: BigInt(gradeItemId) } })).toBe(1);

    const teacherList = await request(server).get(`/courses/${courseId}/assignments`).set(auth(teacher));
    expect(teacherList.body.data.some((a: { id: string }) => a.id === assignmentId)).toBe(false);
    const studentList = await request(server).get(`/courses/${courseId}/assignments`).set(auth(student));
    expect(studentList.body.data.some((a: { id: string }) => a.id === assignmentId)).toBe(false);
    const detail = await request(server).get(`/courses/${courseId}/assignments/${assignmentId}`).set(auth(teacher));
    expect(detail.status).toBe(404);
    // Xóa lần nữa → 404 (đã ở thùng rác)
    expect((await request(server).delete(`/courses/${courseId}/assignments/${assignmentId}`).set(auth(teacher))).status).toBe(404);
  });

  it('10. NC-A5: thùng rác — liệt kê, xóa vĩnh viễn bị chặn khi còn bài nộp, khôi phục; học viên không vào được', async () => {
    const server = app.getHttpServer();
    const auth = (u: { token: string }) => ({ Authorization: `Bearer ${u.token}` });
    const trash = await request(server).get(`/courses/${courseId}/trash`).set(auth(teacher));
    expect(trash.status).toBe(200);
    expect(trash.body.data.retentionDays).toBe(30);
    const item = trash.body.data.items.find((i: { type: string; id: string }) => i.type === 'assignment' && i.id === assignmentId);
    expect(item).toMatchObject({ title: expect.any(String), moduleTrashed: false, deletedBy: { id: teacher.id.toString() } });
    expect(new Date(item.purgeAt).getTime()).toBeGreaterThan(Date.now());

    expect((await request(server).get(`/courses/${courseId}/trash`).set(auth(student))).status).toBe(403);

    const purge = await request(server).delete(`/courses/${courseId}/trash/assignment/${assignmentId}`).set(auth(teacher));
    expect(purge.status).toBe(409);
    expect(purge.body.message).toMatch(/1 bài nộp.*không thể xóa vĩnh viễn/);
    expect(await prisma.assignment.count({ where: { id: BigInt(assignmentId) } })).toBe(1);

    expect((await request(server).post(`/courses/${courseId}/trash/module/${assignmentId}/restore`).set(auth(teacher))).status).toBe(404);
    expect((await request(server).post(`/courses/${courseId}/trash/khac/1/restore`).set(auth(teacher))).status).toBe(400);

    const restored = await request(server).post(`/courses/${courseId}/trash/assignment/${assignmentId}/restore`).set(auth(teacher));
    expect(restored.status).toBe(200);
    const detail = await request(server).get(`/courses/${courseId}/assignments/${assignmentId}`).set(auth(teacher));
    expect(detail.status).toBe(200);
    expect(detail.body.data.gradeItemId).toBe(gradeItemId);
  });

  it('11. NC-A5: bài nháp trống trong thùng rác xóa vĩnh viễn được (kèm cột điểm)', async () => {
    const server = app.getHttpServer();
    const auth = (u: { token: string }) => ({ Authorization: `Bearer ${u.token}` });
    const draft = await request(server)
      .post(`/courses/${courseId}/assignments`)
      .set(auth(teacher))
      .send({ moduleId: moduleId.toString(), title: 'Tạo nhầm', maxScore: 10, openAt: OPEN_AT, dueAt: DUE_AT });
    expect(draft.status).toBe(201);
    expect((await request(server).delete(`/courses/${courseId}/assignments/${draft.body.data.id}`).set(auth(teacher))).status).toBe(200);
    expect(await prisma.assignment.count({ where: { id: BigInt(draft.body.data.id) } })).toBe(1);

    const purge = await request(server).delete(`/courses/${courseId}/trash/assignment/${draft.body.data.id}`).set(auth(teacher));
    expect(purge.status).toBe(200);
    expect(await prisma.assignment.count({ where: { id: BigInt(draft.body.data.id) } })).toBe(0);
    expect(await prisma.gradeItem.count({ where: { id: BigInt(draft.body.data.gradeItemId) } })).toBe(0);
  });
});

