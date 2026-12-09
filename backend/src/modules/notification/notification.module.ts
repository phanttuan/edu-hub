import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DatabaseModule } from '../../database/database.module.js';
import { ANNOUNCEMENT_NOTIFICATION_SERVICE } from '../announcement/announcement-notification.js';
import { NotificationController } from './notification.controller.js';
import { NotificationGateway } from './notification.gateway.js';
import { NotificationService } from './notification.service.js';
import { NotificationRetentionService } from './notification-retention.service.js';

/**
 * Global: các module nghiệp vụ (bài tập, đề kiểm tra, bài học, lịch, sổ điểm, thông báo lớp)
 * inject NotificationService mà không phải import module này.
 */
@Global()
@Module({
  imports: [DatabaseModule, JwtModule.register({})],
  controllers: [NotificationController],
  providers: [
    NotificationService,
    NotificationGateway,
    // Dọn thông báo cũ hằng đêm (CS-37)
    NotificationRetentionService,
    // Module Announcement phụ thuộc vào token này (interface hẹp) thay vì class cụ thể
    { provide: ANNOUNCEMENT_NOTIFICATION_SERVICE, useExisting: NotificationService },
  ],
  exports: [NotificationService, ANNOUNCEMENT_NOTIFICATION_SERVICE],
})
export class NotificationModule {}
