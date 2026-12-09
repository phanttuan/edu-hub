/// <reference types="multer" />
import {
  Controller,
  Get,
  Patch,
  Post,
  Body,
  Req,
  Res,
  Optional,
  UseInterceptors,
  UploadedFile,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { UserService, AVATAR_MAX_BYTES } from './user.service.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import { AdminWritable } from '../common/decorators/admin-writable.decorator.js';
import { AllowPendingPasswordChange } from '../common/decorators/password-change.decorator.js';
import type { RequestWithUser } from '../common/interfaces/request-with-user.interface.js';

// Xác thực: JwtAuthGuard toàn cục (CS-49)
@AdminWritable()
@Controller('users')
export class UserController {
  constructor(
    private readonly userService: UserService,
    @Optional() private readonly configService?: ConfigService,
  ) {}

  @Get('me')
  @AllowPendingPasswordChange()
  async getProfile(@Req() req: RequestWithUser) {
    const userId = BigInt(req.user!.id);
    return this.userService.getProfile(userId);
  }

  @Patch('me')
  async updateProfile(@Req() req: RequestWithUser, @Body() dto: UpdateProfileDto) {
    const userId = BigInt(req.user!.id);
    return this.userService.updateProfile(userId, dto);
  }

  /** Tải ảnh đại diện — multipart field `file` (PNG / JPEG / WEBP, tối đa 2MB) → Cloudinary */
  @Post('me/avatar')
  @HttpCode(HttpStatus.OK)
  // Ảnh nhỏ → giữ trong RAM là đủ, multer tự chặn tệp lớn hơn
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: AVATAR_MAX_BYTES } }))
  async updateAvatar(@Req() req: RequestWithUser, @UploadedFile() file: Express.Multer.File) {
    const userId = BigInt(req.user!.id);
    return this.userService.updateAvatar(userId, file);
  }

  @Post('me/change-password')
  @AllowPendingPasswordChange()
  // Hạn mức riêng (CS-49): chặn dò mật khẩu hiện tại bằng một phiên đăng nhập bị chiếm
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @HttpCode(HttpStatus.OK)
  async changePassword(
    @Req() req: RequestWithUser,
    @Body() dto: ChangePasswordDto,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const userId = BigInt(req.user!.id);
    // Giữ lại phiên của thiết bị đang đổi mật khẩu, thu hồi mọi phiên khác
    const currentRefreshToken = (req as { cookies?: Record<string, string> }).cookies?.refresh_token;
    const result = await this.userService.changePassword(userId, dto, currentRefreshToken);
    // Access token hiện tại vừa bị thu hồi (revokeAllBefore) và có thể còn mang cờ mcp=true cũ:
    // xóa khỏi trình duyệt (giữ nguyên refresh_token) để client / proxy làm mới phiên sạch ngay sau đó
    if (res) {
      const isProduction = this.configService?.get<string>('NODE_ENV') === 'production';
      const cookieDomain = this.configService?.get<string>('COOKIE_DOMAIN')?.trim() || undefined;
      const cookieOptions = {
        httpOnly: true,
        secure: isProduction,
        sameSite: (isProduction ? 'none' : 'lax') as 'none' | 'lax',
        path: '/',
        ...(cookieDomain && { domain: cookieDomain }),
        maxAge: 0,
        expires: new Date(0),
      };
      res.clearCookie('auth_token', cookieOptions);
      res.clearCookie('access_token', cookieOptions);
    }
    return result;
  }
}
