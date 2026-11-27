import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { GradebookService } from './gradebook.service.js';
import { UpdateGradeConfigDto } from './dto/update-grade-config.dto.js';
import { UpdateGradeDto } from './dto/update-grade.dto.js';
import { DeleteGradeDto } from './dto/delete-grade.dto.js';
import type { GradebookExportFormat } from './gradebook-export.js';

function parseId(raw: string, label: string): bigint {
  const trimmed = (raw ?? '').trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new BadRequestException(`${label} không hợp lệ hoặc bị thiếu`);
  }
  return BigInt(trimmed);
}

function parseCourseId(raw: string): bigint {
  return parseId(raw, 'Mã khóa học (courseId)');
}

function parseExportFormat(raw: string | undefined): GradebookExportFormat {
  const value = (raw ?? 'csv').trim().toLowerCase();
  if (value !== 'csv' && value !== 'xlsx') {
    throw new BadRequestException('Định dạng xuất (format) phải là csv hoặc xlsx');
  }
  return value;
}

@UseGuards(JwtAuthGuard)
@Controller('courses/:courseId')
export class GradebookController {
  constructor(private readonly gradebookService: GradebookService) {}

  /**
   * Giáo viên chủ khóa học xem ma trận Sổ điểm (học viên × đầu điểm + điểm tổng kết).
   * IDOR hoặc người dùng không phải giáo viên chủ khóa học trả về 404 Not Found.
   */
  @Get('gradebook')
  async getGradebook(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
  ) {
    const courseId = parseCourseId(courseIdParam);
    const data = await this.gradebookService.getGradebook(courseId, {
      id: BigInt(req.user!.id),
      role: req.user!.role,
    });
    return {
      message: 'Lấy dữ liệu sổ điểm khóa học thành công',
      data,
    };
  }

  /**
   * Xuất toàn bộ sổ điểm khóa học ra CSV (mặc định) hoặc Excel (?format=xlsx) — giáo viên chủ khóa học.
   * Trả về tệp tải xuống, bỏ qua TransformInterceptor vì ghi thẳng vào response.
   */
  @Get('gradebook/export')
  async exportGradebook(
    @Req() req: RequestWithUser,
    @Res() res: Response,
    @Param('courseId') courseIdParam: string,
    @Query('format') formatParam?: string,
  ) {
    const courseId = parseCourseId(courseIdParam);
    const format = parseExportFormat(formatParam);
    const file = await this.gradebookService.exportGradebook(
      courseId,
      { id: BigInt(req.user!.id), role: req.user!.role },
      format,
    );
    res.setHeader('Content-Type', file.contentType);
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${file.fileName}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`,
    );
    res.setHeader('Cache-Control', 'no-store');
    res.send(file.buffer);
  }

  /** Học viên xem điểm của chính mình trong khóa học (chỉ Enrollment ACTIVE; IDOR → 404) */
  @Get('gradebook/me')
  async getMyGrades(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
  ) {
    const courseId = parseCourseId(courseIdParam);
    const data = await this.gradebookService.getMyCourseGrades(courseId, {
      id: BigInt(req.user!.id),
      role: req.user!.role,
    });
    return { message: 'Lấy điểm của bạn thành công', data };
  }

  /** Lịch sử thay đổi điểm của một ô — giáo viên chủ khóa học */
  @Get('gradebook/items/:gradeItemId/students/:studentId/history')
  async getGradeHistory(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
    @Param('gradeItemId') gradeItemIdParam: string,
    @Param('studentId') studentIdParam: string,
  ) {
    const data = await this.gradebookService.getGradeHistory(
      parseCourseId(courseIdParam),
      { id: BigInt(req.user!.id), role: req.user!.role },
      parseId(gradeItemIdParam, 'Mã đầu điểm (gradeItemId)'),
      parseId(studentIdParam, 'Mã học viên (studentId)'),
    );
    return { message: 'Lấy lịch sử điểm thành công', data };
  }

  /**
   * Xóa điểm một ô — giáo viên chủ khóa học. Lịch sử điểm được giữ (ghi thêm dòng "đã xóa").
   * Đề kiểm tra: bỏ điểm ghi đè → hệ thống tính lại điểm tự động từ các lượt làm.
   */
  @Delete('gradebook/items/:gradeItemId/students/:studentId')
  @HttpCode(HttpStatus.OK)
  async deleteGrade(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
    @Param('gradeItemId') gradeItemIdParam: string,
    @Param('studentId') studentIdParam: string,
    @Body() body: DeleteGradeDto,
  ) {
    const data = await this.gradebookService.deleteGrade(
      parseCourseId(courseIdParam),
      { id: BigInt(req.user!.id), role: req.user!.role },
      parseId(gradeItemIdParam, 'Mã đầu điểm (gradeItemId)'),
      parseId(studentIdParam, 'Mã học viên (studentId)'),
      body?.reason || undefined,
    );
    return { message: 'Đã xóa điểm', data };
  }

  /** CS-01: cho 0 mọi học viên chưa nộp / chưa làm của một cột (hoạt động đã quá hạn hoặc đã đóng) */
  @Post('gradebook/items/:gradeItemId/fill-missing-zero')
  @HttpCode(HttpStatus.OK)
  async fillMissingWithZero(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
    @Param('gradeItemId') gradeItemIdParam: string,
  ) {
    const data = await this.gradebookService.fillMissingWithZero(
      parseCourseId(courseIdParam),
      { id: BigInt(req.user!.id), role: req.user!.role },
      parseId(gradeItemIdParam, 'Mã đầu điểm (gradeItemId)'),
    );
    return {
      message: data.created > 0 ? `Đã cho 0 điểm ${data.created} học viên chưa nộp` : 'Không có học viên nào cần cho 0 điểm',
      data,
    };
  }

  /**
   * Sửa / nhập điểm thủ công một ô trong sổ điểm — giáo viên chủ khóa học.
   * Upsert Grade theo (đầu điểm, học viên) + ghi GradeHistory trong cùng transaction.
   */

  @Patch('gradebook/items/:gradeItemId/students/:studentId')
  @HttpCode(HttpStatus.OK)
  async updateGrade(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
    @Param('gradeItemId') gradeItemIdParam: string,
    @Param('studentId') studentIdParam: string,
    @Body() dto: UpdateGradeDto,
  ) {
    const data = await this.gradebookService.updateGrade(
      parseCourseId(courseIdParam),
      { id: BigInt(req.user!.id), role: req.user!.role },
      parseId(gradeItemIdParam, 'Mã đầu điểm (gradeItemId)'),
      parseId(studentIdParam, 'Mã học viên (studentId)'),
      dto,
    );
    return { message: 'Cập nhật điểm thành công', data };
  }

  /**
   * Lấy cấu hình trọng số điểm hiện tại của khóa học.
   */
  @Get('grade-config')
  async getGradeConfig(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
  ) {
    const courseId = parseCourseId(courseIdParam);
    const data = await this.gradebookService.getGradeConfig(courseId, {
      id: BigInt(req.user!.id),
      role: req.user!.role,
    });
    return {
      message: 'Lấy cấu hình trọng số điểm thành công',
      data,
    };
  }

  /**
   * Cập nhật cấu hình trọng số điểm (validate assignmentWeight + quizWeight = 100%).
   */
  @Put('grade-config')
  @HttpCode(HttpStatus.OK)
  async updateGradeConfig(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
    @Body() dto: UpdateGradeConfigDto,
  ) {
    const courseId = parseCourseId(courseIdParam);
    const data = await this.gradebookService.updateGradeConfig(
      courseId,
      {
        id: BigInt(req.user!.id),
        role: req.user!.role,
      },
      dto,
    );
    return {
      message: 'Cập nhật cấu hình trọng số điểm thành công',
      data,
    };
  }
}
