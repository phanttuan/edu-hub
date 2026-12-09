import { Controller, Get, Header, HttpCode, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import { Roles } from '../../../common/decorators/roles.decorator.js';
import { CourseOwnerGuard } from '../../../common/guards/course-owner.guard.js';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import type { RequestWithCourseContext } from '../../../common/interfaces/request-with-user.interface.js';
import { parseBigIntParam } from '../../../common/utils/parse-bigint-param.js';
import { ItemAnalysisService } from './item-analysis.service.js';

/** Phân tích đề kiểm tra cho giáo viên phụ trách (CH-160) — chỉ đọc số liệu, không sửa đề */
@Controller('courses/:courseId/quizzes/:quizId/analysis')
@UseGuards(JwtAuthGuard, RolesGuard, CourseOwnerGuard)
@Roles('TEACHER')
export class ItemAnalysisController {
  constructor(@Inject(ItemAnalysisService) private readonly service: ItemAnalysisService) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async get(@Req() req: RequestWithCourseContext, @Param('quizId') quizId: string) {
    return {
      message: 'Phân tích đề kiểm tra',
      data: await this.service.get(req.course!.id, parseBigIntParam(quizId, 'Mã đề kiểm tra')),
    };
  }

  /**
   * AI diễn giải các câu đã bị đánh dấu bất thường thành lời khuyên — giáo viên tự quyết định có sửa đề hay không.
   * NC-D1: chạy nền trong hàng đợi `ai` → 202 `{ jobId }`; kết quả `{ items, createdAt, stale }` nằm ở `result` của việc
   * (`GET /jobs/:id` hoặc sự kiện `job:update`).
   */
  @Post('advice')
  @HttpCode(202)
  @Header('Cache-Control', 'private, no-store')
  async advise(@Req() req: RequestWithCourseContext, @Param('quizId') quizId: string) {
    return {
      message: 'Đang lấy lời khuyên cho các câu hỏi bất thường',
      data: await this.service.advise(req.course!.id, parseBigIntParam(quizId, 'Mã đề kiểm tra'), BigInt(req.user!.id)),
    };
  }
}
