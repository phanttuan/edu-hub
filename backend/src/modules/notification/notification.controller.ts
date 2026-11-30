import { Body, Controller, Delete, Get, Param, Patch, Query, Req, UseGuards } from '@nestjs/common';
import { AdminWritable } from '../../common/decorators/admin-writable.decorator.js';
import { Throttle } from '@nestjs/throttler';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard.js';
import type { RequestWithUser } from '../../common/interfaces/request-with-user.interface.js';
import { parseBigIntParam } from '../../common/utils/parse-bigint-param.js';
import { NotificationService, type NotificationViewer } from './notification.service.js';
import { QueryNotificationsDto } from './dto/query-notifications.dto.js';
import { UpdateNotificationDto } from './dto/update-notification.dto.js';

/**
 * Giới hạn riêng cho các API ĐỌC thông báo. Giới hạn chung (60 lần/phút/IP) quá thấp vì cả lớp thường
 * dùng chung một IP công cộng (NAT của trường): khi máy chủ khởi động lại, mọi client nối lại socket và tải
 * danh sách cùng lúc. Đây là truy vấn nhẹ, có index, bắt buộc đăng nhập; các API GHI vẫn theo giới hạn chung.
 */
const READ_THROTTLE = { default: { limit: 600, ttl: 60_000 } };

/** Thông báo của người dùng đang đăng nhập — mọi vai trò; chỉ thao tác trên thông báo của chính mình */
@AdminWritable()
@UseGuards(JwtAuthGuard)
@Controller('notifications')
export class NotificationController {
  constructor(private readonly service: NotificationService) {}

  private viewer(req: RequestWithUser): NotificationViewer {
    return { id: BigInt(req.user!.id), role: req.user!.role };
  }

  /**
   * Danh sách (mới nhất trước), lọc theo trạng thái / loại / khóa học.
   * Trả `{ items, meta: { total, page, limit, totalPages, nextCursor }, unreadCount }`; lật trang bằng `page`
   * hoặc con trỏ `before` (= `meta.nextCursor`).
   */
  @Get()
  @Throttle(READ_THROTTLE)
  list(@Req() req: RequestWithUser, @Query() query: QueryNotificationsDto) {
    return this.service.list(this.viewer(req), query);
  }

  @Get('summary')
  @Throttle(READ_THROTTLE)
  summary(@Req() req: RequestWithUser) {
    return this.service.summary(this.viewer(req));
  }

  @Get('unread-count')
  @Throttle(READ_THROTTLE)
  unreadCount(@Req() req: RequestWithUser) {
    return this.service.unreadCount(this.viewer(req));
  }

  @Patch('read-all')
  markAllRead(@Req() req: RequestWithUser) {
    return this.service.markAllRead(this.viewer(req));
  }

  @Patch(':id')
  setRead(@Req() req: RequestWithUser, @Param('id') id: string, @Body() dto: UpdateNotificationDto) {
    return this.service.setRead(this.viewer(req), parseBigIntParam(id, 'id'), dto.read);
  }

  @Delete(':id')
  remove(@Req() req: RequestWithUser, @Param('id') id: string) {
    return this.service.remove(this.viewer(req), parseBigIntParam(id, 'id'));
  }
}
