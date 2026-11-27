import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CourseStatus } from '../../generated/prisma/enums.js';
import { assertCourseWritable } from './course-writable.js';

const prismaWith = (course: unknown) => ({
  course: { findUnique: vi.fn().mockResolvedValue(course) },
});

describe('assertCourseWritable', () => {
  it('cho phép ghi khi khóa học ACTIVE', async () => {
    await expect(assertCourseWritable(prismaWith({ status: CourseStatus.ACTIVE }), 1n, { creating: true }))
      .resolves.toBeUndefined();
  });

  it('ARCHIVED: chặn mọi thao tác ghi (BR-EDU-024)', async () => {
    const prisma = prismaWith({ status: CourseStatus.ARCHIVED });
    await expect(assertCourseWritable(prisma, 1n)).rejects.toThrow(BadRequestException);
    await expect(assertCourseWritable(prisma, 1n, { creating: true })).rejects.toThrow(/lưu trữ/);
  });

  it('CLOSED (đã kết thúc): chặn tạo mới nhưng vẫn cho sửa / chấm hoạt động sẵn có (CS-21)', async () => {
    const prisma = prismaWith({ status: CourseStatus.CLOSED });
    await expect(assertCourseWritable(prisma, 1n, { creating: true })).rejects.toThrow(/đã kết thúc/);
    await expect(assertCourseWritable(prisma, 1n)).resolves.toBeUndefined();
  });

  it('404 khi khóa học không tồn tại', async () => {
    await expect(assertCourseWritable(prismaWith(null), 1n)).rejects.toThrow(NotFoundException);
  });
});
