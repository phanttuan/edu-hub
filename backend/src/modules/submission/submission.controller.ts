/// <reference types="multer" />
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  Req,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { CourseMemberGuard } from '../../common/guards/course-member.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { AdminWritable } from '../../common/decorators/admin-writable.decorator.js';
import { UserRole } from '../../generated/prisma/enums.js';
import type { RequestWithCourseContext } from '../../common/interfaces/request-with-user.interface.js';
import {
  LESSON_FILES_STORAGE,
  MULTER_HARD_LIMIT_BYTES,
} from '../resource/resource-upload.service.js';
import { SubmissionService } from './submission.service.js';
import { UpsertSubmissionDto } from './dto/upsert-submission.dto.js';
import { GradeSubmissionDto } from './dto/grade-submission.dto.js';
import { ListSubmissionsQueryDto } from './dto/list-submissions-query.dto.js';
import { SubmissionExportService } from './submission-export.service.js';

function parseId(raw: string, label: string): bigint {
  const trimmed = (raw ?? '').trim();
  if (!/^[1-9]\d*$/.test(trimmed)) {
    throw new BadRequestException(`${label} không hợp lệ`);
  }
  return BigInt(trimmed);
}

/**
 * Bài nộp của bài tập.
 * CourseMemberGuard: học viên phải có Enrollment ACTIVE; giáo viên phải phụ trách khóa học; admin toàn quyền.
 */
@UseGuards(JwtAuthGuard, RolesGuard, CourseMemberGuard)
@Controller('courses/:courseId/assignments/:assignmentId')
export class SubmissionController {
  constructor(
    private readonly submissionService: SubmissionService,
    private readonly exportService: SubmissionExportService,
  ) {}

  /** Bài nộp của chính học viên (kèm cửa sổ nộp + quy tắc tệp) */
  @Get('submission')
  @Roles(UserRole.STUDENT)
  async getMySubmission(
    @Req() req: RequestWithCourseContext,
    @Param('assignmentId') assignmentIdParam: string,
  ) {
    const data = await this.submissionService.getMySubmission(
      req.course!.id,
      parseId(assignmentIdParam, 'Mã bài tập'),
      BigInt(req.user!.id),
    );
    return { message: 'Lấy bài nộp thành công', data };
  }

  /**
   * Nộp bài / chỉnh sửa bài nộp — multipart: `content` (HTML), `file` (1 tệp), `removeFile`,
   * hoặc `uploadId` (NC-A8: tệp đã tải thẳng lên kho lưu trữ, thay cho `file`)
   */
  @Put('submission')
  @Roles(UserRole.STUDENT)
  @HttpCode(HttpStatus.OK)
  // Tệp ghi tạm ra đĩa rồi stream lên Cloudinary; giới hạn thật (UPLOAD_MAX_FILE_MB) kiểm tra trong service
  @UseInterceptors(
    FileInterceptor('file', {
      storage: LESSON_FILES_STORAGE,
      limits: { fileSize: MULTER_HARD_LIMIT_BYTES, files: 1 },
    }),
  )
  async upsertSubmission(
    @Req() req: RequestWithCourseContext,
    @Param('assignmentId') assignmentIdParam: string,
    @Body() dto: UpsertSubmissionDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const data = await this.submissionService.upsert(
      req.course!.id,
      parseId(assignmentIdParam, 'Mã bài tập'),
      BigInt(req.user!.id),
      dto,
      file,
    );
    return { message: 'Nộp bài thành công', data };
  }

  /** Loại bỏ bài nộp — trở về trạng thái chưa nộp */
  @Delete('submission')
  @Roles(UserRole.STUDENT)
  async removeSubmission(
    @Req() req: RequestWithCourseContext,
    @Param('assignmentId') assignmentIdParam: string,
  ) {
    return this.submissionService.remove(
      req.course!.id,
      parseId(assignmentIdParam, 'Mã bài tập'),
      BigInt(req.user!.id),
    );
  }

  /**
   * Bảng bài nộp theo học viên (giáo viên phụ trách / admin) — NC-A2: `{ items, meta, summary, window }`,
   * query `page`, `limit` (≤ 100), `filter` (all | submitted | ungraded | graded | late | missing), `search`
   */
  @Get('submissions')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async listSubmissions(
    @Req() req: RequestWithCourseContext,
    @Param('assignmentId') assignmentIdParam: string,
    @Query() query: ListSubmissionsQueryDto,
  ) {
    const data = await this.submissionService.listForTeacher(
      req.course!.id,
      parseId(assignmentIdParam, 'Mã bài tập'),
      query,
    );
    return { message: 'Lấy danh sách bài nộp thành công', data };
  }

  /**
   * NC-A3: tạo gói .zip toàn bộ bài nộp chạy nền (giáo viên phụ trách / admin) → 202 `{ jobId }`.
   * Theo dõi tiến độ qua `GET /jobs/:id` hoặc sự kiện `job:update`; xong thì tải tại `result.downloadUrl`.
   * Khai báo trước :submissionId.
   */
  @Post('submissions/export')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  // Chỉ đóng gói để tải về (không sửa dữ liệu khóa học) → quản trị viên được dùng dù bị chặn ghi nội dung
  @AdminWritable()
  @HttpCode(HttpStatus.ACCEPTED)
  async exportSubmissions(
    @Req() req: RequestWithCourseContext,
    @Param('assignmentId') assignmentIdParam: string,
  ) {
    const data = await this.exportService.requestExport(
      req.course!.id,
      parseId(assignmentIdParam, 'Mã bài tập'),
      BigInt(req.user!.id),
    );
    return { message: 'Đang tạo gói bài nộp', data };
  }

  /** Tải gói .zip đã tạo — chỉ người tạo việc hoặc quản trị viên, trong 24 giờ */
  @Get('submissions/export/:jobId')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async downloadSubmissionsExport(
    @Req() req: RequestWithCourseContext,
    @Res() res: Response,
    @Param('assignmentId') assignmentIdParam: string,
    @Param('jobId') jobIdParam: string,
  ) {
    const { stream, fileName, fileCount } = await this.exportService.openExport(
      req.course!.id,
      parseId(assignmentIdParam, 'Mã bài tập'),
      parseId(jobIdParam, 'Mã công việc'),
      { id: BigInt(req.user!.id), isAdmin: req.user!.role === UserRole.ADMIN },
    );
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="submissions.zip"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    );
    res.setHeader('X-Submission-Files', String(fileCount));
    res.setHeader('Cache-Control', 'no-store');
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  }

  /** Chấm điểm / chấm lại bài nộp (chỉ giáo viên phụ trách — admin chỉ xem) */
  @Put('submissions/:submissionId/grade')
  @Roles(UserRole.TEACHER) // CS-10: admin chỉ đọc — không khai báo quyền ghi giả
  @HttpCode(HttpStatus.OK)
  async gradeSubmission(
    @Req() req: RequestWithCourseContext,
    @Param('assignmentId') assignmentIdParam: string,
    @Param('submissionId') submissionIdParam: string,
    @Body() dto: GradeSubmissionDto,
  ) {
    const data = await this.submissionService.grade(
      req.course!.id,
      parseId(assignmentIdParam, 'Mã bài tập'),
      parseId(submissionIdParam, 'Mã bài nộp'),
      BigInt(req.user!.id),
      dto,
    );
    return { message: 'Đã lưu điểm và nhận xét', data };
  }

  /** Bỏ chấm — xóa điểm, bài nộp trở về trạng thái đã nộp */
  @Delete('submissions/:submissionId/grade')
  @Roles(UserRole.TEACHER)
  async ungradeSubmission(
    @Req() req: RequestWithCourseContext,
    @Param('assignmentId') assignmentIdParam: string,
    @Param('submissionId') submissionIdParam: string,
  ) {
    const data = await this.submissionService.ungrade(
      req.course!.id,
      parseId(assignmentIdParam, 'Mã bài tập'),
      parseId(submissionIdParam, 'Mã bài nộp'),
      BigInt(req.user!.id),
    );
    return { message: 'Đã bỏ chấm bài nộp', data };
  }

  /** Chi tiết một bài nộp (giáo viên phụ trách / admin) */
  @Get('submissions/:submissionId')
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async getSubmission(
    @Req() req: RequestWithCourseContext,
    @Param('assignmentId') assignmentIdParam: string,
    @Param('submissionId') submissionIdParam: string,
  ) {
    const data = await this.submissionService.getOneForTeacher(
      req.course!.id,
      parseId(assignmentIdParam, 'Mã bài tập'),
      parseId(submissionIdParam, 'Mã bài nộp'),
    );
    return { message: 'Lấy chi tiết bài nộp thành công', data };
  }
}
