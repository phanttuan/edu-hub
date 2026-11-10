import { describe, expect, it, vi } from 'vitest';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { UserRole } from '../../generated/prisma/enums.js';
import { LessonOwnerGuard } from './lesson-owner.guard.js';
import { ResourceUploadController } from './resource-upload.controller.js';
import { CourseOwnerGuard } from '../../common/guards/course-owner.guard.js';

const ctx = (user: any, lessonId: string) =>
  ({
    switchToHttp: () => ({ getRequest: () => ({ user, params: { lessonId } }) }),
  }) as any;

const lessonOwnedBy = (ownerId: bigint) => ({
  module: { course: { ownerId } },
});

describe('LessonOwnerGuard', () => {
  const makeGuard = (lesson: unknown) =>
    new LessonOwnerGuard({ lesson: { findUnique: vi.fn().mockResolvedValue(lesson) } } as any);

  it('cho giáo viên sở hữu khóa học đi tiếp', async () => {
    const guard = makeGuard(lessonOwnedBy(5n));
    await expect(guard.canActivate(ctx({ id: '5', role: UserRole.TEACHER }, '9'))).resolves.toBe(true);
  });

  it('cho admin đi tiếp', async () => {
    const guard = makeGuard(lessonOwnedBy(5n));
    await expect(guard.canActivate(ctx({ id: '1', role: UserRole.ADMIN }, '9'))).resolves.toBe(true);
  });

  it('chặn giáo viên khác (trước khi multer ghi tệp)', async () => {
    const guard = makeGuard(lessonOwnedBy(5n));
    await expect(guard.canActivate(ctx({ id: '6', role: UserRole.TEACHER }, '9'))).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('404 khi bài học không tồn tại, 400 khi lessonId sai định dạng', async () => {
    await expect(
      makeGuard(null).canActivate(ctx({ id: '5', role: UserRole.TEACHER }, '9')),
    ).rejects.toThrow(NotFoundException);
    await expect(
      makeGuard(null).canActivate(ctx({ id: '5', role: UserRole.TEACHER }, 'abc')),
    ).rejects.toThrow(BadRequestException);
  });
});

describe('ResourceUploadController — guard chặn trước khi multer nhận tệp', () => {
  const guardsOf = (method: keyof ResourceUploadController) =>
    Reflect.getMetadata(GUARDS_METADATA, ResourceUploadController.prototype[method]) ?? [];

  it('mỗi route upload đều có guard kiểm tra quyền sở hữu', () => {
    expect(guardsOf('uploadLessonFiles')).toContain(LessonOwnerGuard);
    expect(guardsOf('uploadContentAttachment')).toContain(CourseOwnerGuard);
    expect(guardsOf('uploadContentImage')).toContain(CourseOwnerGuard);
  });
});
