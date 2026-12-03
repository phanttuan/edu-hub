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
  Query,
  Req,
  Res,
  UploadedFile,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { CourseOwnerGuard } from '../../common/guards/course-owner.guard.js';
import { LessonOwnerGuard } from './lesson-owner.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { UserRole } from '../../generated/prisma/enums.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import {
  CONTENT_IMAGE_MAX_BYTES,
  LESSON_FILES_STORAGE,
  ResourceUploadService,
} from './resource-upload.service.js';
import { parseBigIntParam } from '../../common/utils/parse-bigint-param.js';
import { parseUploadIds } from './upload-ids.js';

function toUser(req: RequestWithUser) {
  return { id: BigInt(req.user!.id), role: req.user!.role as UserRole };
}

/** Upload / xóa tài liệu — chỉ giáo viên phụ trách môn học (hoặc admin) */
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.TEACHER, UserRole.ADMIN)
@Controller()
export class ResourceUploadController {
  constructor(private readonly uploadService: ResourceUploadService) {}

  /**
   * Tải tệp lên bài học FILE / FOLDER — multipart field `files`, hoặc JSON `{ uploadIds: string[] }` cho tệp đã
   * tải thẳng lên kho lưu trữ qua `POST /uploads/sign` (NC-A8)
   */
  @Post('lessons/:lessonId/resources')
  @HttpCode(HttpStatus.CREATED)
  // Kiểm tra quyền TRƯỚC multer → người ngoài không ghi được tệp tạm xuống đĩa
  @UseGuards(LessonOwnerGuard)
  // Ghi tạm ra đĩa rồi stream lên Cloudinary — không giữ tệp lớn trong RAM.
  // Giới hạn dung lượng (limits.fileSize) lấy từ MulterModule của ResourceModule (UPLOAD_MAX_FILE_MB)
  @UseInterceptors(FilesInterceptor('files', 20, { storage: LESSON_FILES_STORAGE }))
  async uploadLessonFiles(
    @Req() req: RequestWithUser,
    @Param('lessonId') lessonIdParam: string,
    @UploadedFiles() files: Express.Multer.File[] = [],
    @Body('uploadIds') uploadIdsBody?: unknown,
  ) {
    const lessonId = parseBigIntParam(lessonIdParam, 'Mã bài học');
    const data = await this.uploadService.uploadLessonFiles(
      toUser(req),
      lessonId,
      files,
      parseUploadIds(uploadIdsBody),
    );
    return { message: 'Tải tệp lên thành công', data };
  }

  @Delete('resources/:resourceId')
  async deleteResource(
    @Req() req: RequestWithUser,
    @Param('resourceId') resourceIdParam: string,
  ) {
    const resourceId = parseBigIntParam(
      resourceIdParam,
      'Mã tài liệu',
    );
    return this.uploadService.deleteResource(toUser(req), resourceId);
  }

  /**
   * Ảnh chèn trong trình soạn thảo — multipart field `file`, hoặc JSON `{ uploadId }` cho ảnh đã tải thẳng lên kho
   * lưu trữ (purpose `content-image`, NC-A8)
   */
  @Post('courses/:courseId/content-images')
  @HttpCode(HttpStatus.CREATED)
  @UseGuards(CourseOwnerGuard)
  // Ảnh nội dung tối đa 5MB → giữ trong RAM là đủ, multer tự chặn ảnh lớn hơn
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: CONTENT_IMAGE_MAX_BYTES } }),
  )
  async uploadContentImage(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
    @UploadedFile() file: Express.Multer.File,
    @Body('uploadId') uploadId?: unknown,
  ) {
    const courseId = parseBigIntParam(courseIdParam, 'Mã khóa học');
    if (!file && uploadId !== undefined) {
      const [id] = parseUploadIds([uploadId]);
      const data = await this.uploadService.attachContentImage(toUser(req), courseId, id);
      return { message: 'Tải ảnh lên thành công', data };
    }
    const data = await this.uploadService.uploadContentImage(
      toUser(req),
      courseId,
      file,
    );
    return { message: 'Tải ảnh lên thành công', data };
  }

  /** Tải tệp đính kèm chèn trong trình soạn thảo (PDF, Word, Excel, ZIP...) — multipart field `file` */
  @Post('courses/:courseId/content-attachments')
  @HttpCode(HttpStatus.CREATED)
  // Kiểm tra quyền TRƯỚC multer → người ngoài không ghi được tệp tạm xuống đĩa
  @UseGuards(CourseOwnerGuard)
  // Giới hạn dung lượng theo UPLOAD_MAX_FILE_MB (MulterModule của ResourceModule)
  @UseInterceptors(FileInterceptor('file', { storage: LESSON_FILES_STORAGE }))
  async uploadContentAttachment(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    const courseId = parseBigIntParam(courseIdParam, 'Mã khóa học');
    const data = await this.uploadService.uploadContentAttachment(
      toUser(req),
      courseId,
      file,
    );
    return { message: 'Tải tệp đính kèm lên thành công', data };
  }

  /** Tải / xem tệp đính kèm nội dung — kiểm tra quyền và cấp signed URL 10 phút (CH-67) */
  @Get('courses/:courseId/content-attachments/download')
  @Roles(UserRole.TEACHER, UserRole.ADMIN, UserRole.STUDENT)
  async downloadContentAttachment(
    @Req() req: RequestWithUser,
    @Res() res: Response,
    @Param('courseId') courseIdParam: string,
    @Query('key') keyParam: string,
    @Query('fileName') fileNameParam?: string,
    @Query('action') actionParam?: string,
  ) {
    const courseId = parseBigIntParam(courseIdParam, 'Mã khóa học');
    if (!keyParam) {
      throw new BadRequestException('Thiếu mã tệp đính kèm');
    }
    const user = toUser(req);
    const isDownload = actionParam !== 'preview';
    const result = await this.uploadService.generateContentAttachmentUrl(
      user,
      courseId,
      keyParam,
      fileNameParam,
      isDownload,
    );
    const accept = req.headers['accept'] || '';
    if (accept.includes('application/json') && !req.query.redirect) {
      return res.status(HttpStatus.OK).json({
        message: 'Lấy đường dẫn tải thành công',
        data: result,
      });
    }
    return res.redirect(result.url);
  }
}
