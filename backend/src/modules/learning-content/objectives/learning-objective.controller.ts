import { Body, Controller, Header, HttpCode, Inject, Param, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Roles } from '../../../common/decorators/roles.decorator.js';
import { CourseOwnerGuard } from '../../../common/guards/course-owner.guard.js';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import type { RequestWithCourseContext } from '../../../common/interfaces/request-with-user.interface.js';
import { parseBigIntParam } from '../../../common/utils/parse-bigint-param.js';
import { SaveLearningObjectivesDto } from './learning-objective.dto.js';
import { LearningObjectiveService } from './learning-objective.service.js';

/**
 * Mục tiêu học tập của chủ đề — chỉ giáo viên phụ trách khóa học chỉnh sửa.
 * Học viên xem mục tiêu qua cây nội dung khóa học (GET /courses/:courseId/content).
 */
@Controller('courses/:courseId/modules/:moduleId/objectives')
@UseGuards(JwtAuthGuard, RolesGuard, CourseOwnerGuard)
@Roles('TEACHER')
export class LearningObjectiveController {
  constructor(@Inject(LearningObjectiveService) private readonly objectives: LearningObjectiveService) {}

  @Put()
  async save(
    @Req() req: RequestWithCourseContext,
    @Param('moduleId') moduleId: string,
    @Body() dto: SaveLearningObjectivesDto,
  ) {
    return {
      message: 'Đã lưu mục tiêu học tập',
      data: await this.objectives.save(
        req.course!.id,
        parseBigIntParam(moduleId, 'Mã chủ đề'),
        BigInt(req.user!.id),
        dto.objectives,
      ),
    };
  }

  /**
   * Gợi ý mục tiêu bằng AI chạy nền (NC-D1): 202 `{ jobId }`; kết quả `{ suggestions, requestId }` nhận qua
   * sự kiện `job:update` hoặc GET /jobs/:id
   */
  @Post('suggest')
  @HttpCode(202)
  @Header('Cache-Control', 'private, no-store')
  async suggest(@Req() req: RequestWithCourseContext, @Param('moduleId') moduleId: string) {
    return {
      message: 'Đã nhận yêu cầu gợi ý mục tiêu học tập',
      data: await this.objectives.requestSuggest(
        req.course!.id,
        parseBigIntParam(moduleId, 'Mã chủ đề'),
        BigInt(req.user!.id),
      ),
    };
  }
}
