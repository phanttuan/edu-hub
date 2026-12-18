import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import { ADMIN_WRITABLE_KEY } from '../../common/decorators/admin-writable.decorator.js';
import { ROLES_KEY } from '../../common/decorators/roles.decorator.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { SubmissionController } from './submission.controller.js';

const meta = (key: string, handler: keyof SubmissionController) =>
  Reflect.getMetadata(key, SubmissionController.prototype[handler]) as unknown;

describe('SubmissionController — quyền của quản trị viên', () => {
  it('quản trị viên tạo được gói .zip bài nộp (chỉ đọc dữ liệu) và tải về được', () => {
    expect(meta(ROLES_KEY, 'exportSubmissions')).toEqual([UserRole.TEACHER, UserRole.ADMIN]);
    expect(meta(ADMIN_WRITABLE_KEY, 'exportSubmissions')).toBe(true);
    expect(meta(ROLES_KEY, 'downloadSubmissionsExport')).toEqual([UserRole.TEACHER, UserRole.ADMIN]);
  });

  it('chấm điểm vẫn chỉ dành cho giáo viên, quản trị viên không ghi được', () => {
    expect(meta(ROLES_KEY, 'gradeSubmission')).toEqual([UserRole.TEACHER]);
    expect(meta(ADMIN_WRITABLE_KEY, 'gradeSubmission')).toBeUndefined();
  });
});
