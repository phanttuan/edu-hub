import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
  BadRequestException,
  UploadedFiles,
  UseInterceptors,
  ValidationPipe,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { LessonOwnerGuard } from '../resource/lesson-owner.guard.js';
import { LESSON_FILES_STORAGE, removeTempFiles } from '../resource/resource-upload.service.js';
import { parseUploadIds } from '../resource/upload-ids.js';
import { LearningContentService } from './learning-content.service.js';
import { CreateModuleDto } from './dto/create-module.dto.js';
import { UpdateModuleDto } from './dto/update-module.dto.js';
import { CreateLessonDto } from './dto/create-lesson.dto.js';
import { UpdateLessonDto } from './dto/update-lesson.dto.js';
import { ReorderDto } from './dto/reorder.dto.js';
import { ReorderItemsDto } from './dto/reorder-items.dto.js';
import { ToggleProgressDto } from './dto/toggle-progress.dto.js';
import { ContentVisibilityDto } from './dto/content-visibility.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UserRole } from '../../generated/prisma/enums.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { parseBigIntParam } from '../../common/utils/parse-bigint-param.js';

@UseGuards(JwtAuthGuard)
@Controller()
export class LearningContentController {
  constructor(private readonly learningContentService: LearningContentService) {}

  @Patch('lessons/:lessonId/file-content')
  @UseGuards(RolesGuard, LessonOwnerGuard)
  @Roles(UserRole.TEACHER)
  @UseInterceptors(FilesInterceptor('files', 20, { storage: LESSON_FILES_STORAGE }))
  async saveFileContent(
    @Req() req: RequestWithUser,
    @Param('lessonId') lessonId: string,
    @Body('payload') payload: string,
    @UploadedFiles() files: Express.Multer.File[] = [],
  ) {
    try {
      // `uploadIds` (NC-A8): tệp đã tải thẳng lên kho lưu trữ qua POST /uploads/sign — dùng thay / cùng `files`
      let parsed: { lesson?: unknown; remove?: unknown; uploadIds?: unknown };
      try {
        parsed = JSON.parse(payload);
      } catch {
        throw new BadRequestException('Dữ liệu cập nhật bài học không hợp lệ');
      }
      if (!parsed?.lesson || typeof parsed.lesson !== 'object' || Array.isArray(parsed.lesson) ||
          !Array.isArray(parsed.remove) || !parsed.remove.every((id) => typeof id === 'string' && /^[1-9]\d*$/.test(id))) {
        throw new BadRequestException('Dữ liệu bài học hoặc danh sách tệp cần xóa không hợp lệ');
      }
      const uploadIds = parseUploadIds(parsed.uploadIds);
      const dto = await new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })
        .transform(parsed.lesson, { type: 'body', metatype: UpdateLessonDto }) as UpdateLessonDto;
      const data = await this.learningContentService.saveFileContent(
        BigInt(req.user!.id), parseBigIntParam(lessonId, 'Mã bài học'), dto, files, parsed.remove.map(BigInt), uploadIds,
      );
      return { message: 'Đã lưu bài học và tệp đính kèm', data };
    } finally {
      await removeTempFiles(files);
    }
  }

  // =========================================================================
  // COURSE CONTENT ENDPOINT
  // (Tạo / sửa / đổi trạng thái môn học nằm ở CourseController: /courses)
  // =========================================================================

  /** Tiến độ tổng hợp các lớp học viên đang học (một request cho cả danh sách) */
  @Get('me/course-progress')
  @UseGuards(RolesGuard)
  @Roles(UserRole.STUDENT)
  async getMyCourseProgress(@Req() req: RequestWithUser) {
    const data = await this.learningContentService.getMyCourseProgress(BigInt(req.user!.id));
    return {
      message: 'Lấy tiến độ các khóa học thành công',
      data,
    };
  }

  @Get('courses/:courseId/content')
  async getCourseContent(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdStr: string,
  ) {
    const course = await this.learningContentService.getCourseContent(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(courseIdStr, 'Mã khóa học'),
    );
    return {
      message: 'Lấy nội dung khóa học thành công',
      data: course,
    };
  }

  @Patch('courses/:courseId/content/:id/visibility')
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER)
  async setVisibility(
    @Req() req: RequestWithUser,
    @Param('courseId') courseId: string,
    @Param('id') id: string,
    @Body() dto: ContentVisibilityDto,
  ) {
    return this.learningContentService.setVisibility(
      BigInt(req.user!.id), parseBigIntParam(courseId, 'Khóa học'), parseBigIntParam(id, 'Nội dung'), dto,
    );
  }

  // =========================================================================
  // MODULE ENDPOINTS
  // =========================================================================

  @Post('courses/:courseId/modules')
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  async createModule(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdStr: string,
    @Body() dto: CreateModuleDto,
  ) {
    const module = await this.learningContentService.createModule(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(courseIdStr, 'Mã khóa học'),
      dto,
    );
    return {
      message: 'Tạo chủ đề thành công',
      data: module,
    };
  }

  @Patch('modules/:moduleId')
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async updateModule(
    @Req() req: RequestWithUser,
    @Param('moduleId') moduleIdStr: string,
    @Body() dto: UpdateModuleDto,
  ) {
    const module = await this.learningContentService.updateModule(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(moduleIdStr, 'Mã chủ đề'),
      dto,
    );
    return {
      message: 'Cập nhật chủ đề thành công',
      data: module,
    };
  }

  @Delete('modules/:moduleId')
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async deleteModule(
    @Req() req: RequestWithUser,
    @Param('moduleId') moduleIdStr: string,
  ) {
    const result = await this.learningContentService.deleteModule(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(moduleIdStr, 'Mã chủ đề'),
    );
    return result;
  }

  @Patch('courses/:courseId/modules/reorder')
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async reorderModules(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdStr: string,
    @Body() dto: ReorderDto,
  ) {
    const result = await this.learningContentService.reorderModules(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(courseIdStr, 'Mã khóa học'),
      dto.itemIds,
    );
    return result;
  }

  // =========================================================================
  // LESSON ENDPOINTS
  // =========================================================================

  @Post('modules/:moduleId/lessons')
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  async createLesson(
    @Req() req: RequestWithUser,
    @Param('moduleId') moduleIdStr: string,
    @Body() dto: CreateLessonDto,
  ) {
    const lesson = await this.learningContentService.createLesson(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(moduleIdStr, 'Mã chủ đề'),
      dto,
    );
    return {
      message: 'Tạo bài học thành công',
      data: lesson,
    };
  }

  @Get('lessons/:lessonId')
  async getLessonDetail(
    @Req() req: RequestWithUser,
    @Param('lessonId') lessonIdStr: string,
  ) {
    const lesson = await this.learningContentService.getLessonDetail(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(lessonIdStr, 'Mã bài học'),
    );
    return {
      message: 'Lấy chi tiết bài học thành công',
      data: lesson,
    };
  }

  @Patch('lessons/:lessonId')
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async updateLesson(
    @Req() req: RequestWithUser,
    @Param('lessonId') lessonIdStr: string,
    @Body() dto: UpdateLessonDto,
  ) {
    const lesson = await this.learningContentService.updateLesson(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(lessonIdStr, 'Mã bài học'),
      dto,
    );
    return {
      message: 'Cập nhật bài học thành công',
      data: lesson,
    };
  }

  @Delete('lessons/:lessonId')
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async deleteLesson(
    @Req() req: RequestWithUser,
    @Param('lessonId') lessonIdStr: string,
  ) {
    const result = await this.learningContentService.deleteLesson(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(lessonIdStr, 'Mã bài học'),
    );
    return result;
  }

  /** Sắp xếp xen kẽ bài học + bài tập + đề kiểm tra trong chủ đề (kéo thả trên trang khóa học) — API sắp xếp duy nhất (CS-25) */
  @Patch('modules/:moduleId/items/reorder')
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER, UserRole.ADMIN)
  async reorderModuleItems(
    @Req() req: RequestWithUser,
    @Param('moduleId') moduleIdStr: string,
    @Body() dto: ReorderItemsDto,
  ) {
    return this.learningContentService.reorderModuleItems(
      BigInt(req.user!.id),
      req.user!.role as UserRole,
      parseBigIntParam(moduleIdStr, 'Mã chủ đề'),
      dto.items,
    );
  }

  // =========================================================================
  // PROGRESS ENDPOINTS (STUDENT)
  // =========================================================================

  @Post('lessons/:lessonId/progress')
  async toggleProgress(
    @Req() req: RequestWithUser,
    @Param('lessonId') lessonIdStr: string,
    @Body() dto: ToggleProgressDto,
  ) {
    const result = await this.learningContentService.toggleLessonProgress(
      BigInt(req.user!.id),
      parseBigIntParam(lessonIdStr, 'Mã bài học'),
      dto.isCompleted,
    );
    return {
      message: 'Cập nhật tiến độ học tập thành công',
      data: result,
    };
  }
}
