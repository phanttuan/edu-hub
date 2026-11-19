import { Body, Controller, Get, Header, HttpCode, Inject, Param, Post, Query, Req, UseGuards } from '@nestjs/common';
import { Roles } from '../../../common/decorators/roles.decorator.js';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import type { RequestWithUser } from '../../../common/interfaces/request-with-user.interface.js';
import { parseBigIntParam } from '../../../common/utils/parse-bigint-param.js';
import { UserRole } from '../../../generated/prisma/enums.js';
import { AcceptAiQuestionDto, GenerateAiQuestionsDto, ListAiQuestionsQueryDto } from './ai-question.dto.js';
import { AiQuestionService } from './ai-question.service.js';

/**
 * Sinh câu hỏi trắc nghiệm bằng AI từ bài học và duyệt câu hỏi (CH-157).
 * Câu hỏi chờ duyệt thuộc riêng giáo viên đã sinh, như ngân hàng câu hỏi của họ.
 */
@Controller()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.TEACHER)
export class AiQuestionController {
  constructor(@Inject(AiQuestionService) private readonly service: AiQuestionService) {}

  @Post('lessons/:lessonId/ai-questions')
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  async generate(@Req() req: RequestWithUser, @Param('lessonId') lessonId: string, @Body() dto: GenerateAiQuestionsDto) {
    const result = await this.service.generate(BigInt(req.user!.id), parseBigIntParam(lessonId, 'Mã bài học (lessonId)'), dto);
    return {
      message:
        (result.discarded
          ? `Đã sinh ${result.drafts.length} câu hỏi chờ duyệt (bỏ ${result.discarded} câu không hợp lệ hoặc trùng)`
          : `Đã sinh ${result.drafts.length} câu hỏi chờ duyệt`) +
        (result.partialReason === 'RATE_LIMITED'
          ? '. Bạn đã dùng hết lượt AI trong phút này nên chưa soạn đủ số câu yêu cầu.'
          : result.partial
            ? '. AI đang bận nên chưa soạn đủ số câu yêu cầu.'
            : ''),
      data: result,
    };
  }

  @Get('ai-questions')
  @Header('Cache-Control', 'private, no-store')
  async list(@Req() req: RequestWithUser, @Query() query: ListAiQuestionsQueryDto) {
    return { message: 'Câu hỏi do AI sinh', data: await this.service.list(BigInt(req.user!.id), query.status) };
  }

  @Post('ai-questions/:id/accept')
  @HttpCode(200)
  async accept(@Req() req: RequestWithUser, @Param('id') id: string, @Body() dto: AcceptAiQuestionDto) {
    return {
      message: 'Đã thêm câu hỏi vào ngân hàng',
      data: await this.service.accept(BigInt(req.user!.id), req.user!.role as UserRole, parseBigIntParam(id, 'Mã câu hỏi'), dto),
    };
  }

  @Post('ai-questions/:id/reject')
  @HttpCode(200)
  async reject(@Req() req: RequestWithUser, @Param('id') id: string) {
    return { message: 'Đã bỏ câu hỏi', data: await this.service.reject(BigInt(req.user!.id), parseBigIntParam(id, 'Mã câu hỏi')) };
  }
}
