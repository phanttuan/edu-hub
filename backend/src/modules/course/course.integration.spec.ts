import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import bcrypt from 'bcryptjs';
import { PrismaService } from '../../database/prisma.service.js';
import { CourseService } from './course.service.js';
import { UserRole, UserStatus, CourseStatus, EnrollmentStatus } from '../../generated/prisma/enums.js';
import { ConflictException, ForbiddenException } from '@nestjs/common';

describe('CourseService Real DB Integration Test', () => {
  let prisma: PrismaService;
  let service: CourseService;
  let testTeacherId: bigint;
  let testStudentId: bigint;
  let testCourseId: bigint;
  let testCourseCode: string;
  const testEmail = `teacher_test_${Date.now()}@eduhub.com`;
  const testStudentEmail = `student_test_${Date.now()}@eduhub.com`;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
    service = new CourseService(prisma);

    const passwordHash = await bcrypt.hash('teacherPass123', 10);
    const teacher = await prisma.user.create({
      data: {
        email: testEmail,
        fullName: 'Giáo Viên Test',
        passwordHash,
        role: UserRole.TEACHER,
        status: UserStatus.ACTIVE,
      },
    });
    testTeacherId = teacher.id;

    const student = await prisma.user.create({
      data: {
        email: testStudentEmail,
        fullName: 'Sinh Viên Test',
        passwordHash,
        role: UserRole.STUDENT,
        status: UserStatus.ACTIVE,
      },
    });
    testStudentId = student.id;
  });

  afterAll(async () => {
    if (testCourseId) {
      await prisma.enrollment.deleteMany({ where: { courseId: testCourseId } });
      await prisma.course.deleteMany({ where: { id: testCourseId } });
    }
    if (testTeacherId) {
      await prisma.user.deleteMany({ where: { id: testTeacherId } });
    }
    if (testStudentId) {
      await prisma.user.deleteMany({ where: { id: testStudentId } });
    }
    await prisma.$disconnect();
  });

  it('1. Giáo viên tạo khóa học mới (POST /courses)', async () => {
    const created = await service.create(testTeacherId, {
      name: 'Môn Lập Trình TypeScript',
      description: 'Khóa học TypeScript chuyên sâu',
    });

    expect(created.id).toBeDefined();
    expect(created.courseCode).toHaveLength(8);
    expect(created.status).toBe(CourseStatus.ACTIVE);
    expect(created.name).toBe('Môn Lập Trình TypeScript');
    testCourseId = created.id;
    testCourseCode = created.courseCode;
  });

  it('2. Giáo viên chỉnh sửa thông tin khóa học (PATCH /courses/:courseId)', async () => {
    const updated = await service.update(testCourseId, {
      name: 'Môn Lập Trình TypeScript Nâng Cao',
      description: 'Cập nhật mô tả mới',
    });

    expect(updated.name).toBe('Môn Lập Trình TypeScript Nâng Cao');
    expect(updated.description).toBe('Cập nhật mô tả mới');
  });

  it('3. Đóng khóa học (PATCH /courses/:courseId/status -> CLOSED)', async () => {
    const closed = await service.changeStatus(testCourseId, {
      status: CourseStatus.CLOSED,
    });
    expect(closed.status).toBe(CourseStatus.CLOSED);
  });

  it('4. Lưu trữ khóa học (PATCH /courses/:courseId/status -> ARCHIVED)', async () => {
    const archived = await service.changeStatus(testCourseId, {
      status: CourseStatus.ARCHIVED,
    });
    expect(archived.status).toBe(CourseStatus.ARCHIVED);
  });

  it('5. Chặn chỉnh sửa tên/mô tả khi khóa học ARCHIVED', async () => {
    await expect(
      service.update(testCourseId, { name: 'Thử đổi tên khi lưu trữ' }),
    ).rejects.toThrow(ConflictException);
  });

  it('6. Khôi phục khóa học về ACTIVE (Restore)', async () => {
    const restored = await service.changeStatus(testCourseId, {
      status: CourseStatus.ACTIVE,
    });
    expect(restored.status).toBe(CourseStatus.ACTIVE);

    // Sau khi khôi phục, có thể chỉnh sửa lại bình thường
    const editedAgain = await service.update(testCourseId, {
      name: 'Môn Lập Trình Đã Khôi Phục',
    });
    expect(editedAgain.name).toBe('Môn Lập Trình Đã Khôi Phục');
  });

  it('7. Xem danh sách khóa học của giáo viên', async () => {
    const result = await service.findTeacherCourses(testTeacherId, {
      status: 'ACTIVE',
    });
    expect(result.items.length).toBeGreaterThanOrEqual(1);
    expect(result.items.some((c) => c.id === testCourseId)).toBe(true);
  });

  it('8. Sinh viên tham gia khóa học bằng mã mời (POST /courses/join)', async () => {
    const joinResult = await service.joinCourse(testStudentId, testCourseCode);
    expect(joinResult.isReactivated).toBe(false);
    expect(joinResult.course.id).toBe(testCourseId);
    expect(joinResult.enrollment.status).toBe(EnrollmentStatus.ACTIVE);
  });

  it('9. Sinh viên xem danh sách khóa học đang tham gia (GET /courses)', async () => {
    const studentCourses = await service.findStudentCourses(testStudentId, {});
    expect(studentCourses.items.length).toBeGreaterThanOrEqual(1);
    expect(studentCourses.items.some((c) => c.id === testCourseId)).toBe(true);
    expect(studentCourses.items[0].owner.email).toBe(testEmail);
  });

  it('10. Sinh viên cố tham gia lại khóa học đã là thành viên -> 409 Conflict', async () => {
    await expect(
      service.joinCourse(testStudentId, testCourseCode),
    ).rejects.toThrow(ConflictException);
  });

  it('11. Sinh viên bị gỡ không tự vào lại bằng mã; giáo viên khôi phục thì giữ dữ liệu cũ (BR-EDU-021)', async () => {
    // Giả lập giáo viên xóa sinh viên khỏi môn học
    await prisma.enrollment.updateMany({
      where: { courseId: testCourseId, studentId: testStudentId },
      data: { status: EnrollmentStatus.REMOVED, removedAt: new Date() },
    });

    // Sinh viên nhập lại mã mời -> bị từ chối
    await expect(service.joinCourse(testStudentId, testCourseCode)).rejects.toThrow(ForbiddenException);

    // Chủ khóa học thấy sinh viên trong danh sách đã gỡ
    const members = await service.findMembers(testCourseId, { id: testTeacherId, role: UserRole.TEACHER });
    expect(members.removedStudents?.some((s) => s.id === testStudentId)).toBe(true);

    // Giáo viên khôi phục -> ACTIVE lại
    await service.restoreMember(testCourseId, testStudentId);
    const enrollment = await prisma.enrollment.findFirst({
      where: { courseId: testCourseId, studentId: testStudentId },
    });
    expect(enrollment?.status).toBe(EnrollmentStatus.ACTIVE);
    expect(enrollment?.removedAt).toBeNull();

    // Kiểm tra sinh viên lại xuất hiện trong danh sách môn của mình
    const studentCourses = await service.findStudentCourses(testStudentId, {});
    expect(studentCourses.items.some((c) => c.id === testCourseId)).toBe(true);
  });

  it('12. Giáo viên gỡ sinh viên khỏi khóa học qua service.removeMember (CH-91)', async () => {
    // 12a: Giáo viên gỡ sinh viên thành công
    const removeResult = await service.removeMember(testTeacherId, testCourseId, testStudentId);
    expect(removeResult.message).toBe('Đã gỡ sinh viên khỏi khóa học');
    expect(removeResult.data.status).toBe(EnrollmentStatus.REMOVED);
    expect(removeResult.data.removedAt).not.toBeNull();

    // 12b: Gỡ lại lần nữa -> 404 (đã bị REMOVED)
    await expect(
      service.removeMember(testTeacherId, testCourseId, testStudentId),
    ).rejects.toThrow();

    // 12c: Tự gỡ chính mình -> 409 Conflict
    await expect(
      service.removeMember(testTeacherId, testCourseId, testTeacherId),
    ).rejects.toThrow();

    // 12d: Sinh viên sau khi bị gỡ không còn trong danh sách thành viên active
    const members = await service.findMembers(testCourseId, { id: testTeacherId, role: UserRole.TEACHER });
    expect(members.students.some((s) => s.id === testStudentId)).toBe(false);
  });
});

