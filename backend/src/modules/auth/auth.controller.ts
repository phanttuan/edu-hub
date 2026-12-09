import {
  Controller,
  Post,
  Body,
  Res,
  Req,
  HttpCode,
  HttpStatus,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service.js';
import { TurnstileService } from './turnstile.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/forgot-password.dto.js';
import { ResendOtpDto } from './dto/resend-otp.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { GoogleLoginDto } from './dto/google-login.dto.js';
import { GoogleRegisterDto } from './dto/google-register.dto.js';
import { LogoutDto } from './dto/logout.dto.js';
import { Public } from '../../common/decorators/public.decorator.js';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly turnstileService: TurnstileService,
  ) {}

  /**
   * BƯỚC 1: Đăng ký tài khoản (Gửi OTP qua email)
   * Giới hạn Rate Limit: 5 lần / phút
   */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('register')
  @HttpCode(HttpStatus.OK)
  async register(@Body() dto: RegisterDto, @Req() req: Request) {
    await this.turnstileService.verify(dto.turnstileToken, req.ip);
    return this.authService.register(dto);
  }

  /**
   * BƯỚC 2: Xác thực mã OTP và kích hoạt tài khoản
   * Giới hạn Rate Limit: 10 lần / phút
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('verify-otp')
  @HttpCode(HttpStatus.CREATED)
  async verifyOtp(
    @Body() dto: VerifyOtpDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.verifyOtp(dto, res);
  }

  /**
   * Gửi lại mã OTP
   * Giới hạn Rate Limit: 3 lần / phút
   */
  @Public()
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post('resend-otp')
  @HttpCode(HttpStatus.OK)
  async resendOtp(@Body() dto: ResendOtpDto) {
    return this.authService.resendOtp(dto);
  }

  /**
   * Quên mật khẩu — gửi mã OTP đặt lại (luôn trả cùng thông báo, không lộ email nào có tài khoản)
   * Giới hạn Rate Limit: 3 lần / phút (chống spam email)
   */
  @Public()
  @Throttle({ default: { limit: 3, ttl: 60000 } })
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    await this.turnstileService.verify(dto.turnstileToken, req.ip);
    return this.authService.forgotPassword(dto);
  }

  /**
   * Đặt lại mật khẩu bằng mã OTP; thu hồi mọi phiên đăng nhập cũ
   * Giới hạn Rate Limit: 10 lần / phút (mỗi mã còn giới hạn 5 lần nhập sai)
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  async resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  /**
   * Đăng nhập tài khoản
   * Giới hạn Rate Limit: 5 lần / phút theo nguồn gửi; thêm bộ đếm sai theo email (10 lần → khóa tạm, CS-42)
   */
  @Public()
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() dto: LoginDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.turnstileService.verify(dto.turnstileToken, req.ip);
    return this.authService.login(dto, res);
  }

  /**
   * Đăng ký tài khoản bằng Google OAuth
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('google/register')
  @HttpCode(HttpStatus.CREATED)
  async googleRegister(
    @Body() dto: GoogleRegisterDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.googleRegister(dto, res);
  }

  /**
   * Đăng nhập bằng Google OAuth
   */
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  @Post('google/login')
  @HttpCode(HttpStatus.OK)
  async googleLogin(
    @Body() dto: GoogleLoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.authService.googleLogin(dto, res);
  }

  /**
   * Làm mới Access Token thông qua HttpOnly Refresh Token
   */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const refreshToken = req?.cookies?.['refresh_token'];
    return this.authService.refreshToken(refreshToken, res);
  }

  /**
   * Đăng xuất hệ thống (Thu hồi phiên, vô hiệu hóa Refresh Token & xóa sạch HttpOnly Cookie)
   * - Hỗ trợ đăng xuất thiết bị hiện tại (mặc định)
   * - Hỗ trợ đăng xuất toàn bộ thiết bị qua body { allDevices: true } — chỉ khi token còn hiệu lực (CS-49)
   * - Nhận diện token linh hoạt từ HttpOnly Cookie, Authorization Header hoặc Request Body
   */
  @Public()
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
    @Body() dto?: LogoutDto,
  ) {
    const accessToken =
      req?.cookies?.['auth_token'] ||
      req?.cookies?.['access_token'] ||
      req.headers.authorization?.replace(/^Bearer\s+/i, '');
    const refreshToken = req?.cookies?.['refresh_token'] || dto?.refreshToken;
    const userId = (req as any)?.user?.id;

    return this.authService.logout(
      {
        userId,
        accessTokenRaw: accessToken,
        refreshTokenRaw: refreshToken,
        allDevices: dto?.allDevices ?? false,
      },
      res,
    );
  }

  // Lưu ý: KHÔNG có GET /auth/logout (trang ngoài có thể ép đăng xuất qua thẻ <img>/<a> vì cookie SameSite=Lax vẫn gửi theo GET).
  // Thông tin người dùng hiện tại: dùng GET /users/me (UserController) — bỏ GET /auth/me trùng chức năng.
}
