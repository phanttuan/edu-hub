import { Module } from '@nestjs/common';
import { MailService } from './mail.service.js';
import { AccountNoticeService } from './account-notice.service.js';

@Module({
  providers: [MailService, AccountNoticeService],
  exports: [MailService, AccountNoticeService],
})
export class MailModule {}
