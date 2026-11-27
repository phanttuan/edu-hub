import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { CourseMemberGuard } from '../../common/guards/course-member.guard.js';
import { CourseOwnerGuard } from '../../common/guards/course-owner.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import type { RequestWithCourseContext } from '../../common/interfaces/request-with-user.interface.js';
import { parseBigIntParam } from '../../common/utils/parse-bigint-param.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { AnnouncementService } from './announcement.service.js';
import { CreateAnnouncementDto } from './dto/create-announcement.dto.js';
import { UpdateAnnouncementDto } from './dto/update-announcement.dto.js';
import { QueryAnnouncementsDto } from './dto/query-announcements.dto.js';

@UseGuards(JwtAuthGuard)
@Controller('courses/:courseId/announcements')
export class AnnouncementController {
  constructor(private readonly service: AnnouncementService) {}

  @Get()
  @UseGuards(RolesGuard, CourseMemberGuard)
  // Quản trị viên được xem (chỉ đọc); tạo / sửa / hủy vẫn chỉ giáo viên phụ trách
  @Roles(UserRole.TEACHER, UserRole.STUDENT, UserRole.ADMIN)
  list(@Req() req: RequestWithCourseContext, @Query() query: QueryAnnouncementsDto) {
    return this.service.findAll(
      { id: BigInt(req.user!.id), role: req.user!.role },
      req.course!.id,
      query,
    );
  }

  /** Một bài đăng — đích của liên kết trong thông báo (CS-37) */
  @Get(':announcementId')
  @UseGuards(RolesGuard, CourseMemberGuard)
  @Roles(UserRole.TEACHER, UserRole.STUDENT, UserRole.ADMIN)
  findOne(
    @Req() req: RequestWithCourseContext,
    @Param('announcementId') id: string,
  ) {
    return this.service.findOne(
      { id: BigInt(req.user!.id), role: req.user!.role },
      req.course!.id,
      parseBigIntParam(id, 'Mã thông báo'),
    );
  }

  @Post()
  @UseGuards(RolesGuard, CourseOwnerGuard)
  @Roles(UserRole.TEACHER)
  create(
    @Req() req: RequestWithCourseContext,
    @Body() dto: CreateAnnouncementDto,
  ) {
    return this.service.create(
      { id: BigInt(req.user!.id), role: req.user!.role },
      req.course!.id,
      dto,
    );
  }

  @Patch(':announcementId')
  @UseGuards(RolesGuard, CourseOwnerGuard)
  @Roles(UserRole.TEACHER)
  update(
    @Req() req: RequestWithCourseContext,
    @Param('announcementId') id: string,
    @Body() dto: UpdateAnnouncementDto,
  ) {
    return this.service.update(
      { id: BigInt(req.user!.id), role: req.user!.role },
      req.course!.id,
      parseBigIntParam(id, 'Mã thông báo'),
      dto,
    );
  }

  @Delete(':announcementId')
  @UseGuards(RolesGuard, CourseOwnerGuard)
  @Roles(UserRole.TEACHER)
  cancel(
    @Req() req: RequestWithCourseContext,
    @Param('announcementId') id: string,
  ) {
    return this.service.cancel(
      { id: BigInt(req.user!.id), role: req.user!.role },
      req.course!.id,
      parseBigIntParam(id, 'Mã thông báo'),
    );
  }
}
