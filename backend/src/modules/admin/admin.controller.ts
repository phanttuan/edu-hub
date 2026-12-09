import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import { UserRole } from '../../generated/prisma/enums.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { AdminWritable } from '../../common/decorators/admin-writable.decorator.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { parseBigIntParam } from '../../common/utils/parse-bigint-param.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { CourseService } from '../course/course.service.js';
import { AdminService } from './admin.service.js';
import {
  AdminAiUsageQueryDto,
  AdminAuditLogsQueryDto,
  AdminUsersQueryDto,
  AdminCoursesQueryDto,
  AdminUserStatusDto,
  AdminCourseStatusDto,
  AdminCreateUserDto,
  AdminUserRoleDto,
  AdminReasonDto,
} from './dto/admin.dto.js';

function requestId(req: RequestWithUser) {
  const id = req.headers['x-request-id'];
  return typeof id === 'string' && isUUID(id) ? id : undefined;
}

// JwtAuthGuard / RolesGuard đã chạy toàn cục (CS-49); giữ khai báo tường minh ở khu quản trị cho rõ ràng
@AdminWritable()
@Controller('admin')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(UserRole.ADMIN)
export class AdminController {
  constructor(
    private readonly admin: AdminService,
    private readonly courses: CourseService,
  ) {}

  @Get('audit-logs')
  findAuditLogs(@Query() query: AdminAuditLogsQueryDto) {
    return this.admin.findAuditLogs(query);
  }

  @Get('ai-usage')
  getAiUsage(@Query() query: AdminAiUsageQueryDto) {
    return this.admin.getAiUsage(query);
  }

  @Get('users')
  findUsers(@Query() query: AdminUsersQueryDto) {
    return this.admin.findUsers(query);
  }

  /** Mời / tạo người dùng — mật khẩu tạm gửi qua email, bắt đổi ở lần đăng nhập đầu (CS-48) */
  @Post('users')
  createUser(@Body() dto: AdminCreateUserDto, @Req() req: RequestWithUser) {
    return this.admin.createUser(dto, BigInt(req.user!.id));
  }

  @Get('users/:userId')
  findUser(@Param('userId') id: string) {
    return this.admin.findUser(parseBigIntParam(id, 'userId'));
  }

  @Patch('users/:userId/status')
  changeUserStatus(
    @Param('userId') id: string,
    @Body() dto: AdminUserStatusDto,
    @Req() req: RequestWithUser,
  ) {
    return this.admin.changeUserStatus(
      parseBigIntParam(id, 'userId'),
      dto,
      BigInt(req.user!.id),
    );
  }

  @Patch('users/:userId/role')
  changeUserRole(
    @Param('userId') id: string,
    @Body() dto: AdminUserRoleDto,
    @Req() req: RequestWithUser,
  ) {
    return this.admin.changeUserRole(parseBigIntParam(id, 'userId'), dto, BigInt(req.user!.id));
  }

  @Post('users/:userId/reset-password')
  @HttpCode(HttpStatus.OK)
  forcePasswordReset(
    @Param('userId') id: string,
    @Body() dto: AdminReasonDto,
    @Req() req: RequestWithUser,
  ) {
    return this.admin.forcePasswordReset(parseBigIntParam(id, 'userId'), dto.reason, BigInt(req.user!.id));
  }

  @Post('users/:userId/logout')
  @HttpCode(HttpStatus.OK)
  forceLogout(
    @Param('userId') id: string,
    @Body() dto: AdminReasonDto,
    @Req() req: RequestWithUser,
  ) {
    return this.admin.forceLogout(parseBigIntParam(id, 'userId'), dto.reason, BigInt(req.user!.id));
  }

  @Get('courses')
  findCourses(@Query() query: AdminCoursesQueryDto) {
    return this.courses.findAllCourses(query);
  }

  @Get('courses/:courseId')
  findCourse(@Param('courseId') id: string) {
    return this.courses.findOne(parseBigIntParam(id, 'courseId'));
  }

  @Patch('courses/:courseId/status')
  changeCourseStatus(
    @Param('courseId') id: string,
    @Body() dto: AdminCourseStatusDto,
    @Req() req: RequestWithUser,
  ) {
    return this.courses.changeStatus(parseBigIntParam(id, 'courseId'), dto, {
      actorId: BigInt(req.user!.id),
      reason: dto.reason,
      requestId: requestId(req),
    });
  }
}
