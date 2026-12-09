import { Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CourseOwnerGuard } from '../../common/guards/course-owner.guard.js';
import { UserRole } from '../../generated/prisma/enums.js';
import type { RequestWithCourseContext } from '../../common/interfaces/request-with-user.interface.js';
import { parseBigIntParam } from '../../common/utils/parse-bigint-param.js';
import { TRASH_RETENTION_DAYS } from '../../common/soft-delete.js';
import { CourseTrashService, parseTrashType } from './course-trash.service.js';

/**
 * Thùng rác của khóa học (NC-A5) — chủ khóa học hoặc quản trị viên.
 * `:type` ∈ module | lesson | assignment | quiz.
 */
@UseGuards(JwtAuthGuard, RolesGuard, CourseOwnerGuard)
@Roles(UserRole.TEACHER, UserRole.ADMIN)
@Controller('courses/:courseId/trash')
export class CourseTrashController {
  constructor(private readonly trash: CourseTrashService) {}

  @Get()
  async list(@Req() req: RequestWithCourseContext) {
    const items = await this.trash.list(req.course!.id);
    return { message: 'Lấy thùng rác thành công', data: { items, retentionDays: TRASH_RETENTION_DAYS } };
  }

  @Post(':type/:id/restore')
  @HttpCode(HttpStatus.OK)
  async restore(@Req() req: RequestWithCourseContext, @Param('type') type: string, @Param('id') id: string) {
    const data = await this.trash.restore(
      req.course!.id,
      parseTrashType(type),
      parseBigIntParam(id, 'Mã mục'),
      BigInt(req.user!.id),
    );
    return { message: 'Đã khôi phục', data };
  }

  @Delete(':type/:id')
  async purge(@Req() req: RequestWithCourseContext, @Param('type') type: string, @Param('id') id: string) {
    const data = await this.trash.purge(
      req.course!.id,
      parseTrashType(type),
      parseBigIntParam(id, 'Mã mục'),
      BigInt(req.user!.id),
    );
    return { message: 'Đã xóa vĩnh viễn', data };
  }
}
