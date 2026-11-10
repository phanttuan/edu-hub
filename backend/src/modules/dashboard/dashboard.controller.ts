import { Controller, Get, Req, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { UserRole } from '../../generated/prisma/enums.js';
import { DashboardService } from './dashboard.service.js';

/**
 * Trang tổng quan theo vai trò của chính người đang đăng nhập (FR-117–126).
 * Chỉ có một route đọc; dữ liệu luôn giới hạn theo người gọi (khóa học đang tham gia / phụ trách),
 * không nhận tham số nào từ client nên không có đường xem dữ liệu của người khác.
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
      case UserRole.TEACHER:
        return this.dashboard.getTeacherDashboard(userId);
      case UserRole.ADMIN:
        return this.dashboard.getAdminDashboard();
      default:
        return this.dashboard.getStudentDashboard(userId);
    }
  }
}
