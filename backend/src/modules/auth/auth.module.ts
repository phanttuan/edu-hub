import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { LoginAttemptService } from './login-attempt.service.js';
import { AuthMaintenanceService } from './auth-maintenance.service.js';
import { TurnstileService } from './turnstile.service.js';
import { MailModule } from '../mail/mail.module.js';

// Xác thực request do JwtAuthGuard toàn cục đảm nhận (đăng ký ở AppModule); JwtStrategy của Passport
// trước đây được đăng ký nhưng không dùng và không kiểm tra thu hồi token → đã bỏ (CS-49).
@Module({
  imports: [
    JwtModule.registerAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        // Không có giá trị mặc định: JWT_SECRET đã được env.validation bắt buộc
        secret:
          configService.get<string>('JWT_SECRET') ||
          configService.get<string>('JWT_ACCESS_SECRET'),
        signOptions: {
          expiresIn: (configService.get<string>('JWT_EXPIRES_IN') ||
            configService.get<string>('JWT_ACCESS_EXPIRES_IN', '15m')) as any,
        },
      }),
    }),
    MailModule,
  ],
  controllers: [AuthController],
  providers: [AuthService, LoginAttemptService, AuthMaintenanceService, TurnstileService],
  exports: [AuthService],
})
export class AuthModule {}
