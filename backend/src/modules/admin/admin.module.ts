import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { DatabaseModule } from '../../database/database.module.js';
import { CourseModule } from '../course/course.module.js';
import { MailModule } from '../mail/mail.module.js';
import { AdminController } from './admin.controller.js';
import { AdminService } from './admin.service.js';
import { AuditRetentionService } from './audit-retention.service.js';

@Module({
  // MailModule: email mời / mật khẩu tạm / thông báo khóa tài khoản (CS-48)
  imports: [DatabaseModule, CourseModule, MailModule, JwtModule.register({})],
  controllers: [AdminController],
  // AuditRetentionService: dọn nhật ký kiểm toán quá hạn lưu (NC-A5)
  providers: [AdminService, AuditRetentionService],
})
export class AdminModule {}
