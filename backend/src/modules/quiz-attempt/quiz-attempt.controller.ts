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
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { CourseMemberGuard } from '../../common/guards/course-member.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UserRole } from '../../generated/prisma/enums.js';
import type { RequestWithCourseContext } from '../../common/interfaces/request-with-user.interface.js';
import { QuizAttemptService } from './quiz-attempt.service.js';
import { SaveAnswersDto } from './dto/save-answers.dto.js';
import { RegradeQuestionDto } from './dto/regrade-question.dto.js';
import { AcknowledgeExposureDto } from '../quiz/dto/acknowledge-exposure.dto.js';
import { UpsertQuizOverrideDto } from './dto/upsert-quiz-override.dto.js';
import { ListAttemptsQueryDto } from './dto/list-attempts-query.dto.js';

function parseId(raw: string, label: string): bigint {
  const trimmed = (raw ?? '').trim();
  if (!/^[1-9]\d*$/.test(trimmed)) throw new BadRequestException(`Mã ${label} không hợp lệ`);
  return BigInt(trimmed);
}

/**
 * Lượt làm bài trắc nghiệm.
 * CourseMemberGuard: học viên phải có Enrollment ACTIVE; giáo viên phải phụ trách khóa học; admin toàn quyền.
 */
@UseGuards(JwtAuthGuard, RolesGuard, CourseMemberGuard)
@Controller('courses/:courseId/quizzes/:quizId')
export class QuizAttemptController {
  constructor(private readonly attempts: QuizAttemptService) {}

  /** Các lượt của chính học viên + cửa sổ làm bài (khai báo trước :attemptId) */
  @Get('attempts/me')
  @Roles(UserRole.STUDENT)
  async myAttempts(@Req() req: RequestWithCourseContext, @Param('quizId') quizIdParam: string) {
    const data = await this.attempts.getMyAttempts(req.course!.id, parseId(quizIdParam, 'đề kiểm tra'), BigInt(req.user!.id));
    return { message: 'Lấy lượt làm bài thành công', data };
  }

  /**
   * Bảng lượt làm bài theo học viên (giáo viên phụ trách / admin) — NC-A2: `{ items, meta, summary, … }`,
   * query `page`, `limit` (≤ 100), `filter` (all | attempted | inProgress | missing), `search`
   */
  @Get('attempts')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async listAttempts(
    @Req() req: RequestWithCourseContext,
    @Param('quizId') quizIdParam: string,
    @Query() query: ListAttemptsQueryDto,
  ) {
    const data = await this.attempts.listForTeacher(req.course!.id, parseId(quizIdParam, 'đề kiểm tra'), query);
    return { message: 'Lấy danh sách lượt làm bài thành công', data };
  }

  /** Bắt đầu lượt mới (hoặc trả lại lượt đang dở) */
  @Post('attempts')
  @Roles(UserRole.STUDENT)
  @HttpCode(HttpStatus.CREATED)
  async start(@Req() req: RequestWithCourseContext, @Param('quizId') quizIdParam: string) {
    const data = await this.attempts.start(req.course!.id, parseId(quizIdParam, 'đề kiểm tra'), BigInt(req.user!.id));
    return { message: 'Bắt đầu làm bài', data };
  }

  /** Lượt đang làm (tiếp tục) hoặc kết quả nếu đã nộp */
  @Get('attempts/:attemptId')
  @Roles(UserRole.STUDENT)
  async getAttempt(
    @Req() req: RequestWithCourseContext,
    @Param('quizId') quizIdParam: string,
    @Param('attemptId') attemptIdParam: string,
  ) {
    const data = await this.attempts.getAttempt(
      req.course!.id,
      parseId(quizIdParam, 'đề kiểm tra'),
      parseId(attemptIdParam, 'lượt làm bài'),
      BigInt(req.user!.id),
    );
    return { message: 'Lấy lượt làm bài thành công', data };
  }

  /**
   * Lưu nháp đáp án. CS-16: hạn mức riêng rộng hơn hạn mức chung 60 yêu cầu/phút — giao diện tự lưu sau mỗi lần
   * đổi lựa chọn và thử lại khi mạng chập chờn, học viên không được bị 429 giữa bài.
   */
  @Patch('attempts/:attemptId/answers')
  @Roles(UserRole.STUDENT)
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  async saveAnswers(
    @Req() req: RequestWithCourseContext,
    @Param('quizId') quizIdParam: string,
    @Param('attemptId') attemptIdParam: string,
    @Body() dto: SaveAnswersDto,
  ) {
    const data = await this.attempts.saveAnswers(
      req.course!.id,
      parseId(quizIdParam, 'đề kiểm tra'),
      parseId(attemptIdParam, 'lượt làm bài'),
      BigInt(req.user!.id),
      dto.answers,
      dto.answeredAt,
    );
    return { message: 'Đã lưu đáp án', data };
  }

  /** Nộp bài — chốt lượt và chấm tự động các đáp án đã lưu nháp (không nhận đáp án trong body) */
  @Post('attempts/:attemptId/submit')
  @Roles(UserRole.STUDENT)
  @HttpCode(HttpStatus.OK)
  async submit(
    @Req() req: RequestWithCourseContext,
    @Param('quizId') quizIdParam: string,
    @Param('attemptId') attemptIdParam: string,
  ) {
    const data = await this.attempts.submit(
      req.course!.id,
      parseId(quizIdParam, 'đề kiểm tra'),
      parseId(attemptIdParam, 'lượt làm bài'),
      BigInt(req.user!.id),
    );
    return { message: 'Nộp bài thành công', data };
  }

  /** Hủy một lượt làm (giáo viên) — trả lại lượt cho học viên, ghi nhật ký, tính lại điểm sổ (CS-15) */
  @Delete('attempts/:attemptId')
  @Roles(UserRole.TEACHER)
  async deleteAttempt(
    @Req() req: RequestWithCourseContext,
    @Param('quizId') quizIdParam: string,
    @Param('attemptId') attemptIdParam: string,
    @Body() dto: AcknowledgeExposureDto,
  ) {
    const data = await this.attempts.deleteAttempt(
      req.course!.id,
      parseId(quizIdParam, 'đề kiểm tra'),
      parseId(attemptIdParam, 'lượt làm bài'),
      BigInt(req.user!.id),
      dto?.acknowledgeAnswerExposure,
    );
    return { message: 'Đã hủy lượt làm bài', data };
  }

  /** Ngoại lệ theo học viên của đề (CS-15) */
  @Get('overrides')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async listOverrides(@Req() req: RequestWithCourseContext, @Param('quizId') quizIdParam: string) {
    const data = await this.attempts.listOverrides(req.course!.id, parseId(quizIdParam, 'đề kiểm tra'));
    return { message: 'Lấy danh sách ngoại lệ thành công', data };
  }

  @Put('overrides/:studentId')
  @Roles(UserRole.TEACHER)
  async upsertOverride(
    @Req() req: RequestWithCourseContext,
    @Param('quizId') quizIdParam: string,
    @Param('studentId') studentIdParam: string,
    @Body() dto: UpsertQuizOverrideDto,
  ) {
    const data = await this.attempts.upsertOverride(
      req.course!.id,
      parseId(quizIdParam, 'đề kiểm tra'),
      parseId(studentIdParam, 'học viên'),
      BigInt(req.user!.id),
      dto,
    );
    return { message: 'Đã lưu ngoại lệ cho học viên', data };
  }

  @Delete('overrides/:studentId')
  @Roles(UserRole.TEACHER)
  async removeOverride(
    @Req() req: RequestWithCourseContext,
    @Param('quizId') quizIdParam: string,
    @Param('studentId') studentIdParam: string,
    @Body() dto: AcknowledgeExposureDto,
  ) {
    const data = await this.attempts.removeOverride(
      req.course!.id,
      parseId(quizIdParam, 'đề kiểm tra'),
      parseId(studentIdParam, 'học viên'),
      BigInt(req.user!.id),
      dto?.acknowledgeAnswerExposure,
    );
    return { message: 'Đã bỏ ngoại lệ của học viên', data };
  }

  /** Chấm lại một câu hỏi của đề đã có lượt làm (CS-11) */
  @Post('questions/:quizQuestionId/regrade')
  @Roles(UserRole.TEACHER)
  @HttpCode(HttpStatus.OK)
  async regrade(
    @Req() req: RequestWithCourseContext,
    @Param('quizId') quizIdParam: string,
    @Param('quizQuestionId') quizQuestionIdParam: string,
    @Body() dto: RegradeQuestionDto,
  ) {
    const data = await this.attempts.regradeQuestion(
      req.course!.id,
      parseId(quizIdParam, 'đề kiểm tra'),
      parseId(quizQuestionIdParam, 'câu hỏi trong đề'),
      BigInt(req.user!.id),
      dto,
    );
    return { message: 'Đã chấm lại câu hỏi', data };
  }

  /** Kết quả một lượt — chủ lượt, hoặc giáo viên phụ trách / admin */
  @Get('attempts/:attemptId/result')
  @Roles(UserRole.STUDENT, UserRole.TEACHER, UserRole.ADMIN)
  async result(
    @Req() req: RequestWithCourseContext,
    @Param('quizId') quizIdParam: string,
    @Param('attemptId') attemptIdParam: string,
  ) {
    const data = await this.attempts.getResult(
      req.course!.id,
      parseId(quizIdParam, 'đề kiểm tra'),
      parseId(attemptIdParam, 'lượt làm bài'),
      { id: BigInt(req.user!.id), role: req.user!.role as UserRole },
    );
    return { message: 'Lấy kết quả thành công', data };
  }
}
