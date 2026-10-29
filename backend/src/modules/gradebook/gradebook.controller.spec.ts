import { describe, it, expect, beforeEach, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { GradebookController } from './gradebook.controller.js';
import { UserRole } from '../../generated/prisma/enums.js';

describe('GradebookController', () => {
  let controller: GradebookController;
  let service: any;

  beforeEach(() => {
    service = {
      getGradebook: vi.fn(),
      getGradeConfig: vi.fn(),
      updateGradeConfig: vi.fn(),
    };
    controller = new GradebookController(service);
  });

  const mockTeacherReq: any = {
    user: {
      id: '10',
      role: UserRole.TEACHER,
      email: 'teacher@test.com',
    },
  };

  it('rejects invalid or non-numeric courseId with BadRequestException', async () => {
    await expect(controller.getGradebook(mockTeacherReq, 'abc')).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.getGradebook(mockTeacherReq, '0')).rejects.toThrow(
      BadRequestException,
    );
    await expect(controller.getGradebook(mockTeacherReq, '-5')).rejects.toThrow(
      BadRequestException,
    );
  });

  it('delegates getGradebook to GradebookService with parsed BigInt', async () => {
    const mockData = { course: { id: '10' }, items: [], rows: [] };
    service.getGradebook.mockResolvedValue(mockData);

    const res = await controller.getGradebook(mockTeacherReq, '10');
    expect(service.getGradebook).toHaveBeenCalledWith(10n, {
      id: 10n,
      role: UserRole.TEACHER,
    });
    expect(res).toEqual({
      message: 'Lấy dữ liệu sổ điểm khóa học thành công',
      data: mockData,
    });
  });

  it('delegates getGradeConfig to GradebookService', async () => {
    const mockData = { assignmentWeight: '50.00', quizWeight: '50.00' };
    service.getGradeConfig.mockResolvedValue(mockData);

    const res = await controller.getGradeConfig(mockTeacherReq, '10');
    expect(service.getGradeConfig).toHaveBeenCalledWith(10n, {
      id: 10n,
      role: UserRole.TEACHER,
    });
    expect(res).toEqual({
      message: 'Lấy cấu hình trọng số điểm thành công',
      data: mockData,
    });
  });

  it('delegates updateGradeConfig to GradebookService', async () => {
    const mockData = { assignmentWeight: '40.00', quizWeight: '60.00' };
    service.updateGradeConfig.mockResolvedValue(mockData);

    const res = await controller.updateGradeConfig(mockTeacherReq, '10', {
      assignmentWeight: 40,
      quizWeight: 60,
    });
    expect(service.updateGradeConfig).toHaveBeenCalledWith(
      10n,
      { id: 10n, role: UserRole.TEACHER },
      { assignmentWeight: 40, quizWeight: 60 },
    );
    expect(res).toEqual({
      message: 'Cập nhật cấu hình trọng số điểm thành công',
      data: mockData,
    });
  });
});
