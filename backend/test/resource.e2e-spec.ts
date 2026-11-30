import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { PrismaService } from '../src/database/prisma.service.js';
import {
  UserRole,
  UserStatus,
  LessonStatus,
  LessonType,
  EnrollmentStatus,
  ResourceParent,
} from '../src/generated/prisma/enums.js';
import bcrypt from 'bcryptjs';
import { ResourceUploadService } from '../src/modules/resource/resource-upload.service.js';
import { CloudinaryService } from '../src/modules/resource/cloudinary.service.js';
import { FileUploads } from '../src/common/files/file-uploads.js';

describe('Resource Preview & Download Endpoints (E2E)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let jwtService: JwtService;

  let teacherUser: { id: bigint; token: string };
  let studentUser: { id: bigint; token: string };
  let unenrolledUser: { id: bigint; token: string };

  let courseId: bigint;
  let moduleId: bigint;
  let publishedLessonId: bigint;
  let draftLessonId: bigint;
  let publishedResourceId: bigint;
  let draftResourceId: bigint;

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

    // Giáo viên
    const teacher = await prisma.user.create({
      data: {
        email: `teacher_res_${now}@eduhub.com`,
        fullName: 'GV E2E Resource',
        passwordHash,
        role: UserRole.TEACHER,
        status: UserStatus.ACTIVE,
      },
    });
    teacherUser = {
      id: teacher.id,
      token: jwtService.sign(
        { sub: teacher.id.toString(), role: teacher.role, email: teacher.email },
        { secret: jwtSecret },
      ),
    };

    // Học viên 1 (tham gia môn)
    const student = await prisma.user.create({
      data: {
        email: `student_res_${now}@eduhub.com`,
        fullName: 'SV E2E Resource Enrolled',
        passwordHash,
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
      },
    });
    studentUser = {
      id: student.id,
      token: jwtService.sign(
        { sub: student.id.toString(), role: student.role, email: student.email },
        { secret: jwtSecret },
      ),
    };

    // Học viên 2 (không tham gia môn)
    const unenrolled = await prisma.user.create({
      data: {
        email: `unenrolled_res_${now}@eduhub.com`,
        fullName: 'SV E2E Unenrolled',
        passwordHash,
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
      },
    });
    unenrolledUser = {
      id: unenrolled.id,
      token: jwtService.sign(
        {
          sub: unenrolled.id.toString(),
          role: unenrolled.role,
          email: unenrolled.email,
        },
        { secret: jwtSecret },
      ),
    };

    // Tạo môn học
    const course = await prisma.course.create({
      data: {
        name: 'Môn E2E Tài liệu',
        courseCode: `E2E${now.toString().slice(-5)}`,
        ownerId: teacherUser.id,
      },
    });
    courseId = course.id;

    // Học viên 1 tham gia môn học
    await prisma.enrollment.create({
      data: {
        courseId,
        studentId: studentUser.id,
        status: EnrollmentStatus.ACTIVE,
      },
    });

    // Tạo module & lessons
    const module = await prisma.module.create({
      data: {
        courseId,
        title: 'Chương E2E',
        orderIndex: 1,
      },
    });
    moduleId = module.id;

    const pubLesson = await prisma.lesson.create({
      data: {
        moduleId,
        type: LessonType.FILE,
        title: 'Bài học đã công bố',
        content: 'Nội dung',
        orderIndex: 1,
        status: LessonStatus.PUBLISHED,
      },
    });
    publishedLessonId = pubLesson.id;

    const drfLesson = await prisma.lesson.create({
      data: {
        moduleId,
        title: 'Bài học bản nháp',
        content: 'Nội dung nháp',
        orderIndex: 2,
        status: LessonStatus.DRAFT,
      },
    });
    draftLessonId = drfLesson.id;

    // Tạo resources
    const pubRes = await prisma.resource.create({
      data: {
        parentType: ResourceParent.LESSON,
        lessonId: publishedLessonId,
        uploadedBy: teacherUser.id,
        fileName: 'tailieu-chinhthuc.pdf',
        storageKey: 'raw:classroom-hub/lessons/e2e/tailieu-chinhthuc.pdf',
        fileSizeBytes: 2048n,
        mimeType: 'application/pdf',
      },
    });
    publishedResourceId = pubRes.id;

    const drfRes = await prisma.resource.create({
      data: {
        parentType: ResourceParent.LESSON,
        lessonId: draftLessonId,
        uploadedBy: teacherUser.id,
        fileName: 'tailieu-nhap.pdf',
        storageKey: 'raw:classroom-hub/lessons/e2e/tailieu-nhap.pdf',
        fileSizeBytes: 1024n,
        mimeType: 'application/pdf',
      },
    });
    draftResourceId = drfRes.id;
  });

  afterAll(async () => {
    if (courseId) {
      await prisma.resource.deleteMany({
        where: { id: { in: [publishedResourceId, draftResourceId] } },
      });
      await prisma.lesson.deleteMany({
        where: { id: { in: [publishedLessonId, draftLessonId] } },
      });
      await prisma.module.deleteMany({ where: { id: moduleId } });
      await prisma.enrollment.deleteMany({ where: { courseId } });
      await prisma.course.deleteMany({ where: { id: courseId } });
    }
    await prisma.user.deleteMany({
      where: {
        id: { in: [teacherUser?.id, studentUser?.id, unenrolledUser?.id] },
      },
    });
    await app.close();
  });

  it('1. Chưa đăng nhập -> 401 Unauthorized', async () => {
    const res = await request(app.getHttpServer()).get(
      `/resources/${publishedResourceId}/preview`,
    );
    expect(res.status).toBe(401);
  });

  it('2. Học viên chưa tham gia khóa học -> 403 Forbidden', async () => {
    const res = await request(app.getHttpServer())
      .get(`/resources/${publishedResourceId}/preview`)
      .set('Authorization', `Bearer ${unenrolledUser.token}`);

    expect(res.status).toBe(403);
  });

  it('3. Học viên xem tài liệu của bài học PUBLISHED -> 200 OK với signed preview URL', async () => {
    const res = await request(app.getHttpServer())
      .get(`/resources/${publishedResourceId}/preview`)
      .set('Authorization', `Bearer ${studentUser.token}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.fileName).toBe('tailieu-chinhthuc.pdf');
    expect(res.body.data.expiresIn).toBe(600);
    expect(res.body.data.url).toContain('authenticated');
    expect(res.body.data.url).not.toContain('attachment=true');
  });

  it('4. Học viên xem tài liệu của bài học DRAFT -> 403 Forbidden', async () => {
    const res = await request(app.getHttpServer())
      .get(`/resources/${draftResourceId}/preview`)
      .set('Authorization', `Bearer ${studentUser.token}`);

    expect(res.status).toBe(403);
  });

  it('5. Giáo viên xem tài liệu của bài học DRAFT -> 200 OK', async () => {
    const res = await request(app.getHttpServer())
      .get(`/resources/${draftResourceId}/preview`)
      .set('Authorization', `Bearer ${teacherUser.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.fileName).toBe('tailieu-nhap.pdf');
  });

  it('6. Lấy link tải xuống (download) -> có cờ attachment', async () => {
    const res = await request(app.getHttpServer())
      .get(`/resources/${publishedResourceId}/download`)
      .set('Authorization', `Bearer ${studentUser.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data.url).toContain('attachment=true');
    expect(res.body.data.expiresIn).toBe(600);
  });

  it('7. Lấy danh sách tài liệu bài học (GET /lessons/:lessonId/resources) -> 200 OK', async () => {
    const res = await request(app.getHttpServer())
      .get(`/lessons/${publishedLessonId}/resources`)
      .set('Authorization', `Bearer ${studentUser.token}`);

    expect(res.status).toBe(200);
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0].fileName).toBe('tailieu-chinhthuc.pdf');
  });

  it('8. Mã tài liệu không hợp lệ -> 400 Bad Request', async () => {
    const res = await request(app.getHttpServer())
      .get('/resources/invalid-abc/preview')
      .set('Authorization', `Bearer ${studentUser.token}`);

    expect(res.status).toBe(400);
  });

  it('9. Mã tài liệu không tồn tại -> 404 Not Found', async () => {
    const res = await request(app.getHttpServer())
      .get('/resources/99999999/preview')
      .set('Authorization', `Bearer ${teacherUser.token}`);

    expect(res.status).toBe(404);
  });

  it('lưu tiêu đề và thay tệp cùng giao dịch, giữ nguyên khi công bố không còn tệp', async () => {
    const url = `/lessons/${publishedLessonId}/file-content`;
    const server = app.getHttpServer();
    const teacher = `Bearer ${teacherUser.token}`;
    const savedBefore = await prisma.lesson.findUniqueOrThrow({ where: { id: publishedLessonId } });
    const removeLast = JSON.stringify({ lesson: { title: 'Không được lưu' }, remove: [publishedResourceId.toString()] });
    await request(server).patch(url).set('Authorization', teacher).field('payload', removeLast).expect(400);
    expect(await prisma.lesson.findUnique({ where: { id: publishedLessonId } })).toMatchObject({ title: savedBefore.title });
    expect(await prisma.resource.findUnique({ where: { id: publishedResourceId } })).not.toBeNull();

    const prepared = vi.spyOn(app.get(ResourceUploadService), 'prepareLessonFiles').mockResolvedValue([
      { storageKey: 'raw:classroom-hub/tests/replacement.txt', fileName: 'replacement.txt', size: 10, mimeType: 'text/plain' },
    ]);
    const destroy = vi.spyOn(app.get(CloudinaryService), 'destroyMany').mockResolvedValue(undefined);
    try {
      const payload = JSON.stringify({ lesson: { title: 'Tệp mới' }, remove: [publishedResourceId.toString()] });
      const saved = await request(server).patch(url).set('Authorization', teacher).field('payload', payload)
        .attach('files', Buffer.from('hello test'), 'replacement.txt').expect(200);
      expect(saved.body.data).toMatchObject({ title: 'Tệp mới', resources: [{ fileName: 'replacement.txt' }] });
      expect(await prisma.resource.findUnique({ where: { id: publishedResourceId } })).toBeNull();
    } finally {
      prepared.mockRestore();
      destroy.mockRestore();
    }
  });

  it('NC-A8: thêm tệp bằng uploadId (tải thẳng) — kiểm tra quyền rồi consume, tạo Resource từ thông tin trả về', async () => {
    const server = app.getHttpServer();
    const uploads = app.get(FileUploads, { strict: false });
    const consume = vi.spyOn(uploads, 'consume').mockResolvedValue({
      storageKey: 'raw:classroom-hub/tests/direct.pdf',
      fileName: 'truc-tiep.pdf',
      mimeType: 'application/pdf',
      fileSizeBytes: 4321n,
      url: 'https://example.invalid/direct.pdf',
    });
    const destroy = vi.spyOn(app.get(CloudinaryService), 'destroyMany').mockResolvedValue(undefined);
    try {
      // Học viên / người ngoài bị chặn trước khi đụng tới tệp
      await request(server)
        .post(`/lessons/${publishedLessonId}/resources`)
        .set('Authorization', `Bearer ${studentUser.token}`)
        .send({ uploadIds: ['up-1'] })
        .expect(403);
      expect(consume).not.toHaveBeenCalled();

      await request(server)
        .post(`/lessons/${publishedLessonId}/resources`)
        .set('Authorization', `Bearer ${teacherUser.token}`)
        .send({ uploadIds: 'khong-phai-mang' })
        .expect(400);

      const res = await request(server)
        .post(`/lessons/${publishedLessonId}/resources`)
        .set('Authorization', `Bearer ${teacherUser.token}`)
        .send({ uploadIds: ['up-1'] })
        .expect(201);
      expect(consume).toHaveBeenCalledWith('up-1', teacherUser.id, 'lesson-file', expect.anything());
      expect(res.body.data).toEqual([expect.objectContaining({ fileName: 'truc-tiep.pdf', mimeType: 'application/pdf' })]);
      const row = await prisma.resource.findFirstOrThrow({ where: { lessonId: publishedLessonId, fileName: 'truc-tiep.pdf' } });
      expect(row).toMatchObject({ storageKey: 'raw:classroom-hub/tests/direct.pdf', fileSizeBytes: 4321n });
    } finally {
      consume.mockRestore();
      destroy.mockRestore();
    }
  });

  it('NC-A5: học liệu trong thùng rác → tệp không xem / tải / liệt kê được (404); khôi phục thì xem lại được', async () => {
    const server = app.getHttpServer();
    const teacher = `Bearer ${teacherUser.token}`;
    await request(server).delete(`/lessons/${draftLessonId}`).set('Authorization', teacher).expect(200);
    // Tệp vẫn còn trong cơ sở dữ liệu (khôi phục được)
    expect(await prisma.resource.findUnique({ where: { id: draftResourceId } })).not.toBeNull();

    await request(server).get(`/resources/${draftResourceId}/preview`).set('Authorization', teacher).expect(404);
    await request(server).get(`/resources/${draftResourceId}/download`).set('Authorization', teacher).expect(404);
    await request(server).get(`/lessons/${draftLessonId}/resources`).set('Authorization', teacher).expect(404);
    await request(server).delete(`/resources/${draftResourceId}`).set('Authorization', teacher).expect(404);

    await request(server).post(`/courses/${courseId}/trash/lesson/${draftLessonId}/restore`).set('Authorization', teacher).expect(200);
    await request(server).get(`/resources/${draftResourceId}/preview`).set('Authorization', teacher).expect(200);
  });
});

