import { Module } from '@nestjs/common';
import { MailService } from './mail.service.js';
import { AccountNoticeService } from './account-notice.service.js';
import { MailQueueService } from './mail-queue.service.js';

@Module({
  // MailQueueService: gửi email qua hàng đợi `mail` (NC-A3) — đăng ký handler `mail.send` một lần cho cả ứng dụng
  providers: [MailService, AccountNoticeService, MailQueueService],
  exports: [MailService, AccountNoticeService, MailQueueService],
})
export class MailModule {}
