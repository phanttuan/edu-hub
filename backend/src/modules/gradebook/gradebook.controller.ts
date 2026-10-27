import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Put,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { GradebookService } from './gradebook.service.js';
import { UpdateGradeConfigDto } from './dto/update-grade-config.dto.js';

function parseCourseId(raw: string): bigint {
  const trimmed = (raw ?? '').trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new BadRequestException(
      'Mã khóa học (courseId) không hợp lệ hoặc bị thiếu',
    );
  }
  return BigInt(trimmed);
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
