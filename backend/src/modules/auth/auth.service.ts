import {
  Injectable,
  ConflictException,
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  Logger,
  Optional,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NotificationService } from '../notification/notification.service.js';
import { TokenRevocationService } from '../../common/redis/token-revocation.service.js';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import bcrypt from 'bcrypt';
import crypto from 'node:crypto';
import { PrismaService } from '../../database/prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/forgot-password.dto.js';
import { ResendOtpDto } from './dto/resend-otp.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { GoogleLoginDto } from './dto/google-login.dto.js';
import { GoogleRegisterDto } from './dto/google-register.dto.js';
import { OAuth2Client } from 'google-auth-library';
import { UserRole, UserStatus, OtpType } from '../../generated/prisma/enums.js';

export interface TokenPayload {
  sub: string;
  email: string;
  fullName: string;
  role: UserRole;
  /** Thời điểm phát hành (mili-giây) — `iat` chỉ tới giây, không đủ để so với mốc "đăng xuất mọi thiết bị" */
  iatMs?: number;
}

const DEFAULT_ACCESS_EXPIRES_IN = '15m';

/** Hash bcrypt (cost 10) của một chuỗi ngẫu nhiên — chỉ dùng để cân bằng thời gian khi email không tồn tại */
const DUMMY_PASSWORD_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8.ZQ9nOq5qGEZ2u5Yc4mWzv8ARzZ1a';
const DEFAULT_REFRESH_EXPIRES_IN = '7d';
/** Số phiên đăng nhập (refresh token) tối đa còn hiệu lực của một người dùng; phiên cũ nhất bị loại */
const MAX_ACTIVE_SESSIONS = 10;
/** Refresh token phát ra trước khi có `jti`: chỉ thử với vài phiên gần nhất (tránh quét bcrypt toàn bộ) */
const LEGACY_TOKEN_SCAN_LIMIT = 5;

/**
 * Chuyển chuỗi thời hạn kiểu JWT ("15m", "7d", "1h", "30s", hoặc số giây) sang mili-giây.
 * Trả về null nếu không phân tích được.
 */
export function parseDurationMs(value: string | undefined | null): number | null {
  if (value === undefined || value === null) return null;
  const raw = String(value).trim();
  if (!raw) return null;

  // Chỉ có số: jsonwebtoken hiểu là giây
  if (/^\d+$/.test(raw)) {
    return Number(raw) * 1000;
  }

  const match = raw.match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w|y)$/i);
  if (!match) return null;

  const amount = Number(match[1]);
  const unitMs: Record<string, number> = {
    ms: 1,
    s: 1000,
    m: 60 * 1000,
    h: 60 * 60 * 1000,
    d: 24 * 60 * 60 * 1000,
    w: 7 * 24 * 60 * 60 * 1000,
    y: 365.25 * 24 * 60 * 60 * 1000,
  };
  const ms = amount * unitMs[match[2].toLowerCase()];
  return Number.isFinite(ms) && ms > 0 ? Math.round(ms) : null;
}

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);
  private readonly isProduction: boolean;
  private readonly cookieDomain: string | undefined;

  constructor(
    private readonly prisma: PrismaService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    // Ngắt kết nối thông báo realtime khi đăng xuất (tùy chọn để không phụ thuộc cứng vào module thông báo)
    @Optional() private readonly notifications?: NotificationService,
    // Thu hồi access token ngay khi đăng xuất (JWT vốn còn hạn tới 15 phút); tùy chọn để unit test cũ không phải truyền
    @Optional() private readonly revocation?: TokenRevocationService,
  ) {
    this.isProduction =
      this.configService.get<string>('NODE_ENV') === 'production';
    const cookieDomain = this.configService.get<string>('COOKIE_DOMAIN');
    this.cookieDomain = cookieDomain && cookieDomain.trim() ? cookieDomain.trim() : undefined;
  }

  // ==============================================================================
  // HELPER: Đọc cấu hình khóa ký & thời hạn token từ env (không có default hardcode cho secret)
  // ==============================================================================

  private getAccessSecret(): string {
    const secret =
      this.configService.get<string>('JWT_SECRET') ||
      this.configService.get<string>('JWT_ACCESS_SECRET');
    if (!secret) {
      throw new Error('Thiếu cấu hình JWT_SECRET');
    }
    return secret;
  }

  private getRefreshSecret(): string {
    const secret = this.configService.get<string>('JWT_REFRESH_SECRET');
    if (!secret) {
      throw new Error('Thiếu cấu hình JWT_REFRESH_SECRET');
    }
    return secret;
  }

  /** Thời hạn access token: chuỗi cho jsonwebtoken + mili-giây cho cookie/response (cùng một nguồn env) */
  private getAccessExpiry(): { expiresIn: string; ms: number } {
    const configured =
      this.configService.get<string>('JWT_EXPIRES_IN') ||
      this.configService.get<string>('JWT_ACCESS_EXPIRES_IN');
    const ms = parseDurationMs(configured);
    if (configured && ms !== null) {
      return { expiresIn: configured, ms };
    }
    if (configured) {
      this.logger.warn(
        `JWT_EXPIRES_IN="${configured}" không hợp lệ, dùng mặc định ${DEFAULT_ACCESS_EXPIRES_IN}.`,
      );
    }
    return {
      expiresIn: DEFAULT_ACCESS_EXPIRES_IN,
      ms: parseDurationMs(DEFAULT_ACCESS_EXPIRES_IN)!,
    };
  }

  /** Thời hạn refresh token: chuỗi cho jsonwebtoken + mili-giây cho cookie/DB (cùng một nguồn env) */
  private getRefreshExpiry(): { expiresIn: string; ms: number } {
    const configured = this.configService.get<string>('JWT_REFRESH_EXPIRES_IN');
    const ms = parseDurationMs(configured);
    if (configured && ms !== null) {
      return { expiresIn: configured, ms };
    }
    if (configured) {
      this.logger.warn(
        `JWT_REFRESH_EXPIRES_IN="${configured}" không hợp lệ, dùng mặc định ${DEFAULT_REFRESH_EXPIRES_IN}.`,
      );
    }
    return {
      expiresIn: DEFAULT_REFRESH_EXPIRES_IN,
      ms: parseDurationMs(DEFAULT_REFRESH_EXPIRES_IN)!,
    };
  }

  /**
   * BƯỚC 1 ĐĂNG KÝ: Tiếp nhận thông tin, tạo mã OTP và gửi qua Email
   */
  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();

    // 1. Kiểm tra email đã đăng ký chưa
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });
    if (existingUser) {
      if (existingUser.passwordHash && existingUser.passwordHash.startsWith('GOOGLE_OAUTH:')) {
        throw new ConflictException(
          'Email này đã được đăng ký bằng Tài khoản Google. Vui lòng sử dụng nút "Đăng nhập với Google".',
        );
      }
      throw new ConflictException(
        'Địa chỉ email này đã được sử dụng trong hệ thống. Vui lòng dùng email khác để đăng ký.',
      );
    }

    const now = new Date();

    // 2. Kiểm tra xem email có đang bị tạm khóa (do nhập sai OTP quá 5 lần) hay không
    const latestOtp = await this.prisma.otp.findFirst({
      where: {
        email,
        type: OtpType.REGISTER_VERIFY,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (latestOtp) {
      if (latestOtp.blockedUntil && latestOtp.blockedUntil > now) {
        const remainingMinutes = Math.ceil(
          (latestOtp.blockedUntil.getTime() - now.getTime()) / 60000,
        );
        throw new ForbiddenException(
          `Bạn đã nhập sai mã OTP quá nhiều lần. Chức năng đăng ký tạm thời bị khóa trong ${remainingMinutes} phút.`,
        );
      }

      // Giới hạn tần suất gửi lại (cooldown 60 giây)
      const diffMs = now.getTime() - latestOtp.createdAt.getTime();
      if (diffMs < 60000) {
        const remainingSec = Math.ceil((60000 - diffMs) / 1000);
        throw new BadRequestException(
          `Vui lòng đợi ${remainingSec} giây trước khi yêu cầu gửi lại mã xác thực.`,
        );
      }
    }

    // 3. Tạo mã OTP ngẫu nhiên 6 chữ số và mã hóa mật mã bảo mật (không lưu plain text OTP)
    const otp = crypto.randomInt(100000, 999999).toString();
    const otpHash = await bcrypt.hash(otp, 10);
    const passwordHash = await bcrypt.hash(dto.password, 10);

    const payload = JSON.stringify({
      fullName: dto.fullName,
      email,
      passwordHash,
      role: dto.role,
    });

    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000); // 5 phút

    // Vô hiệu hóa các mã OTP đăng ký cũ chưa hoàn tất của email này
    await this.prisma.otp.updateMany({
      where: {
        email,
        type: OtpType.REGISTER_VERIFY,
        consumedAt: null,
      },
      data: {
        consumedAt: now,
      },
    });

    // 4. Lưu bản ghi OTP mới vào bảng generic `otps`
    await this.prisma.otp.create({
      data: {
        email,
        type: OtpType.REGISTER_VERIFY,
        otpHash,
        attempts: 0,
        maxAttempts: 5,
        expiresAt,
        payload,
      },
    });

    // 5. Gửi Email chứa OTP qua Resend (bảo mật tuyệt đối, không log ra console)
    const roleName =
      dto.role === UserRole.TEACHER
        ? 'Giáo viên / Giảng viên'
        : 'Sinh viên / Sinh viên';

    await this.mailService.sendOtpEmail({
      to: email,
      fullName: dto.fullName,
      otp,
      roleName,
      expiresInMinutes: 5,
      type: OtpType.REGISTER_VERIFY,
    });

    return {
      message: 'Mã xác thực OTP đã được gửi đến email của bạn.',
      email,
      cooldownSeconds: 60,
      expiresInSeconds: 300,
    };
  }

  /**
   * Kiểm tra mã OTP người dùng nhập (dùng chung cho xác thực đăng ký và đặt lại mật khẩu):
   * đang bị khóa → 403; hết hạn → 400; giữ chỗ lượt thử nguyên tử rồi so bcrypt; sai đủ số lần → khóa 15 phút.
   * Chỉ trả về khi mã đúng — người gọi tự đánh dấu OTP đã dùng (consumedAt) trong transaction của mình.
   */
  private async checkOtpCode(
    otpRecord: { id: bigint; otpHash: string; maxAttempts: number; expiresAt: Date; blockedUntil: Date | null },
    code: string,
    now: Date,
  ): Promise<void> {
    // 1. Kiểm tra block do sai quá số lần quy định
    if (otpRecord.blockedUntil && otpRecord.blockedUntil > now) {
      const remainingMinutes = Math.ceil(
        (otpRecord.blockedUntil.getTime() - now.getTime()) / 60000,
      );
      throw new ForbiddenException(
        `Bạn đã nhập sai mã OTP quá nhiều lần. Vui lòng đợi ${remainingMinutes} phút trước khi thử lại.`,
      );
    }

    // 2. Kiểm tra hạn mã OTP
    if (otpRecord.expiresAt < now) {
      throw new BadRequestException(
        'Mã xác thực OTP đã hết hạn (5 phút). Vui lòng yêu cầu gửi lại mã mới.',
      );
    }

    // 3. Giữ chỗ một lượt thử NGUYÊN TỬ trước khi so mã: nếu đọc `attempts` rồi mới tăng sau bcrypt
    //    (chậm), N request song song cùng đọc giá trị cũ → đoán được nhiều hơn MAX_ATTEMPTS lần.
    const MAX_ATTEMPTS = otpRecord.maxAttempts || 5;
    // Hết thời gian khóa → cấp lại MAX_ATTEMPTS lượt (chỉ 1 request khớp điều kiện blockedUntil <= now)
    await this.prisma.otp.updateMany({
      where: { id: otpRecord.id, blockedUntil: { lte: now } },
      data: { attempts: 0, blockedUntil: null },
    });
    const reserved = await this.prisma.otp.updateMany({
      where: {
        id: otpRecord.id,
        consumedAt: null,
        blockedUntil: null,
        attempts: { lt: MAX_ATTEMPTS },
      },
      data: { attempts: { increment: 1 } },
    });
    if (reserved.count !== 1) {
      throw new ForbiddenException(
        `Bạn đã nhập sai mã OTP quá ${MAX_ATTEMPTS} lần. Vui lòng đợi 15 phút trước khi thử lại.`,
      );
    }

    // 4. Đối chiếu mã OTP an toàn bằng bcrypt compare
    const isOtpValid = await bcrypt.compare(code, otpRecord.otpHash);
    if (!isOtpValid) {
      const current = await this.prisma.otp.findUnique({
        where: { id: otpRecord.id },
        select: { attempts: true },
      });
      const usedAttempts = current?.attempts ?? MAX_ATTEMPTS;

      if (usedAttempts >= MAX_ATTEMPTS) {
        await this.prisma.otp.updateMany({
          where: { id: otpRecord.id, blockedUntil: null },
          data: { blockedUntil: new Date(now.getTime() + 15 * 60 * 1000) }, // Khóa 15 phút
        });
        throw new ForbiddenException(
          `Bạn đã nhập sai OTP ${MAX_ATTEMPTS} lần liên tiếp. Vui lòng đợi 15 phút rồi yêu cầu mã mới.`,
        );
      }

      const remainingAttempts = MAX_ATTEMPTS - usedAttempts;
      throw new UnauthorizedException(
        `Mã xác thực OTP không chính xác. Bạn còn ${remainingAttempts} lần thử.`,
      );
    }
  }

  /**
   * QUÊN MẬT KHẨU — BƯỚC 1: gửi mã OTP đặt lại mật khẩu tới email.
   * Luôn trả cùng một thông báo dù email có tồn tại hay không (không cho dò email nào có tài khoản);
   * chỉ thực sự gửi mã khi tài khoản tồn tại, đăng nhập bằng mật khẩu (không phải Google) và không bị khóa.
   */
  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const genericResponse = {
      message:
        'Nếu email này có tài khoản EduHub đăng nhập bằng mật khẩu, mã đặt lại mật khẩu đã được gửi tới hộp thư của bạn.',
      email,
      cooldownSeconds: 60,
      expiresInSeconds: 300,
    };

    // Nhánh "không gửi" vẫn chạy một lượt bcrypt như nhánh gửi thật: nếu trả về ngay thì thời gian phản hồi
    // ngắn hơn hẳn → dò được email nào có tài khoản dù thông báo giống nhau (cùng lý do với login).
    const respondWithoutSending = async () => {
      await bcrypt.hash('000000', 10);
      return genericResponse;
    };

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (
      !user ||
      user.status === UserStatus.LOCKED ||
      user.passwordHash.startsWith('GOOGLE_OAUTH:')
    ) {
      return respondWithoutSending();
    }

    const now = new Date();
    const latestOtp = await this.prisma.otp.findFirst({
      where: { email, type: OtpType.PASSWORD_RESET },
      orderBy: { createdAt: 'desc' },
    });
    // Đang bị khóa / vừa gửi trong 60 giây → không gửi thêm (vẫn trả thông báo chung)
    if (
      latestOtp &&
      ((latestOtp.blockedUntil && latestOtp.blockedUntil > now) ||
        now.getTime() - latestOtp.createdAt.getTime() < 60_000)
    ) {
      return respondWithoutSending();
    }

    const otp = crypto.randomInt(100000, 999999).toString();
    await this.prisma.$transaction([
      this.prisma.otp.updateMany({
        where: { email, type: OtpType.PASSWORD_RESET, consumedAt: null },
        data: { consumedAt: now },
      }),
      this.prisma.otp.create({
        data: {
          email,
          type: OtpType.PASSWORD_RESET,
          otpHash: await bcrypt.hash(otp, 10),
          attempts: 0,
          maxAttempts: 5,
          expiresAt: new Date(now.getTime() + 5 * 60 * 1000),
        },
      }),
    ]);

    // Gửi email ở nền, KHÔNG chờ và không để lỗi gửi lọt ra response: chờ nhà cung cấp email (hàng trăm ms)
    // hoặc trả lỗi "hệ thống email chưa sẵn sàng" chỉ xảy ra với email CÓ tài khoản → lộ email đã đăng ký.
    void this.mailService
      .sendOtpEmail({
        to: email,
        fullName: user.fullName,
        otp,
        roleName: '',
        expiresInMinutes: 5,
        type: OtpType.PASSWORD_RESET,
      })
      .catch((err: unknown) => {
        this.logger.error(`[AuthService] Không gửi được email đặt lại mật khẩu: ${(err as Error)?.message}`);
      });

    return genericResponse;
  }

  /**
   * QUÊN MẬT KHẨU — BƯỚC 2: xác thực OTP rồi đặt mật khẩu mới.
   * Mật khẩu cũ có thể đã lộ → thu hồi mọi phiên (refresh token + access token đang dùng) trên mọi thiết bị;
   * người dùng đăng nhập lại bằng mật khẩu mới.
   */
  async resetPassword(dto: ResetPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const now = new Date();
    const invalid = () =>
      new BadRequestException('Mã đặt lại mật khẩu không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu mã mới.');

    const otpRecord = await this.prisma.otp.findFirst({
      where: { email, type: OtpType.PASSWORD_RESET, consumedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    if (!otpRecord) throw invalid();

    await this.checkOtpCode(otpRecord, dto.otp, now);

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status === UserStatus.LOCKED || user.passwordHash.startsWith('GOOGLE_OAUTH:')) {
      throw invalid();
    }
    if (await bcrypt.compare(dto.newPassword, user.passwordHash)) {
      throw new BadRequestException('Mật khẩu mới không được trùng với mật khẩu hiện tại');
    }

    const newHash = await bcrypt.hash(dto.newPassword, 10);
    await this.prisma.$transaction(async (tx) => {
      // Khóa chống dùng lại: hai request cùng một mã chỉ một request đổi được mật khẩu
      const consumed = await tx.otp.updateMany({
        where: { id: otpRecord.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (consumed.count === 0) throw invalid();
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: newHash } });
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revoked: false },
        data: { revoked: true },
      });
    });

    await this.revocation?.revokeAllBefore(user.id, this.getRefreshExpiry().ms);
    this.notifications?.disconnectUser(user.id);
    this.logger.log(`[AuthService] User ${user.id} đã đặt lại mật khẩu qua OTP; đã thu hồi mọi phiên.`);

    return { message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.' };
  }

  /**
   * BƯỚC 2 ĐĂNG KÝ: Xác thực OTP, tạo tài khoản chính thức và tự động đăng nhập
   */
  async verifyOtp(dto: VerifyOtpDto, res: Response) {
    const email = dto.email.trim().toLowerCase();
    const now = new Date();

    const otpRecord = await this.prisma.otp.findFirst({
      where: {
        email,
        type: OtpType.REGISTER_VERIFY,
        consumedAt: null,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord || !otpRecord.payload) {
      throw new BadRequestException(
        'Không tìm thấy yêu cầu đăng ký hợp lệ hoặc thông tin đã hết hạn. Vui lòng thực hiện lại.',
      );
    }

    await this.checkOtpCode(otpRecord, dto.otp, now);

    // 5. Giải mã payload và tạo tài khoản chính thức
    const payload = JSON.parse(otpRecord.payload);

    // Chỉ chấp nhận vai trò tự đăng ký (phòng payload OTP cũ chứa ADMIN)
    const role: UserRole =
      payload.role === UserRole.TEACHER ? UserRole.TEACHER : UserRole.STUDENT;

    // 6. Tạo tài khoản trong một transaction: dùng updateMany(consumedAt: null) làm khóa
    //    để hai request verify đồng thời không cùng tạo user (tránh vỡ unique email -> 500)
    const newUser = await this.prisma.$transaction(async (tx) => {
      const consumed = await tx.otp.updateMany({
        where: { id: otpRecord.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (consumed.count === 0) {
        throw new BadRequestException(
          'Mã OTP này đã được sử dụng. Vui lòng đăng nhập hoặc yêu cầu mã mới.',
        );
      }

      // Kiểm tra trùng lần cuối (trong transaction)
      const existing = await tx.user.findUnique({ where: { email } });
      if (existing) {
        throw new ConflictException('Tài khoản này đã tồn tại trên hệ thống.');
      }

      try {
        return await tx.user.create({
          data: {
            email,
            fullName: payload.fullName,
            passwordHash: payload.passwordHash,
            role,
            status: UserStatus.ACTIVE,
          },
        });
      } catch (err: any) {
        // P2002: vi phạm unique email do request đồng thời khác vừa tạo xong
        if (err?.code === 'P2002') {
          throw new ConflictException('Tài khoản này đã tồn tại trên hệ thống.');
        }
        throw err;
      }
    });

    // 7. Cấp phát JWT token & lưu vào HttpOnly Cookie
    const tokens = await this.generateAndSetTokens(newUser, res);

    return {
      message: 'Đăng ký và xác thực tài khoản thành công!',
      user: {
        id: newUser.id.toString(),
        email: newUser.email,
        fullName: newUser.fullName,
        role: newUser.role,
        status: newUser.status,
        avatarUrl: newUser.avatarUrl ?? null,
      },
      tokens,
    };
  }

  /**
   * GỬI LẠI MÃ OTP (Resend OTP)
   */
  async resendOtp(dto: ResendOtpDto) {
    const email = dto.email.trim().toLowerCase();
    const now = new Date();

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });
    if (existingUser) {
      throw new ConflictException(
        'Địa chỉ email này đã hoàn tất đăng ký. Vui lòng đăng nhập.',
      );
    }

    const latestOtp = await this.prisma.otp.findFirst({
      where: {
        email,
        type: OtpType.REGISTER_VERIFY,
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!latestOtp || !latestOtp.payload) {
      throw new BadRequestException(
        'Chưa có thông tin đăng ký cho email này. Vui lòng quay lại form đăng ký.',
      );
    }

    if (latestOtp.blockedUntil && latestOtp.blockedUntil > now) {
      const remainingMinutes = Math.ceil(
        (latestOtp.blockedUntil.getTime() - now.getTime()) / 60000,
      );
      throw new ForbiddenException(
        `Bạn đang bị khóa tạm thời. Vui lòng thử lại sau ${remainingMinutes} phút.`,
      );
    }

    const diffMs = now.getTime() - latestOtp.createdAt.getTime();
    if (diffMs < 60000) {
      const remainingSec = Math.ceil((60000 - diffMs) / 1000);
      throw new BadRequestException(
        `Vui lòng đợi ${remainingSec} giây trước khi gửi lại mã OTP mới.`,
      );
    }

    const payload = JSON.parse(latestOtp.payload);
    const newOtp = crypto.randomInt(100000, 999999).toString();
    const newOtpHash = await bcrypt.hash(newOtp, 10);
    const expiresAt = new Date(now.getTime() + 5 * 60 * 1000);

    // Vô hiệu hóa mã OTP cũ
    await this.prisma.otp.updateMany({
      where: {
        email,
        type: OtpType.REGISTER_VERIFY,
        consumedAt: null,
      },
      data: {
        consumedAt: now,
      },
    });

    await this.prisma.otp.create({
      data: {
        email,
        type: OtpType.REGISTER_VERIFY,
        otpHash: newOtpHash,
        attempts: 0,
        maxAttempts: 5,
        expiresAt,
        payload: latestOtp.payload,
      },
    });

    const roleName =
      payload.role === UserRole.TEACHER
        ? 'Giáo viên / Giảng viên'
        : 'Sinh viên / Sinh viên';

    await this.mailService.sendOtpEmail({
      to: email,
      fullName: payload.fullName,
      otp: newOtp,
      roleName,
      expiresInMinutes: 5,
      type: OtpType.REGISTER_VERIFY,
    });

    return {
      message: 'Đã gửi mã OTP mới đến email của bạn.',
      cooldownSeconds: 60,
      expiresInSeconds: 300,
    };
  }

  /**
   * ĐĂNG NHẬP (Login & cấp Access/Refresh Token vào HttpOnly Cookie)
   */
  async login(dto: LoginDto, res: Response) {
    const email = dto.email.trim().toLowerCase();

    // 1. Tìm tài khoản
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      // Vẫn chạy bcrypt với hash giả: nếu trả lỗi ngay, thời gian phản hồi nhanh hơn hẳn trường hợp
      // email có thật → kẻ tấn công dò được email nào đã đăng ký
      await bcrypt.compare(dto.password, DUMMY_PASSWORD_HASH);
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác.');
    }

    // Kiểm tra nếu tài khoản được đăng ký qua Google OAuth
    if (user.passwordHash && user.passwordHash.startsWith('GOOGLE_OAUTH:')) {
      throw new BadRequestException(
        'Tài khoản này được đăng ký thông qua Google. Vui lòng sử dụng nút "Đăng nhập với Google".',
      );
    }

    // 2. Kiểm tra mật khẩu
    const isPasswordValid = await bcrypt.compare(
      dto.password,
      user.passwordHash,
    );
    if (!isPasswordValid) {
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác.');
    }

    // 3. Kiểm tra trạng thái tài khoản (BR-EDU-206)
    if (user.status === UserStatus.LOCKED) {
      throw new ForbiddenException(
        'Tài khoản của bạn hiện đang bị khóa bởi Quản trị viên. Vui lòng liên hệ hỗ trợ.',
      );
    }

    // 4. Tạo token và lưu vào HttpOnly Cookie (bỏ "Ghi nhớ đăng nhập" → cookie phiên)
    const tokens = await this.generateAndSetTokens(user, res, dto.rememberMe !== false);

    return {
      message: 'Đăng nhập thành công!',
      user: {
        id: user.id.toString(),
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        status: user.status,
        avatarUrl: user.avatarUrl ?? null,
      },
      tokens,
    };
  }

  /**
   * Xác thực Google Token (Hỗ trợ cả ID Token và Access Token).
   * Cả hai nhánh đều bắt buộc kiểm tra `aud` khớp GOOGLE_CLIENT_ID của hệ thống:
   * token do ứng dụng Google khác cấp cho nạn nhân không thể dùng để đăng nhập thay.
   */
  private async verifyGoogleToken(token: string) {
    const clientId = this.configService.get<string>('GOOGLE_CLIENT_ID');
    if (!clientId) {
      throw new BadRequestException(
        'Hệ thống chưa được cấu hình GOOGLE_CLIENT_ID. Vui lòng cấu hình GOOGLE_CLIENT_ID trong file .env.',
      );
    }

    // 1. Thử xác thực theo chuẩn Google ID Token (JWT) bằng google-auth-library (đã kiểm `aud` qua audience)
    if (token.split('.').length === 3) {
      try {
        const client = new OAuth2Client(clientId);
        const ticket = await client.verifyIdToken({
          idToken: token,
          audience: clientId,
        });
        const payload = ticket.getPayload();
        if (payload && payload.email && payload.email_verified) {
          return {
            sub: payload.sub,
            email: payload.email,
            name: payload.name || payload.email.split('@')[0],
            picture: payload.picture || null,
          };
        }
      } catch {
        // Không phải ID token hợp lệ -> thử nhánh access token bên dưới
      }
    }

    // 2. Access Token (frontend dùng Google Identity Services initTokenClient):
    //    kiểm `aud` qua tokeninfo trước, rồi mới lấy hồ sơ qua userinfo
    try {
      const tokenInfoRes = await fetch(
        `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(token)}`,
      );
      if (tokenInfoRes.ok) {
        const tokenInfo = (await tokenInfoRes.json()) as any;
        const audienceOk =
          tokenInfo.aud === clientId || tokenInfo.azp === clientId;
        const notExpired =
          !tokenInfo.expires_in || Number(tokenInfo.expires_in) > 0;

        if (!audienceOk) {
          this.logger.warn(
            `[AuthService] Từ chối Google access token có aud/azp không khớp GOOGLE_CLIENT_ID.`,
          );
        } else if (notExpired) {
          const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
            headers: { Authorization: `Bearer ${token}` },
          });
          if (res.ok) {
            const info = (await res.json()) as any;
            if (info.email && info.email_verified !== false) {
              return {
                sub: info.sub as string,
                email: info.email as string,
                name: (info.name as string) || (info.email as string).split('@')[0],
                picture: (info.picture as string) || null,
              };
            }
          }
        }
      }
    } catch {
      // Bỏ qua, báo lỗi chung bên dưới
    }

    throw new BadRequestException(
      'Mã xác thực Google không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
    );
  }

  /**
   * ĐĂNG KÝ TÀI KHOẢN QUA GOOGLE OAUTH
   */
  async googleRegister(dto: GoogleRegisterDto, res: Response) {
    const payload = await this.verifyGoogleToken(dto.idToken);
    const email = payload.email.trim().toLowerCase();

    // 1. Kiểm tra tài khoản đã tồn tại chưa
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });

    if (existingUser) {
      if (existingUser.passwordHash && existingUser.passwordHash.startsWith('GOOGLE_OAUTH:')) {
        throw new ConflictException(
          'Tài khoản Google này đã được đăng ký trong hệ thống. Vui lòng chuyển sang trang Đăng nhập.',
        );
      }

      throw new ConflictException(
        'Email này đã được đăng ký bằng Mật khẩu thông thường. Vui lòng chuyển sang Đăng nhập bằng Email và Mật khẩu.',
      );
    }

    // 2. Tạo tài khoản Google mới với Role người dùng đã chọn
    const googleId = payload.sub;
    const fullName = payload.name;
    const avatarUrl = payload.picture;
    const passwordHash = `GOOGLE_OAUTH:${googleId}`;

    let newUser;
    try {
      newUser = await this.prisma.user.create({
        data: {
          email,
          fullName,
          passwordHash,
          avatarUrl,
          role: dto.role,
          status: UserStatus.ACTIVE,
        },
      });
    } catch (error) {
      // Bấm đăng ký 2 lần / 2 tab cùng lúc: request sau đụng unique email → 409 thay vì 500
      if ((error as { code?: string })?.code === 'P2002') {
        throw new ConflictException('Email này đã được đăng ký. Vui lòng dùng "Đăng nhập với Google".');
      }
      throw error;
    }

    // 3. Cấp phát JWT HttpOnly Cookie
    const tokens = await this.generateAndSetTokens(newUser, res);

    return {
      message: 'Đăng ký tài khoản Google thành công!',
      user: {
        id: newUser.id.toString(),
        email: newUser.email,
        fullName: newUser.fullName,
        role: newUser.role,
        status: newUser.status,
        avatarUrl: newUser.avatarUrl,
      },
      tokens,
    };
  }

  /**
   * ĐĂNG NHẬP QUA GOOGLE OAUTH
   */
  async googleLogin(dto: GoogleLoginDto, res: Response) {
    const payload = await this.verifyGoogleToken(dto.idToken);
    const email = payload.email.trim().toLowerCase();

    // 1. Tìm tài khoản trong hệ thống
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    if (!user) {
      throw new NotFoundException(
        'Tài khoản Google này chưa được đăng ký trong hệ thống. Vui lòng tạo tài khoản mới.',
      );
    }

    // 2. Phân tách loại tài khoản: Nếu đăng ký bằng mật khẩu thì từ chối Google login
    if (!user.passwordHash || !user.passwordHash.startsWith('GOOGLE_OAUTH:')) {
      throw new BadRequestException(
        'Email này đã được đăng ký bằng Mật khẩu thông thường. Vui lòng đăng nhập bằng Email & Mật khẩu thay vì Google.',
      );
    }

    // 3. Kiểm tra tài khoản bị khóa
    if (user.status === UserStatus.LOCKED) {
      throw new ForbiddenException(
        'Tài khoản của bạn hiện đang bị khóa bởi Quản trị viên. Vui lòng liên hệ hỗ trợ.',
      );
    }

    // 4. Cập nhật ảnh đại diện nếu có thay đổi từ Google
    if (payload.picture && (!user.avatarUrl || user.avatarUrl !== payload.picture)) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { avatarUrl: payload.picture },
      });
    }

    // 5. Cấp phát JWT HttpOnly Cookie
    const tokens = await this.generateAndSetTokens(user, res);

    return {
      message: 'Đăng nhập Google thành công!',
      user: {
        id: user.id.toString(),
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        status: user.status,
        avatarUrl: user.avatarUrl || payload.picture,
      },
      tokens,
    };
  }

  /**
   * LÀM MỚI PHIÊN ĐĂNG NHẬP (Refresh Token Rotation)
   */
  async refreshToken(refreshTokenRaw: string | undefined, res: Response) {
    if (!refreshTokenRaw) {
      throw new UnauthorizedException(
        'Không tìm thấy Refresh Token. Vui lòng đăng nhập lại.',
      );
    }

    // Thua cuộc đua làm mới đồng thời: request khác vừa xoay token này và đã đặt cookie mới
    // → không xóa cookie (tránh ghi đè cặp token mới hợp lệ của request thắng)
    let lostRotationRace = false;

    try {
      const decoded = this.jwtService.verify(refreshTokenRaw, {
        secret: this.getRefreshSecret(),
      });

      const userId = BigInt(decoded.sub);
      const user = await this.prisma.user.findUnique({
        where: { id: userId },
      });

      if (!user || user.status === UserStatus.LOCKED) {
        throw new UnauthorizedException('Phiên đăng nhập không hợp lệ.');
      }

      // Đối chiếu refresh token trong database (tra thẳng theo jti, không quét toàn bộ phiên)
      const matchedTokenRecord = await this.findActiveRefreshToken(
        userId,
        refreshTokenRaw,
        decoded?.jti,
      );

      if (!matchedTokenRecord) {
        throw new UnauthorizedException(
          'Refresh Token không hợp lệ hoặc đã bị thu hồi.',
        );
      }

      // Thu hồi token cũ (Refresh Token Rotation) — có điều kiện `revoked: false` để nguyên tử:
      // hai request dùng cùng một refresh token chỉ một request được cấp cặp token mới.
      const claimed = await this.prisma.refreshToken.updateMany({
        where: { id: matchedTokenRecord.id, revoked: false },
        data: { revoked: true },
      });
      if (claimed.count !== 1) {
        lostRotationRace = true;
        throw new UnauthorizedException('Refresh Token đã được sử dụng.');
      }

      // Tạo cặp token mới (giữ nguyên lựa chọn "Ghi nhớ đăng nhập" của lần đăng nhập)
      const tokens = await this.generateAndSetTokens(user, res, decoded?.rem !== false);

      return {
        message: 'Làm mới token thành công',
        user: {
          id: user.id.toString(),
          email: user.email,
          fullName: user.fullName,
          role: user.role,
        },
        tokens,
      };
    } catch {
      if (!lostRotationRace) this.clearAuthCookies(res);
      throw new UnauthorizedException(
        'Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.',
      );
    }
  }

  /**
   * ĐĂNG XUẤT HỆ THỐNG CHUYÊN NGHIỆP & BẢO MẬT (Enterprise Logout)
   * 1. Nhận diện danh tính: req.user, Access Token (kể cả đã hết hạn), hoặc Refresh Token
   * 2. Vô hiệu hóa Refresh Token trong Database (phiên hiện tại hoặc toàn bộ thiết bị)
   * 3. Xóa sạch HttpOnly Cookies trên trình duyệt (access_token & refresh_token)
   * 4. Dọn dẹp ngầm các token rác đã hết hạn
   * 5. Luôn trả về 200 OK an toàn, không bao giờ chặn người dùng đăng xuất
   */
  async logout(
    options: {
      userId?: string;
      refreshTokenRaw?: string;
      accessTokenRaw?: string;
      allDevices?: boolean;
    },
    res: Response,
  ) {
    let resolvedUserId: bigint | null = options.userId
      ? BigInt(options.userId)
      : null;
    const { allDevices = false, refreshTokenRaw, accessTokenRaw } = options;

    // 1. Nếu chưa có userId, cố gắng trích xuất từ Access Token (kể cả khi đã hết hạn)
    if (!resolvedUserId && accessTokenRaw) {
      try {
        const decoded = this.jwtService.verify(accessTokenRaw, {
          secret: this.getAccessSecret(),
          ignoreExpiration: true,
        });
        if (decoded?.sub) {
          resolvedUserId = BigInt(decoded.sub);
        }
      } catch {
        // Bỏ qua nếu token không đúng định dạng
      }
    }

    // 2. Nếu vẫn chưa có userId, cố gắng trích xuất từ Refresh Token
    if (!resolvedUserId && refreshTokenRaw) {
      try {
        const decoded = this.jwtService.verify(refreshTokenRaw, {
          secret: this.getRefreshSecret(),
          ignoreExpiration: true,
        });
        if (decoded?.sub) {
          resolvedUserId = BigInt(decoded.sub);
        }
      } catch {
        // Bỏ qua nếu refresh token không đúng định dạng
      }
    }

    // 2b. Thu hồi access token ngay (denylist tới khi token tự hết hạn): sau đăng xuất, token còn hạn
    //     bị copy ra ngoài cũng không gọi API / nối socket được nữa. Đăng xuất mọi thiết bị → vô hiệu
    //     mọi access token phát hành trước thời điểm này của người dùng.
    if (this.revocation) {
      try {
        if (accessTokenRaw) {
          const decoded = this.jwtService.decode<{ exp?: number } | null>(accessTokenRaw);
          await this.revocation.revokeAccessToken(accessTokenRaw, decoded?.exp);
        }
        if (allDevices && resolvedUserId) {
          await this.revocation.revokeAllBefore(resolvedUserId, this.getRefreshExpiry().ms);
        }
      } catch (err) {
        this.logger.warn(`[AuthService] Không ghi được thu hồi access token: ${(err as Error).message}`);
      }
    }

    // 3. Xử lý thu hồi Token trong Cơ sở dữ liệu (Database Token Revocation)
    let revokedCount = 0;
    if (resolvedUserId) {
      try {
        if (allDevices) {
          // Thu hồi TOÀN BỘ phiên của người dùng trên mọi thiết bị
          const result = await this.prisma.refreshToken.updateMany({
            where: {
              userId: resolvedUserId,
              revoked: false,
            },
            data: { revoked: true },
          });
          revokedCount = result.count;
          this.logger.log(
            `[AuthService] User ${resolvedUserId} đã đăng xuất khỏi TẤT CẢ thiết bị (Đã thu hồi ${revokedCount} phiên).`,
          );
        } else if (refreshTokenRaw) {
          // Thu hồi CHÍNH XÁC phiên đăng nhập hiện tại trên thiết bị này (tra thẳng theo jti)
          const tokenRecord = await this.findActiveRefreshToken(
            resolvedUserId,
            refreshTokenRaw,
            this.readRefreshJti(refreshTokenRaw),
          );
          if (tokenRecord) {
            await this.prisma.refreshToken.update({
              where: { id: tokenRecord.id },
              data: { revoked: true },
            });
            revokedCount = 1;
          }

          // Không khớp token nào (đã thu hồi / hết hạn): chỉ xóa cookie, KHÔNG thu hồi phiên khác
          // để tránh đăng xuất nhầm thiết bị khác của cùng người dùng.
          if (revokedCount === 0) {
            this.logger.log(
              `[AuthService] Logout của user ${resolvedUserId}: refresh token không khớp phiên nào đang hoạt động, chỉ xóa cookie.`,
            );
          }
        } else {
          // Không có refresh token: không thể xác định phiên cụ thể -> chỉ xóa cookie trên trình duyệt này
          this.logger.log(
            `[AuthService] Logout của user ${resolvedUserId} không kèm refresh token, chỉ xóa cookie.`,
          );
        }

        // Ngắt socket thông báo của người dùng: tab dùng chung cookie vừa xóa không nối lại được,
        // thiết bị khác còn phiên hợp lệ tự làm mới token rồi nối lại (BR-EDU-209)
        this.notifications?.disconnectUser(resolvedUserId);

        // Tự động dọn dẹp các token rác đã hết hạn hoặc đã thu hồi lâu ngày (Housekeeping ngầm)
        this.prisma.refreshToken
          .deleteMany({
            where: {
              userId: resolvedUserId,
              OR: [
                { expiresAt: { lt: new Date() } },
                {
                  revoked: true,
                  createdAt: {
                    lt: new Date(Date.now() - 30 * 24 * 60 * 60 * 1000),
                  },
                },
              ],
            },
          })
          .catch(() => {});
      } catch (err: any) {
        this.logger.warn(
          `[AuthService] Cảnh báo khi thu hồi token trong database: ${err.message}`,
        );
      }
    }

    // 4. Xóa sạch HttpOnly Cookies trên trình duyệt
    this.clearAuthCookies(res);

    return {
      success: true,
      message: allDevices
        ? 'Đã đăng xuất thành công khỏi tất cả các thiết bị.'
        : 'Đăng xuất thành công. Phiên làm việc đã được đóng an toàn.',
      data: {
        allDevices,
        revokedSessions: revokedCount,
      },
    };
  }

  // ==============================================================================
  // HELPER METHODS: Quản lý JWT Token và HttpOnly Cookie
  // ==============================================================================

  /**
   * Tìm bản ghi refresh token còn hiệu lực khớp với token thô.
   * Có `jti` (id bản ghi) → tra thẳng 1 bản ghi + 1 lần bcrypt.compare.
   * Token cũ chưa có `jti` → chỉ thử LEGACY_TOKEN_SCAN_LIMIT phiên mới nhất.
   */
  private async findActiveRefreshToken(userId: bigint, refreshTokenRaw: string, jti: unknown) {
    const now = new Date();
    if (typeof jti === 'string' && /^[1-9]\d*$/.test(jti)) {
      const record = await this.prisma.refreshToken.findUnique({ where: { id: BigInt(jti) } });
      if (!record || record.userId !== userId || record.revoked || record.expiresAt <= now) {
        return null;
      }
      return (await bcrypt.compare(refreshTokenRaw, record.tokenHash)) ? record : null;
    }

    const recent = await this.prisma.refreshToken.findMany({
      where: { userId, revoked: false, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      take: LEGACY_TOKEN_SCAN_LIMIT,
    });
    for (const record of recent) {
      if (await bcrypt.compare(refreshTokenRaw, record.tokenHash)) return record;
    }
    return null;
  }

  /** Đọc `jti` từ refresh token (bỏ qua hạn dùng — chỉ để định vị phiên khi đăng xuất) */
  private readRefreshJti(refreshTokenRaw: string): unknown {
    try {
      return this.jwtService.verify(refreshTokenRaw, {
        secret: this.getRefreshSecret(),
        ignoreExpiration: true,
      })?.jti;
    } catch {
      return undefined;
    }
  }

  /** Dọn phiên đã thu hồi / hết hạn và giữ tối đa MAX_ACTIVE_SESSIONS phiên mới nhất của người dùng */
  private async pruneRefreshTokens(userId: bigint) {
    await this.prisma.refreshToken.deleteMany({
      where: { userId, OR: [{ revoked: true }, { expiresAt: { lte: new Date() } }] },
    });
    const overflow = await this.prisma.refreshToken.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      skip: MAX_ACTIVE_SESSIONS,
      select: { id: true },
    });
    if (overflow.length) {
      await this.prisma.refreshToken.deleteMany({ where: { id: { in: overflow.map((t) => t.id) } } });
    }
  }

  /**
   * Cấp cặp token mới và đặt cookie.
   * `persistent = false` ("Ghi nhớ đăng nhập" bỏ chọn) → cookie phiên (không maxAge, đóng trình duyệt là hết);
   * lựa chọn được lưu trong claim `rem` của refresh token để các lần làm mới sau giữ nguyên.
   */
  private async generateAndSetTokens(user: any, res: Response, persistent = true) {
    const payload: TokenPayload = {
      sub: user.id.toString(),
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      iatMs: Date.now(),
    };

    // Thời hạn JWT, cookie và bản ghi DB đều tính từ cùng một giá trị env (XT-6)
    const accessExpiry = this.getAccessExpiry();
    const refreshExpiry = this.getRefreshExpiry();

    const accessToken = this.jwtService.sign(payload, {
      secret: this.getAccessSecret(),
      expiresIn: accessExpiry.expiresIn as any,
    });

    // Lưu Refresh Token vào Database để quản lý phiên.
    // Tạo bản ghi trước để lấy id làm `jti` → khi làm mới / đăng xuất tra thẳng đúng 1 bản ghi
    // thay vì so bcrypt lần lượt với mọi phiên của người dùng (chậm dần theo số lần đăng nhập).
    const expiresAt = new Date(Date.now() + refreshExpiry.ms);
    const sessionRecord = await this.prisma.refreshToken.create({
      data: { userId: user.id, tokenHash: '', expiresAt },
      select: { id: true },
    });

    const refreshToken = this.jwtService.sign(
      {
        sub: user.id.toString(),
        jti: sessionRecord.id.toString(),
        ...(!persistent && { rem: false }),
      },
      {
        secret: this.getRefreshSecret(),
        expiresIn: refreshExpiry.expiresIn as any,
      },
    );

    await this.prisma.refreshToken.update({
      where: { id: sessionRecord.id },
      data: { tokenHash: await bcrypt.hash(refreshToken, 10) },
    });
    await this.pruneRefreshTokens(BigInt(user.id));

    // Thiết lập Cookie bảo mật chuẩn HttpOnly chống tấn công XSS
    res.cookie('auth_token', accessToken, {
      ...this.baseCookieOptions(),
      // Access token ngắn hạn theo chuẩn OWASP; không ghi nhớ → cookie phiên
      ...(persistent && { maxAge: accessExpiry.ms }),
    });

    res.cookie('refresh_token', refreshToken, {
      ...this.baseCookieOptions(),
      // Refresh token dài hạn; không ghi nhớ → cookie phiên
      ...(persistent && { maxAge: refreshExpiry.ms }),
    });

    // Token chỉ nằm trong HttpOnly cookie; client không lưu token vào localStorage / cookie JS.
    return {
      expiresIn: Math.floor(accessExpiry.ms / 1000),
    };
  }

  /** Thuộc tính cookie dùng chung (HttpOnly, Secure/SameSite theo môi trường, Domain tùy chọn) */
  private baseCookieOptions() {
    return {
      httpOnly: true,
      secure: this.isProduction,
      sameSite: (this.isProduction ? 'none' : 'lax') as 'none' | 'lax',
      path: '/',
      ...(this.cookieDomain && { domain: this.cookieDomain }),
    };
  }

  private clearAuthCookies(res: Response) {
    const cookieOptions = {
      ...this.baseCookieOptions(),
      maxAge: 0,
      expires: new Date(0),
    };

    res.clearCookie('auth_token', cookieOptions);
    res.clearCookie('access_token', cookieOptions); // Xóa sạch nếu còn sót từ phiên cũ
    res.clearCookie('refresh_token', cookieOptions);
  }
}
