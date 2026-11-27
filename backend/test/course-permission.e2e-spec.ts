import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import { UserRole, UserStatus, CourseStatus } from '../src/generated/prisma/enums.js';
import bcrypt from 'bcryptjs';

describe('Course Management Permissions & Authorization (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  let teacherA: { id: bigint; token: string };
  let teacherB: { id: bigint; token: string };
  let student: { id: bigint; token: string };
  let courseOfTeacherAId: bigint;
  let courseOfTeacherACode: string;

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

    const passwordHash = await bcrypt.hash('secretPass123', 10);
    const now = Date.now();

    const jwtSecret =
      process.env.JWT_SECRET ||
      process.env.JWT_ACCESS_SECRET ||
      'eduhub_super_secret_jwt_access_key_2026_dev_hcmute';

    // 1. Tạo Giáo viên A
    const tA = await prisma.user.create({
      data: {
        email: `teacher_a_${now}@eduhub.com`,
        fullName: 'Giáo Viên A',
        passwordHash,
        role: UserRole.TEACHER,
        status: UserStatus.ACTIVE,
      },
    });
    const tokenA = jwtService.sign(
      { sub: tA.id.toString(), role: tA.role, email: tA.email },
      { secret: jwtSecret },
    );
    teacherA = { id: tA.id, token: tokenA };

    // 2. Tạo Giáo viên B
    const tB = await prisma.user.create({
      data: {
        email: `teacher_b_${now}@eduhub.com`,
        fullName: 'Giáo Viên B',
        passwordHash,
        role: UserRole.TEACHER,
        status: UserStatus.ACTIVE,
      },
    });
    const tokenB = jwtService.sign(
      { sub: tB.id.toString(), role: tB.role, email: tB.email },
      { secret: jwtSecret },
    );
    teacherB = { id: tB.id, token: tokenB };

    // 3. Tạo Học viên
    const stu = await prisma.user.create({
      data: {
        email: `student_${now}@eduhub.com`,
        fullName: 'Học Viên C',
        passwordHash,
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
      },
    });
    const tokenStu = jwtService.sign(
      { sub: stu.id.toString(), role: stu.role, email: stu.email },
      { secret: jwtSecret },
    );
    student = { id: stu.id, token: tokenStu };
  });

  afterAll(async () => {
    if (courseOfTeacherAId) {
      await prisma.enrollment.deleteMany({ where: { courseId: courseOfTeacherAId } });
      await prisma.course.deleteMany({ where: { id: courseOfTeacherAId } });
    }
    if (teacherA?.id) await prisma.user.deleteMany({ where: { id: teacherA.id } });
    if (teacherB?.id) await prisma.user.deleteMany({ where: { id: teacherB.id } });
    if (student?.id) await prisma.user.deleteMany({ where: { id: student.id } });
    await app.close();
  });

  describe('1. Quyền tạo khóa học (POST /courses)', () => {
    it('Chưa đăng nhập -> 401 Unauthorized', async () => {
      const res = await request(app.getHttpServer())
        .post('/courses')
        .send({ name: 'Môn Không Token' });

      expect(res.status).toBe(401);
    });

    it('Học viên cố tình tạo khóa học -> 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .post('/courses')
        .set('Authorization', `Bearer ${student.token}`)
        .send({ name: 'Môn Do Học Sinh Tạo' });

      expect(res.status).toBe(403);
    });

    it('Giáo viên A tạo khóa học hợp lệ -> 201 Created', async () => {
      const res = await request(app.getHttpServer())
        .post('/courses')
        .set('Authorization', `Bearer ${teacherA.token}`)
        .send({
          name: 'Môn Học Của Thầy A',
          description: 'Mô tả khóa học',
        });

      expect(res.status).toBe(201);
      expect(res.body.data.id).toBeDefined();
      expect(res.body.data.courseCode).toHaveLength(8);
      courseOfTeacherAId = BigInt(res.body.data.id);
      courseOfTeacherACode = res.body.data.courseCode;
    });
  });

  describe('2. Quyền chỉnh sửa thông tin khóa học (PATCH /courses/:courseId)', () => {
    it('Học viên cố tình sửa khóa học -> 403 Forbidden (CourseOwnerGuard)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/courses/${courseOfTeacherAId}`)
        .set('Authorization', `Bearer ${student.token}`)
        .send({ name: 'Học viên đổi tên' });

      expect(res.status).toBe(403);
    });

    it('Giáo viên B cố tình sửa khóa học của Giáo viên A -> 403 Forbidden (CourseOwnerGuard)', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/courses/${courseOfTeacherAId}`)
        .set('Authorization', `Bearer ${teacherB.token}`)
        .send({ name: 'Giáo viên B đổi tên trái phép' });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('không phải là giáo viên sở hữu');
    });

    it('Chính chủ Giáo viên A sửa khóa học của mình -> 200 OK', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/courses/${courseOfTeacherAId}`)
        .set('Authorization', `Bearer ${teacherA.token}`)
        .send({ name: 'Tên Môn Đã Được Thầy A Sửa' });

      expect(res.status).toBe(200);
      expect(res.body.data.name).toBe('Tên Môn Đã Được Thầy A Sửa');
    });
  });

  describe('3. Quyền chuyển trạng thái Đóng / Lưu trữ (PATCH /courses/:courseId/status)', () => {
    it('Giáo viên B cố tình đóng khóa học của Giáo viên A -> 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/courses/${courseOfTeacherAId}/status`)
        .set('Authorization', `Bearer ${teacherB.token}`)
        .send({ status: CourseStatus.CLOSED });

      expect(res.status).toBe(403);
    });

    it('Chính chủ Giáo viên A đóng khóa học của mình -> 200 OK', async () => {
      const res = await request(app.getHttpServer())
        .patch(`/courses/${courseOfTeacherAId}/status`)
        .set('Authorization', `Bearer ${teacherA.token}`)
        .send({ status: CourseStatus.CLOSED });

      expect(res.status).toBe(200);
      expect(res.body.data.status).toBe(CourseStatus.CLOSED);
    });
  });

  describe('4. Quyền và luồng tham gia khóa học (POST /courses/join) & Xem danh sách (GET /courses)', () => {
    it('Giáo viên cố tình gọi API join khóa học -> 403 Forbidden (RolesGuard)', async () => {
      const res = await request(app.getHttpServer())
        .post('/courses/join')
        .set('Authorization', `Bearer ${teacherB.token}`)
        .send({ courseCode: courseOfTeacherACode });

      expect(res.status).toBe(403);
    });

    it('Khóa học đang CLOSED -> Học viên tham gia bị chặn 403 Forbidden', async () => {
      const res = await request(app.getHttpServer())
        .post('/courses/join')
        .set('Authorization', `Bearer ${student.token}`)
        .send({ courseCode: courseOfTeacherACode });

      expect(res.status).toBe(403);
      expect(res.body.message).toContain('đã kết thúc');
    });

    it('Mã khóa học không tồn tại -> 404 Not Found', async () => {
      const res = await request(app.getHttpServer())
        .post('/courses/join')
        .set('Authorization', `Bearer ${student.token}`)
        .send({ courseCode: 'NOTFOUND' });

      expect(res.status).toBe(404);
    });

    it('Giáo viên A mở lại khóa học (ACTIVE) và Học viên tham gia thành công -> 200 OK', async () => {
      // 1. Thầy A mở lại môn
      await request(app.getHttpServer())
        .patch(`/courses/${courseOfTeacherAId}/status`)
        .set('Authorization', `Bearer ${teacherA.token}`)
        .send({ status: CourseStatus.ACTIVE });

      // 2. Học viên join
      const res = await request(app.getHttpServer())
        .post('/courses/join')
        .set('Authorization', `Bearer ${student.token}`)
        .send({ courseCode: courseOfTeacherACode });

      expect(res.status).toBe(200);
      expect(res.body.message).toContain('Tham gia khóa học thành công');
      expect(res.body.data.id).toBe(courseOfTeacherAId.toString());
    });

    it('Học viên tham gia lại khóa học đã có mặt -> 409 Conflict', async () => {
      const res = await request(app.getHttpServer())
        .post('/courses/join')
        .set('Authorization', `Bearer ${student.token}`)
        .send({ courseCode: courseOfTeacherACode });

      expect(res.status).toBe(409);
      expect(res.body.message).toContain('đã là thành viên');
    });

    it('Học viên gọi GET /courses -> 200 OK, thấy khóa học mình đang tham gia', async () => {
      const res = await request(app.getHttpServer())
        .get('/courses')
        .set('Authorization', `Bearer ${student.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toBeDefined();
      expect(res.body.data.items.some((c: any) => c.id === courseOfTeacherAId.toString())).toBe(true);
    });

    it('Giáo viên A gọi GET /courses -> 200 OK, thấy khóa học do mình làm chủ', async () => {
      const res = await request(app.getHttpServer())
        .get('/courses')
        .set('Authorization', `Bearer ${teacherA.token}`);

      expect(res.status).toBe(200);
      expect(res.body.data.items).toBeDefined();
      expect(res.body.data.items.some((c: any) => c.id === courseOfTeacherAId.toString())).toBe(true);
    });
  });

  describe('3. Ghi danh mở rộng (CS-21, CS-22)', () => {
    const server = () => app.getHttpServer();
    const auth = (token: string) => `Bearer ${token}`;

    it('Học viên không thấy mã khóa học (danh sách và chi tiết)', async () => {
      const list = await request(server()).get('/courses').set('Authorization', auth(student.token));
      const mine = list.body.data.items.find((c: any) => c.id === courseOfTeacherAId.toString());
      expect(mine).toBeDefined();
      expect(mine.courseCode).toBeUndefined();
      const detail = await request(server()).get(`/courses/${courseOfTeacherAId}`).set('Authorization', auth(student.token));
      expect(detail.status).toBe(200);
      expect((detail.body.data ?? detail.body).courseCode).toBeUndefined();
    });

    it('Học viên tự rời khóa rồi tham gia lại bằng mã -> 200', async () => {
      const leave = await request(server())
        .post(`/courses/${courseOfTeacherAId}/leave`)
        .set('Authorization', auth(student.token));
      expect(leave.status).toBe(200);
      const log = await prisma.auditLog.findFirst({ where: { action: 'ENROLLMENT_LEFT', actorId: student.id } });
      expect(log).not.toBeNull();

      const rejoin = await request(server())
        .post('/courses/join')
        .set('Authorization', auth(student.token))
        .send({ courseCode: courseOfTeacherACode });
      expect(rejoin.status).toBe(200);
    });

    it('Tắt nhận học viên (joinEnabled=false) -> học viên bị chặn 403 dù khóa vẫn ACTIVE', async () => {
      const off = await request(server())
        .patch(`/courses/${courseOfTeacherAId}`)
        .set('Authorization', auth(teacherA.token))
        .send({ joinEnabled: false });
      expect(off.status).toBe(200);
      expect(off.body.data.joinEnabled).toBe(false);
      expect(off.body.data.status).toBe(CourseStatus.ACTIVE);

      await request(server()).post(`/courses/${courseOfTeacherAId}/leave`).set('Authorization', auth(student.token));
      const join = await request(server())
        .post('/courses/join')
        .set('Authorization', auth(student.token))
        .send({ courseCode: courseOfTeacherACode });
      expect(join.status).toBe(403);
      expect(join.body.message).toContain('tạm ngừng nhận học viên');

      await request(server())
        .patch(`/courses/${courseOfTeacherAId}`)
        .set('Authorization', auth(teacherA.token))
        .send({ joinEnabled: true });
    });

    it('Đổi mã khóa học: mã cũ hết hiệu lực; giáo viên khác không đổi được', async () => {
      const denied = await request(server())
        .post(`/courses/${courseOfTeacherAId}/code/regenerate`)
        .set('Authorization', auth(teacherB.token));
      expect(denied.status).toBe(403);

      const res = await request(server())
        .post(`/courses/${courseOfTeacherAId}/code/regenerate`)
        .set('Authorization', auth(teacherA.token));
      expect(res.status).toBe(200);
      const newCode = res.body.data.courseCode;
      expect(newCode).not.toBe(courseOfTeacherACode);

      const oldJoin = await request(server())
        .post('/courses/join')
        .set('Authorization', auth(student.token))
        .send({ courseCode: courseOfTeacherACode });
      expect(oldJoin.status).toBe(404);
      courseOfTeacherACode = newCode;
    });

    it('Xóa khóa học chưa có dữ liệu học tập -> 200; học viên không xóa được', async () => {
      const created = await request(server())
        .post('/courses')
        .set('Authorization', auth(teacherA.token))
        .send({ name: 'Khóa tạo nhầm' });
      const id = created.body.data.id;

      const byStudent = await request(server()).delete(`/courses/${id}`).set('Authorization', auth(student.token));
      expect(byStudent.status).toBe(403);

      const res = await request(server()).delete(`/courses/${id}`).set('Authorization', auth(teacherA.token));
      expect(res.status).toBe(200);
      expect(await prisma.course.findUnique({ where: { id: BigInt(id) } })).toBeNull();
    });
  });
});
