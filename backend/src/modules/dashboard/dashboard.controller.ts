import { Controller, ForbiddenException, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { DashboardService } from './dashboard.service.js';

/**
 * Trang tổng quan theo vai trò của chính người đang đăng nhập (FR-117–126) và các trang tổng hợp (CS-55).
 * Dữ liệu luôn giới hạn theo người gọi (khóa học đang tham gia / phụ trách), không nhận tham số nào từ client
 * nên không có đường xem dữ liệu của người khác.
 */
@UseGuards(JwtAuthGuard)
@Controller('dashboard')
export class DashboardController {
  constructor(private readonly dashboard: DashboardService) {}

  @Get('me')
  me(@Req() req: RequestWithUser) {
    const user = req.user!;
    const userId = BigInt(user.id);
    switch (user.role) {
      // NC-B23: đệm ngắn hạn theo từng người dùng
      case UserRole.TEACHER:
        return this.dashboard.getTeacherDashboardCached(userId);
      case UserRole.ADMIN:
        return this.dashboard.getAdminDashboardCached(userId);
      default:
        return this.dashboard.getStudentDashboardCached(userId);
    }
  }

  /** Học viên: điểm số của mọi khóa học đang tham gia (CS-55) */
  @Get('me/grades')
  myGrades(@Req() req: RequestWithUser) {
    return this.dashboard.getStudentGrades(this.requireRole(req, UserRole.STUDENT));
  }

  /** Học viên: việc cần làm và thiếu bài của mọi khóa học (CS-55) */
  @Get('me/todo')
  myTodo(@Req() req: RequestWithUser) {
    return this.dashboard.getStudentTodo(this.requireRole(req, UserRole.STUDENT));
  }

  /** Giáo viên: hàng bài nộp chờ chấm của mọi khóa học đang phụ trách (CS-55) */
  @Get('me/grading')
  myGrading(@Req() req: RequestWithUser) {
    return this.dashboard.getTeacherGradingQueue(this.requireRole(req, UserRole.TEACHER));
  }

  private requireRole(req: RequestWithUser, role: UserRole): bigint {
    const user = req.user!;
    if (user.role !== role) {
      throw new ForbiddenException(
        role === UserRole.STUDENT ? 'Trang này chỉ dành cho học viên' : 'Trang này chỉ dành cho giáo viên',
      );
    }
    return BigInt(user.id);
  }
}
