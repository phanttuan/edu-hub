import {
  Body,
  BadRequestException,
  Controller,
  Get,
  HttpCode,
  Inject,
  Post,
  Req,
  Query,
  Res,
  UseGuards,
  UseInterceptors,
  UploadedFiles,
  Param,
  Delete,
} from '@nestjs/common';
import type { Response } from 'express';
import { FilesInterceptor } from '@nestjs/platform-express';
import {
  LESSON_FILES_STORAGE,
  removeTempFiles,
} from '../../resource/resource-upload.service.js';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../../common/guards/roles.guard.js';
import { CourseOwnerGuard } from '../../../common/guards/course-owner.guard.js';
import { Roles } from '../../../common/decorators/roles.decorator.js';
import { UserRole } from '../../../generated/prisma/enums.js';
import type { RequestWithCourseContext } from '../../../common/interfaces/request-with-user.interface.js';
import { TeachingPlanService } from './teaching-plan.service.js';
import { parseUploadIds } from '../../resource/upload-ids.js';

@Controller('courses/:courseId/teaching-plan')
@UseGuards(JwtAuthGuard, RolesGuard, CourseOwnerGuard)
@Roles(UserRole.TEACHER)
export class TeachingPlanController {
  constructor(
    @Inject(TeachingPlanService) private readonly plans: TeachingPlanService,
  ) {}

  @Post('items/:clientKey/files')
  @UseInterceptors(
    FilesInterceptor('files', 20, { storage: LESSON_FILES_STORAGE }),
  )
  /**
   * Tệp chờ của một mục: multipart field `files`, hoặc JSON `{ uploadIds: string[] }` cho tệp đã tải thẳng lên kho
   * qua `POST /uploads/sign` với purpose `teaching-plan-source` (NC-A8). Quyền kiểm tra bằng guard trước multer.
   */
  async stageFile(
    @Req() req: RequestWithCourseContext,
    @Param('clientKey') clientKey: string,
    @UploadedFiles() files: Express.Multer.File[] = [],
    @Body('uploadIds') uploadIds?: unknown,
  ) {
    try {
      return {
        message: 'Đã tải tệp chờ',
        data: await this.plans.stageFile(
          BigInt(req.user!.id),
          req.course!.id,
          clientKey,
          files,
          parseUploadIds(uploadIds),
        ),
      };
    } finally {
      await removeTempFiles(files);
    }
  }

  @Delete('files')
  async deleteFile(
    @Req() req: RequestWithCourseContext,
    @Body() body: { token?: unknown },
  ) {
    if (typeof body?.token !== 'string' || body.token.length > 4096)
      throw new BadRequestException('Tệp không hợp lệ');
    return this.plans.deleteStagedFile(
      BigInt(req.user!.id),
      req.course!.id,
      body.token,
    );
  }

  @Get()
  async get(@Req() req: RequestWithCourseContext) {
    return {
      message: 'Thông tin lộ trình giảng dạy',
      data: await this.plans.get(BigInt(req.user!.id), req.course!.id),
    };
  }

  /**
   * NC-D1: xếp gợi ý vào hàng đợi `ai` → 202 `{ jobId }`; `job.result` = `{ input, proposal, requestId, proposalToken }`
   * (đúng `data` của phản hồi đồng bộ trước đây). Lỗi đầu vào / quyền / AI tắt / hết lượt trả ngay.
   */
  @Post('suggest')
  @HttpCode(202)
  async suggest(
    @Req() req: RequestWithCourseContext,
    @Body() body: unknown,
    @Query('refresh') refresh?: string,
  ) {
    if (refresh !== undefined && refresh !== 'true' && refresh !== 'false')
      throw new BadRequestException('Tham số tạo gợi ý mới không hợp lệ');
    const job = await this.plans.requestSuggest(
      BigInt(req.user!.id),
      req.course!.id,
      body,
      refresh === 'true',
    );
    return {
      message: 'Đã nhận yêu cầu gợi ý lộ trình, AI đang soạn',
      data: { jobId: job.jobId },
    };
  }

  @Post('apply')
  async apply(
    @Req() req: RequestWithCourseContext,
    @Body() body: unknown,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.plans.apply(
      BigInt(req.user!.id),
      req.course!.id,
      body,
    );
    response.status(result.replayed ? 200 : 201);
    return { message: 'Đã áp dụng lộ trình', data: result };
  }
}
