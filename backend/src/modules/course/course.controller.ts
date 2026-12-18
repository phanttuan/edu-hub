import {
  BadRequestException,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Patch,
  Body,
  Query,
  Req,
  UseGuards,
  HttpCode,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CourseService } from './course.service.js';
import { CreateCourseDto } from './dto/create-course.dto.js';
import { UpdateCourseDto } from './dto/update-course.dto.js';
import { UpdateCourseStatusDto } from './dto/update-course-status.dto.js';
import { JoinCourseDto } from './dto/join-course.dto.js';
import { CourseMembersQueryDto } from './dto/course-members-query.dto.js';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import { RolesGuard } from '../../common/guards/roles.guard.js';
import { Roles } from '../../common/decorators/roles.decorator.js';
import { CourseOwnerGuard } from '../../common/guards/course-owner.guard.js';
import { CourseMemberGuard } from '../../common/guards/course-member.guard.js';
import { UserRole } from '../../generated/prisma/enums.js';
import type {
  RequestWithUser,
  RequestWithCourseContext,
} from '../../common/interfaces/request-with-user.interface.js';
import { parseBigIntParam } from '../../common/utils/parse-bigint-param.js';

/** `?page=abc` / `?limit=-1` → bỏ qua (dùng mặc định) thay vì NaN lọt xuống Prisma (skip: NaN → 500) */
function toPositiveInt(value?: string): number | undefined {
  if (!value || !/^\d+$/.test(value.trim())) return undefined;
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

@UseGuards(JwtAuthGuard)
@Controller('courses')
export class CourseController {
  constructor(private readonly courseService: CourseService) {}

  /**
   * Tạo môn học mới (chỉ dành cho Giảng viên / Giáo viên)
   */
  @Post()
  @UseGuards(RolesGuard)
  @Roles(UserRole.TEACHER)
  @HttpCode(HttpStatus.CREATED)
  async createCourse(
    @Req() req: RequestWithUser,
    @Body() dto: CreateCourseDto,
  ) {
    const teacherId = BigInt(req.user!.id);
    const createdCourse = await this.courseService.create(teacherId, dto);
    return {
      message: 'Tạo khóa học thành công',
      data: createdCourse,
    };
  }

  /**
   * Tham gia môn học bằng mã mời (Học viên)
   * Giới hạn Rate Limit 10 lần / phút để chống brute-force quét mã.
   */
  @Post('join')
  @UseGuards(RolesGuard)
  @Roles(UserRole.STUDENT)
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  async joinCourse(
    @Req() req: RequestWithUser,
    @Body() dto: JoinCourseDto,
  ) {
    const studentId = BigInt(req.user!.id);
    const result = await this.courseService.joinCourse(studentId, dto.courseCode);
    return {
      message: 'Tham gia khóa học thành công',
      data: result.course,
    };
  }

  /**
   * Xem danh sách môn học theo vai trò
   * - Giáo viên: xem các môn mình phụ trách
   * - Học viên: xem các môn mình đang tham gia (ACTIVE)
   * - Quản trị viên: xem tất cả các môn
   */
  @Get()
  async listCourses(
    @Req() req: RequestWithUser,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const userRole = req.user!.role;
    const userId = BigInt(req.user!.id);
    const filter = {
      status,
      search,
      page: toPositiveInt(page),
      limit: toPositiveInt(limit),
    };

    if (userRole === UserRole.TEACHER) {
      return this.courseService.findTeacherCourses(userId, filter);
    }

    if (userRole === UserRole.STUDENT) {
      return this.courseService.findStudentCourses(userId, filter);
    }

    if (userRole === UserRole.ADMIN) {
      return this.courseService.findAllCourses(filter);
    }

    throw new ForbiddenException('Chưa hỗ trợ danh sách khóa học cho vai trò này');
  }

  /**
   * Lấy chi tiết môn học
   */
  @Get(':courseId')
  @UseGuards(CourseMemberGuard)
  async getCourseDetail(@Req() req: RequestWithCourseContext) {
    const courseId = req.course!.id;
    // Học viên không thấy mã khóa học (CS-22)
    return this.courseService.findOne(courseId, req.user!.role as UserRole);
  }

  /**
   * Danh sách thành viên khóa học, phân trang (NC-A2): `?page&limit&search&status=ACTIVE|REMOVED`
   * → `{ owner, items, meta, removedCount? }`
   */
  @Get(':courseId/members')
  @UseGuards(CourseMemberGuard)
  async getCourseMembers(@Req() req: RequestWithCourseContext, @Query() query: CourseMembersQueryDto) {
    const courseId = req.course!.id;
    return this.courseService.findMembers(
      courseId,
      { id: BigInt(req.user!.id), role: req.user!.role as UserRole },
      query,
    );
  }

  /**
   * Chỉnh sửa thông tin môn học (Tên, mô tả)
   * Chỉ Giáo viên sở hữu môn học mới có quyền thực hiện.
   */
  @Patch(':courseId')
  @UseGuards(CourseOwnerGuard)
  async updateCourse(
    @Req() req: RequestWithCourseContext,
    @Body() dto: UpdateCourseDto,
  ) {
    const courseId = req.course!.id;
    const updated = await this.courseService.update(courseId, dto, BigInt(req.user!.id));
    return {
      message: 'Cập nhật thông tin khóa học thành công',
      data: updated,
    };
  }

  /**
   * Chuyển trạng thái môn học (Đóng, Lưu trữ, Mở lại)
   * Chỉ Giáo viên sở hữu môn học mới có quyền thực hiện.
   */
  @Patch(':courseId/status')
  @UseGuards(CourseOwnerGuard)
  async updateCourseStatus(
    @Req() req: RequestWithCourseContext,
    @Body() dto: UpdateCourseStatusDto,
  ) {
    const courseId = req.course!.id;
    // Ghi nhật ký COURSE_STATUS_CHANGED như khi quản trị viên đổi trạng thái (giáo viên không phải nêu lý do)
    const updated = await this.courseService.changeStatus(courseId, dto, { actorId: BigInt(req.user!.id) });
    return {
      message: 'Cập nhật trạng thái khóa học thành công',
      data: updated,
    };
  }

  /**
   * Gỡ học viên khỏi khóa học
   * Chỉ Giáo viên sở hữu môn học mới có quyền thực hiện.
   */
  @Delete(':courseId/members/:userId')
  @UseGuards(RolesGuard, CourseOwnerGuard)
  @Roles(UserRole.TEACHER)
  async removeMember(
    @Req() req: RequestWithCourseContext,
    @Param('userId') userIdParam: string,
  ) {
    if (!userIdParam || !/^[1-9]\d*$/.test(userIdParam.trim())) {
      throw new BadRequestException('Mã người dùng không hợp lệ');
    }
    const studentId = BigInt(userIdParam.trim());
    const courseId = req.course!.id;
    const requesterId = BigInt(req.user!.id);
    return this.courseService.removeMember(requesterId, courseId, studentId);
  }

  /**
   * Khôi phục học viên đã bị gỡ (học viên bị gỡ không tự tham gia lại bằng mã mời được).
   * Chỉ giáo viên chủ khóa học (quản trị viên chỉ có quyền xem trong khóa học nên không gọi được).
   */
  @Post(':courseId/members/:userId/restore')
  @HttpCode(HttpStatus.OK)
  @UseGuards(CourseOwnerGuard)
  async restoreMember(
    @Req() req: RequestWithCourseContext,
    @Param('userId') userIdParam: string,
  ) {
    const studentId = parseBigIntParam(userIdParam, 'Mã người dùng');
    return this.courseService.restoreMember(req.course!.id, studentId, BigInt(req.user!.id));
  }

  /** Học viên tự rời khóa học (CS-22) — bài nộp, điểm được giữ; tham gia lại được bằng mã nếu khóa còn nhận */
  @Post(':courseId/leave')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RolesGuard)
  @Roles(UserRole.STUDENT)
  async leaveCourse(
    @Req() req: RequestWithUser,
    @Param('courseId') courseIdParam: string,
  ) {
    return this.courseService.leaveCourse(
      BigInt(req.user!.id),
      parseBigIntParam(courseIdParam, 'Mã khóa học'),
    );
  }

  /** Đổi mã khóa học (CS-22): mã cũ hết hiệu lực ngay, học viên đang học không bị ảnh hưởng */
  @Post(':courseId/code/regenerate')
  @HttpCode(HttpStatus.OK)
  @UseGuards(RolesGuard, CourseOwnerGuard)
  @Roles(UserRole.TEACHER)
  async regenerateCourseCode(@Req() req: RequestWithCourseContext) {
    const data = await this.courseService.regenerateCourseCode(req.course!.id, BigInt(req.user!.id));
    return { message: 'Đã đổi mã khóa học. Mã cũ không còn dùng được để tham gia.', data };
  }

  /** Xóa khóa học tạo nhầm — chỉ khi chưa có dữ liệu học tập (CS-22, CS-63) */
  @Delete(':courseId')
  @UseGuards(RolesGuard, CourseOwnerGuard)
  @Roles(UserRole.TEACHER)
  async deleteCourse(@Req() req: RequestWithCourseContext) {
    return this.courseService.deleteCourse(req.course!.id, BigInt(req.user!.id));
  }
}

