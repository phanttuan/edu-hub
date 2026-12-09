import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { UserController } from './user.controller.js';
import { UserService } from './user.service.js';
import { DatabaseModule } from '../database/database.module.js';
import { ResourceModule } from '../modules/resource/resource.module.js';
import { MailModule } from '../modules/mail/mail.module.js';

@Module({
  // ResourceModule: dùng lại CloudinaryService / ResourceUploadService để tải ảnh đại diện
  // MailModule: email báo đổi mật khẩu (CS-49)
  imports: [DatabaseModule, JwtModule.register({}), ResourceModule, MailModule],
  controllers: [UserController],
  providers: [UserService],
  exports: [UserService],
})
export class UserModule {}
