import {
  Injectable,
  ConflictException,
  BadRequestException,
  UnauthorizedException,
  ForbiddenException,
  NotFoundException,
  HttpException,
  HttpStatus,
  Logger,
  Optional,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { NotificationService } from '../notification/notification.service.js';
import { TokenRevocationService } from '../../common/redis/token-revocation.service.js';
import { CacheService } from '../../common/redis/cache.service.js';
import { AuditAction, AuditLogService } from '../../common/audit/audit-log.service.js';
import { invalidateUserStateCache } from '../../common/guards/jwt-auth.guard.js';
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { PrismaService } from '../../database/prisma.service.js';
import { MailService } from '../mail/mail.service.js';
import { AccountNoticeService } from '../mail/account-notice.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { VerifyOtpDto } from './dto/verify-otp.dto.js';
import { ForgotPasswordDto, ResetPasswordDto } from './dto/forgot-password.dto.js';
import { ResendOtpDto } from './dto/resend-otp.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { GoogleLoginDto } from './dto/google-login.dto.js';
import { GoogleRegisterDto } from './dto/google-register.dto.js';
import { OAuth2Client } from 'google-auth-library';
import { UserRole, UserStatus, OtpType } from '../../generated/prisma/enums.js';
import { LoginAttemptService } from './login-attempt.service.js';
import {
  PASSWORD_HASH_ROUNDS,
  isTeacherSignupAllowed,
  parseTeacherSignupDomains,
  roleLabel,
} from './password-policy.js';

export interface TokenPayload {
  sub: string;
  email: string;
  fullName: string;
  role: UserRole;
  /** Thời điểm phát hành (mili-giây) — `iat` chỉ tới giây, không đủ để so với mốc "đăng xuất mọi thiết bị" */
  iatMs?: number;
  /** Phải đổi mật khẩu trước khi dùng hệ thống (CS-41/CS-48) — để giao diện điều hướng; máy chủ vẫn tự kiểm theo DB */
  mcp?: boolean;
}

const DEFAULT_ACCESS_EXPIRES_IN = '15m';

/** Hash bcrypt (cost 10) của một chuỗi ngẫu nhiên — chỉ dùng để cân bằng thời gian khi email không tồn tại */
const DUMMY_PASSWORD_HASH = '$2b$10$CwTycUXWue0Thq9StjUM0uJ8.ZQ9nOq5qGEZ2u5Yc4mWzv8ARzZ1a';
const DEFAULT_REFRESH_EXPIRES_IN = '7d';
/** Số phiên đăng nhập (dòng phiên còn hiệu lực) tối đa của một người dùng; phiên cũ nhất bị thu hồi */
const MAX_ACTIVE_SESSIONS = 10;
/** Refresh token phát ra trước khi có `jti`: chỉ thử với vài phiên gần nhất (tránh quét bcrypt toàn bộ) */
const LEGACY_TOKEN_SCAN_LIMIT = 5;
/** Tuổi tối đa của một dòng phiên (CS-44): dùng đều đặn cũng phải đăng nhập lại sau 30 ngày */
export const MAX_SESSION_FAMILY_AGE_MS = 30 * 24 * 60 * 60_000;
/**
 * Token vừa bị xoay vòng trong khoảng này mà dòng phiên vẫn còn token con hợp lệ → coi là hai request làm mới
 * đồng thời của cùng người dùng (hai tab, proxy + trình duyệt), không phải token bị đánh cắp.
 */
const ROTATION_GRACE_MS = 15_000;
/** Thời gian chờ giữa hai lần gửi mã OTP */
const OTP_COOLDOWN_MS = 60_000;
/** Mỗi email chỉ nhận tối đa 1 email "có người đăng ký bằng email của bạn" trong khoảng này */
const REGISTER_NOTICE_INTERVAL_MS = 10 * 60_000;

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

/** Thông tin người dùng trả về cho giao diện sau đăng nhập / đăng ký */
function publicUser(user: {
  id: bigint;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  avatarUrl?: string | null;
  mustChangePassword?: boolean;
}) {
  return {
    id: user.id.toString(),
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    status: user.status,
    avatarUrl: user.avatarUrl ?? null,
    mustChangePassword: user.mustChangePassword === true,
  };
}

/** Thông báo cho tài khoản bị khóa, kèm lý do quản trị viên ghi (CS-48) */
export function lockedAccountMessage(lockReason?: string | null): string {
  const reason = lockReason?.trim().replace(/[.。\s]+$/u, '');
  return reason
    ? `Tài khoản của bạn đã bị Quản trị viên khóa. Lý do: ${reason}. Vui lòng liên hệ quản trị viên nếu cần hỗ trợ.`
    : 'Tài khoản của bạn hiện đang bị khóa bởi Quản trị viên. Vui lòng liên hệ hỗ trợ.';
}

interface SessionFamily {
  familyId: string;
  familyCreatedAt: Date;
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
    @Optional() private readonly audit?: AuditLogService,
    @Optional() private readonly loginAttempts?: LoginAttemptService,
    @Optional() private readonly notices?: AccountNoticeService,
    @Optional() private readonly cache?: CacheService,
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
   * CS-43: tự đăng ký mặc định là Học viên; vai trò Giáo viên chỉ cho email thuộc TEACHER_SIGNUP_DOMAINS.
   * Biến trống → không giới hạn (giữ luồng demo). Giáo viên ngoài danh sách do quản trị viên tạo / đổi vai trò.
   */
  private assertSelfRegisterRole(email: string, role: UserRole) {
    if (role !== UserRole.TEACHER) return;
    const domains = parseTeacherSignupDomains(this.configService.get<string>('TEACHER_SIGNUP_DOMAINS'));
    if (!isTeacherSignupAllowed(email, domains)) {
      throw new ForbiddenException(
        `Chỉ email thuộc tên miền ${domains.map((d) => `@${d}`).join(', ')} mới tự đăng ký được vai trò Giáo viên. ` +
          'Vui lòng đăng ký vai trò Học viên hoặc liên hệ quản trị viên để được cấp quyền Giáo viên.',
      );
    }
  }

  private registerResponse(email: string) {
    return {
      message: 'Mã xác thực OTP đã được gửi đến email của bạn.',
      email,
      cooldownSeconds: OTP_COOLDOWN_MS / 1000,
      expiresInSeconds: 300,
    };
  }

  /**
   * CS-45: email đã có tài khoản → trả CÙNG phản hồi "đã gửi mã" như email mới (không cho dò email nào đã đăng ký)
   * và gửi email báo cho chủ tài khoản. Có cùng thời gian chờ 60 giây và cùng lượt bcrypt như nhánh gửi mã thật.
   */
  private async respondToExistingAccount(
    user: { email: string; fullName: string },
    password: string | null,
  ) {
    const now = Date.now();
    const cooldownKey = `register-cooldown:${user.email}`;
    const lastAt = await this.cache?.get<number>(cooldownKey);
    if (lastAt && now - lastAt < OTP_COOLDOWN_MS) {
      const remainingSec = Math.ceil((OTP_COOLDOWN_MS - (now - lastAt)) / 1000);
      throw new BadRequestException(`Vui lòng đợi ${remainingSec} giây trước khi yêu cầu gửi lại mã xác thực.`);
    }
    await this.cache?.set(cooldownKey, now, OTP_COOLDOWN_MS);

    // Cân bằng thời gian với nhánh thật (băm OTP + băm mật khẩu)
    await bcrypt.hash('000000', PASSWORD_HASH_ROUNDS);
    if (password !== null) await bcrypt.hash(password, PASSWORD_HASH_ROUNDS);

    const noticeKey = `register-notice:${user.email}`;
    if (!(await this.cache?.get<number>(noticeKey))) {
      await this.cache?.set(noticeKey, now, REGISTER_NOTICE_INTERVAL_MS);
      this.notices?.notifyRegistrationAttempt(user);
    }
    return this.registerResponse(user.email);
  }

  /**
   * Tạo OTP mới rồi gửi email. Chỉ vô hiệu mã cũ SAU khi gửi thành công; gửi lỗi thì xóa mã vừa tạo
   * để người dùng không bị chặn 60 giây vì một mã họ không hề nhận được (CS-49).
   */
  private async issueOtp(params: {
    email: string;
    type: OtpType;
    payload?: string | null;
    send: (otp: string) => Promise<unknown>;
  }) {
    const now = new Date();
    const otp = crypto.randomInt(100000, 1000000).toString();
    const created = await this.prisma.otp.create({
      data: {
        email: params.email,
        type: params.type,
        otpHash: await bcrypt.hash(otp, PASSWORD_HASH_ROUNDS),
        attempts: 0,
        maxAttempts: 5,
        expiresAt: new Date(now.getTime() + 5 * 60 * 1000),
        payload: params.payload ?? null,
      },
      select: { id: true },
    });
    try {
      await params.send(otp);
    } catch (err) {
      await this.prisma.otp.deleteMany({ where: { id: created.id } }).catch(() => undefined);
      throw err;
    }
    await this.prisma.otp.updateMany({
      where: { email: params.email, type: params.type, consumedAt: null, id: { not: created.id } },
      data: { consumedAt: now },
    });
  }

  /**
   * BƯỚC 1 ĐĂNG KÝ: Tiếp nhận thông tin, tạo mã OTP và gửi qua Email
   */
  async register(dto: RegisterDto) {
    const email = dto.email.trim().toLowerCase();
    const role = dto.role ?? UserRole.STUDENT;
    this.assertSelfRegisterRole(email, role);

    // 1. Email đã có tài khoản → phản hồi giống hệt nhánh email mới (CS-45)
    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });
    if (existingUser) {
      return this.respondToExistingAccount(existingUser, dto.password);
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
      if (diffMs < OTP_COOLDOWN_MS) {
        const remainingSec = Math.ceil((OTP_COOLDOWN_MS - diffMs) / 1000);
        throw new BadRequestException(
          `Vui lòng đợi ${remainingSec} giây trước khi yêu cầu gửi lại mã xác thực.`,
        );
      }
    }

    // 3. Băm mật khẩu ngay (không lưu mật khẩu thô trong payload OTP)
    const passwordHash = await bcrypt.hash(dto.password, PASSWORD_HASH_ROUNDS);
    const payload = JSON.stringify({ fullName: dto.fullName, email, passwordHash, role });

    // 4. Tạo OTP + gửi email (không lưu plain text OTP, không log mã)
    await this.issueOtp({
      email,
      type: OtpType.REGISTER_VERIFY,
      payload,
      send: (otp) =>
        this.mailService.sendOtpEmail({
          to: email,
          fullName: dto.fullName,
          otp,
          roleName: roleLabel(role),
          expiresInMinutes: 5,
          type: OtpType.REGISTER_VERIFY,
        }),
    });

    return this.registerResponse(email);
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
   * Luôn trả cùng một thông báo dù email có tồn tại hay không (không cho dò email nào có tài khoản).
   * Tài khoản Google chưa có mật khẩu cũng dùng được luồng này để đặt mật khẩu đầu tiên (CS-46).
   */
  async forgotPassword(dto: ForgotPasswordDto) {
    const email = dto.email.trim().toLowerCase();
    const genericResponse = {
      message:
        'Nếu email này có tài khoản EduHub, mã đặt lại mật khẩu đã được gửi tới hộp thư của bạn.',
      email,
      cooldownSeconds: OTP_COOLDOWN_MS / 1000,
      expiresInSeconds: 300,
    };

    // Nhánh "không gửi" vẫn chạy một lượt bcrypt như nhánh gửi thật: nếu trả về ngay thì thời gian phản hồi
    // ngắn hơn hẳn → dò được email nào có tài khoản dù thông báo giống nhau (cùng lý do với login).
    const respondWithoutSending = async () => {
      await bcrypt.hash('000000', PASSWORD_HASH_ROUNDS);
      return genericResponse;
    };

    const user = await this.prisma.user.findUnique({ where: { email } });
    if (!user || user.status === UserStatus.LOCKED) {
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
        now.getTime() - latestOtp.createdAt.getTime() < OTP_COOLDOWN_MS)
    ) {
      return respondWithoutSending();
    }

    // Gửi email ở nền, KHÔNG chờ và không để lỗi gửi lọt ra response: chờ nhà cung cấp email (hàng trăm ms)
    // hoặc trả lỗi "hệ thống email chưa sẵn sàng" chỉ xảy ra với email CÓ tài khoản → lộ email đã đăng ký.
    // Gửi lỗi → issueOtp xóa mã vừa tạo nên người dùng yêu cầu lại được ngay (CS-49).
    void this.issueOtp({
      email,
      type: OtpType.PASSWORD_RESET,
      send: (otp) =>
        this.mailService.sendOtpEmail({
          to: email,
          fullName: user.fullName,
          otp,
          roleName: '',
          expiresInMinutes: 5,
          type: OtpType.PASSWORD_RESET,
        }),
    }).catch((err: unknown) => {
      this.logger.error(`[AuthService] Không gửi được email đặt lại mật khẩu: ${(err as Error)?.message}`);
    });
    await bcrypt.hash('000000', PASSWORD_HASH_ROUNDS);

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
    if (!user || user.status === UserStatus.LOCKED) {
      throw invalid();
    }
    if (user.passwordHash && (await bcrypt.compare(dto.newPassword, user.passwordHash))) {
      throw new BadRequestException('Mật khẩu mới không được trùng với mật khẩu hiện tại');
    }

    const newHash = await bcrypt.hash(dto.newPassword, PASSWORD_HASH_ROUNDS);
    await this.prisma.$transaction(async (tx) => {
      // Khóa chống dùng lại: hai request cùng một mã chỉ một request đổi được mật khẩu
      const consumed = await tx.otp.updateMany({
        where: { id: otpRecord.id, consumedAt: null },
        data: { consumedAt: now },
      });
      if (consumed.count === 0) throw invalid();
      await tx.user.update({
        where: { id: user.id },
        data: { passwordHash: newHash, mustChangePassword: false },
      });
      await tx.refreshToken.updateMany({
        where: { userId: user.id, revoked: false },
        data: { revoked: true, revokedAt: now },
      });
      await this.audit?.recordIn(tx, {
        actorId: user.id,
        action: AuditAction.PASSWORD_RESET,
        entityType: 'User',
        entityId: user.id,
        after: { method: 'EMAIL_OTP', firstPassword: !user.passwordHash },
      });
    });

    await this.revocation?.revokeAllBefore(user.id, this.getRefreshExpiry().ms);
    invalidateUserStateCache(user.id);
    this.notifications?.disconnectUser(user.id);
    await this.loginAttempts?.reset(email);
    this.notices?.notifyPasswordReset(user, now);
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
      // Thông báo chung: email đã có tài khoản cũng nhận "đã gửi mã" (CS-45) nên không nói "chưa có yêu cầu"
      throw new BadRequestException(
        'Mã xác thực không hợp lệ hoặc đã hết hạn. Vui lòng yêu cầu gửi lại mã mới.',
      );
    }

    await this.checkOtpCode(otpRecord, dto.otp, now);

    // 5. Giải mã payload và tạo tài khoản chính thức
    const payload = JSON.parse(otpRecord.payload);

    // Chỉ chấp nhận vai trò tự đăng ký (phòng payload OTP cũ chứa ADMIN); chính sách tên miền kiểm lại lần nữa
    const role: UserRole =
      payload.role === UserRole.TEACHER ? UserRole.TEACHER : UserRole.STUDENT;
    this.assertSelfRegisterRole(email, role);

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
      user: publicUser(newUser),
      tokens,
    };
  }

  /**
   * GỬI LẠI MÃ OTP (Resend OTP)
   */
  async resendOtp(dto: ResendOtpDto) {
    const email = dto.email.trim().toLowerCase();
    const now = new Date();
    const response = {
      message: 'Đã gửi mã OTP mới đến email của bạn.',
      cooldownSeconds: OTP_COOLDOWN_MS / 1000,
      expiresInSeconds: 300,
    };

    const existingUser = await this.prisma.user.findUnique({
      where: { email },
    });
    if (existingUser) {
      // CS-45: không báo "email đã hoàn tất đăng ký" (lộ email có tài khoản)
      await this.respondToExistingAccount(existingUser, null);
      return response;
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
    if (diffMs < OTP_COOLDOWN_MS) {
      const remainingSec = Math.ceil((OTP_COOLDOWN_MS - diffMs) / 1000);
      throw new BadRequestException(
        `Vui lòng đợi ${remainingSec} giây trước khi gửi lại mã OTP mới.`,
      );
    }

    const payload = JSON.parse(latestOtp.payload);
    await this.issueOtp({
      email,
      type: OtpType.REGISTER_VERIFY,
      payload: latestOtp.payload,
      send: (otp) =>
        this.mailService.sendOtpEmail({
          to: email,
          fullName: payload.fullName,
          otp,
          roleName: roleLabel(payload.role === UserRole.TEACHER ? UserRole.TEACHER : UserRole.STUDENT),
          expiresInMinutes: 5,
          type: OtpType.REGISTER_VERIFY,
        }),
    });

    return response;
  }

  /** Lỗi 429 "tạm khóa đăng nhập" kèm số giây chờ (http-client đọc errors.retryAfterSeconds) */
  private loginLockedError(lockedUntil: number): HttpException {
    const seconds = Math.max(1, Math.ceil((lockedUntil - Date.now()) / 1000));
    const minutes = Math.ceil(seconds / 60);
    return new HttpException(
      {
        message:
          `Bạn đã đăng nhập sai quá nhiều lần. Đăng nhập bằng email này tạm bị khóa ${minutes} phút. ` +
          'Hãy thử lại sau hoặc dùng "Quên mật khẩu".',
        errors: { retryAfterSeconds: seconds },
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }

  /** Ghi nhận một lần đăng nhập sai: tăng bộ đếm theo email + ghi nhật ký; ném 429 nếu vừa chạm ngưỡng khóa */
  private async recordLoginFailure(email: string, user: { id: bigint } | null, reason: string) {
    const result = await this.loginAttempts?.recordFailure(email);
    await this.audit?.record({
      actorId: null,
      action: AuditAction.LOGIN_FAILED,
      entityType: 'User',
      entityId: user?.id ?? 0n,
      after: { email, reason },
    });
    if (result?.lockedNow) {
      await this.audit?.record({
        actorId: null,
        action: AuditAction.LOGIN_LOCKED_OUT,
        entityType: 'User',
        entityId: user?.id ?? 0n,
        after: { email, lockedUntil: new Date(result.lockedUntil).toISOString() },
      });
      throw this.loginLockedError(result.lockedUntil);
    }
  }

  /**
   * ĐĂNG NHẬP (Login & cấp Access/Refresh Token vào HttpOnly Cookie)
   */
  async login(dto: LoginDto, res: Response) {
    const email = dto.email.trim().toLowerCase();

    // 0. Email đang bị khóa tạm do sai nhiều lần (CS-42) — áp dụng cả email không tồn tại để không lộ thông tin
    const lockedUntil = await this.loginAttempts?.lockedUntil(email);
    if (lockedUntil) throw this.loginLockedError(lockedUntil);

    // 1. Tìm tài khoản
    const user = await this.prisma.user.findUnique({
      where: { email },
    });

    // 2. Kiểm tra mật khẩu. Không có tài khoản / tài khoản chỉ đăng nhập Google (chưa đặt mật khẩu) vẫn chạy
    //    bcrypt với hash giả và trả CÙNG một thông báo (CS-45): không dò được email nào đã đăng ký, bằng cách nào.
    const isPasswordValid = await bcrypt.compare(dto.password, user?.passwordHash ?? DUMMY_PASSWORD_HASH);
    if (!user || !user.passwordHash || !isPasswordValid) {
      await this.recordLoginFailure(
        email,
        user,
        !user ? 'UNKNOWN_EMAIL' : !user.passwordHash ? 'NO_PASSWORD' : 'WRONG_PASSWORD',
      );
      throw new UnauthorizedException('Email hoặc mật khẩu không chính xác.');
    }

    await this.loginAttempts?.reset(email);

    // 3. Kiểm tra trạng thái tài khoản (BR-EDU-206) — chỉ sau khi mật khẩu đúng mới cho biết lý do khóa
    if (user.status === UserStatus.LOCKED) {
      await this.audit?.record({
        actorId: user.id,
        action: AuditAction.LOGIN_FAILED,
        entityType: 'User',
        entityId: user.id,
        after: { email, reason: 'ACCOUNT_LOCKED' },
      });
      throw new ForbiddenException(lockedAccountMessage(user.lockReason));
    }

    // 4. Tạo token và lưu vào HttpOnly Cookie (bỏ "Ghi nhớ đăng nhập" → cookie phiên)
    const tokens = await this.generateAndSetTokens(user, res, dto.rememberMe !== false);
    await this.audit?.record({
      actorId: user.id,
      action: AuditAction.LOGIN_SUCCEEDED,
      entityType: 'User',
      entityId: user.id,
      after: { method: 'PASSWORD' },
    });

    return {
      message: 'Đăng nhập thành công!',
      user: publicUser(user),
      tokens,
    };
  }

  /**
   * Xác thực Google Token (Hỗ trợ cả ID Token và Access Token).
   * Cả hai nhánh đều bắt buộc kiểm tra `aud` khớp GOOGLE_CLIENT_ID của hệ thống:
   * token do ứng dụng Google khác cấp cho nạn nhân không thể dùng để đăng nhập thay.
   */
  private async verifyGoogleToken(token: string): Promise<{
    sub: string;
    email: string;
    name: string;
    picture: string | null;
    /** Google xác nhận chủ tài khoản sở hữu email này — điều kiện để liên kết với tài khoản có sẵn (CS-46) */
    emailVerified: boolean;
  }> {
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
        if (payload && payload.sub && payload.email && payload.email_verified) {
          return {
            sub: payload.sub,
            email: payload.email,
            name: payload.name || payload.email.split('@')[0],
            picture: payload.picture || null,
            emailVerified: true,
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
            if (typeof info.sub === 'string' && info.sub && info.email) {
              return {
                sub: info.sub as string,
                email: info.email as string,
                name: (info.name as string) || (info.email as string).split('@')[0],
                picture: (info.picture as string) || null,
                emailVerified: info.email_verified === true || info.email_verified === 'true',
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
    const role = dto.role ?? UserRole.STUDENT;

    if (!payload.emailVerified) {
      throw new BadRequestException(
        'Google chưa xác minh địa chỉ email này nên không thể dùng để đăng ký. Vui lòng xác minh email trong tài khoản Google hoặc đăng ký bằng email và mật khẩu.',
      );
    }
    this.assertSelfRegisterRole(email, role);

    // 1. Đã có tài khoản (cùng mã Google hoặc cùng email) → một thông báo chung, hướng sang đăng nhập Google:
    //    đăng nhập Google tự liên kết với tài khoản email có sẵn khi email đã được Google xác minh (CS-46)
    const existingUser = await this.prisma.user.findFirst({
      where: { OR: [{ googleSub: payload.sub }, { email }] },
      select: { id: true },
    });
    if (existingUser) {
      throw new ConflictException(
        'Email hoặc tài khoản Google này đã có tài khoản EduHub. Vui lòng dùng "Đăng nhập với Google".',
      );
    }

    // 2. Tạo tài khoản Google mới: không có mật khẩu (passwordHash = null), so khớp về sau bằng googleSub
    let newUser;
    try {
      newUser = await this.prisma.user.create({
        data: {
          email,
          fullName: payload.name,
          passwordHash: null,
          googleSub: payload.sub,
          avatarUrl: payload.picture,
          role,
          status: UserStatus.ACTIVE,
        },
      });
    } catch (error) {
      // Bấm đăng ký 2 lần / 2 tab cùng lúc: request sau đụng unique email → 409 thay vì 500
      if ((error as { code?: string })?.code === 'P2002') {
        throw new ConflictException(
          'Email hoặc tài khoản Google này đã có tài khoản EduHub. Vui lòng dùng "Đăng nhập với Google".',
        );
      }
      throw error;
    }

    // 3. Cấp phát JWT HttpOnly Cookie
    const tokens = await this.generateAndSetTokens(newUser, res);

    return {
      message: 'Đăng ký tài khoản Google thành công!',
      user: publicUser(newUser),
      tokens,
    };
  }

  /**
   * ĐĂNG NHẬP QUA GOOGLE OAUTH — so khớp theo mã định danh Google (`sub`), không theo email (CS-46).
   * Chưa có tài khoản nào mang `sub` này nhưng có tài khoản cùng email chưa liên kết Google → liên kết,
   * CHỈ KHI Google xác nhận email đã được xác minh (tránh chiếm tài khoản bằng một Google account khai email giả).
   */
  async googleLogin(dto: GoogleLoginDto, res: Response) {
    const payload = await this.verifyGoogleToken(dto.idToken);
    const email = payload.email.trim().toLowerCase();

    let user = await this.prisma.user.findUnique({ where: { googleSub: payload.sub } });
    let linked = false;

    if (!user) {
      const byEmail = await this.prisma.user.findUnique({ where: { email } });
      if (!byEmail) {
        throw new NotFoundException(
          'Tài khoản Google này chưa được đăng ký trong hệ thống. Vui lòng tạo tài khoản mới.',
        );
      }
      if (byEmail.googleSub) {
        throw new BadRequestException(
          'Email này đã được liên kết với một tài khoản Google khác. Vui lòng đăng nhập bằng đúng tài khoản Google đó hoặc bằng email và mật khẩu.',
        );
      }
      if (!payload.emailVerified) {
        throw new BadRequestException(
          'Google chưa xác minh địa chỉ email này nên không thể liên kết với tài khoản EduHub. Vui lòng đăng nhập bằng email và mật khẩu.',
        );
      }
      if (byEmail.status === UserStatus.LOCKED) {
        throw new ForbiddenException(lockedAccountMessage(byEmail.lockReason));
      }
      // Liên kết có điều kiện googleSub = null: hai request đồng thời chỉ một request liên kết được
      const result = await this.prisma.user.updateMany({
        where: { id: byEmail.id, googleSub: null },
        data: { googleSub: payload.sub },
      });
      if (result.count !== 1) {
        throw new ConflictException('Tài khoản vừa được liên kết với Google. Vui lòng thử đăng nhập lại.');
      }
      user = { ...byEmail, googleSub: payload.sub };
      linked = true;
    }

    // Kiểm tra tài khoản bị khóa
    if (user.status === UserStatus.LOCKED) {
      throw new ForbiddenException(lockedAccountMessage(user.lockReason));
    }

    // Đồng bộ ảnh đại diện từ Google chỉ khi chưa có ảnh hoặc ảnh hiện tại cũng là ảnh Google
    // (không ghi đè ảnh người dùng tự tải lên)
    const isGooglePicture = !user.avatarUrl || /googleusercontent\.com/i.test(user.avatarUrl);
    if (payload.picture && isGooglePicture && user.avatarUrl !== payload.picture) {
      await this.prisma.user.update({
        where: { id: user.id },
        data: { avatarUrl: payload.picture },
      });
      user = { ...user, avatarUrl: payload.picture };
    }

    const tokens = await this.generateAndSetTokens(user, res);
    await this.audit?.record({
      actorId: user.id,
      action: AuditAction.LOGIN_SUCCEEDED,
      entityType: 'User',
      entityId: user.id,
      after: { method: 'GOOGLE', ...(linked && { linkedGoogle: true }) },
    });

    return {
      message: linked ? 'Đã liên kết tài khoản Google và đăng nhập thành công!' : 'Đăng nhập Google thành công!',
      user: publicUser(user),
      tokens,
    };
  }

  /**
   * LÀM MỚI PHIÊN ĐĂNG NHẬP (Refresh Token Rotation theo dòng phiên — CS-44)
   * - Mỗi lần đăng nhập mở một dòng phiên (familyId); mỗi lần làm mới sinh token con cùng dòng, token cũ bị thu hồi
   *   nhưng GIỮ LẠI (revokedAt) để nhận ra khi nó bị dùng lại.
   * - Token đã bị xoay vòng mà còn bị đem dùng lại (ngoài khoảng chạy song song vài giây) = dấu hiệu token bị lộ
   *   → thu hồi cả dòng phiên, vô hiệu access token đang lưu hành và ghi nhật ký REFRESH_TOKEN_REUSED.
   * - Dòng phiên sống tối đa 30 ngày kể từ lần đăng nhập, dù được làm mới đều.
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

      // Đối chiếu refresh token trong database (tra thẳng theo jti, kể cả bản ghi đã thu hồi)
      const record = await this.findRefreshRecord(userId, refreshTokenRaw, decoded?.jti);
      if (!record) {
        throw new UnauthorizedException('Refresh Token không hợp lệ hoặc đã bị thu hồi.');
      }

      const now = new Date();
      if (record.revoked) {
        if (await this.isConcurrentRotation(record, now)) {
          lostRotationRace = true;
        } else if (await this.wasRotated(record)) {
          await this.handleRefreshTokenReuse(user.id, record);
        }
        throw new UnauthorizedException('Refresh Token đã được sử dụng.');
      }
      if (record.expiresAt <= now) {
        throw new UnauthorizedException('Refresh Token đã hết hạn.');
      }

      const family: SessionFamily = {
        familyId: record.familyId ?? crypto.randomUUID(),
        familyCreatedAt: record.familyCreatedAt ?? record.createdAt ?? now,
      };
      if (now.getTime() - family.familyCreatedAt.getTime() >= MAX_SESSION_FAMILY_AGE_MS) {
        await this.prisma.refreshToken.updateMany({
          where: { id: record.id, revoked: false },
          data: { revoked: true, revokedAt: now },
        });
        throw new UnauthorizedException('Phiên đăng nhập đã quá 30 ngày. Vui lòng đăng nhập lại.');
      }

      // Thu hồi token cũ (Refresh Token Rotation) — có điều kiện `revoked: false` để nguyên tử:
      // hai request dùng cùng một refresh token chỉ một request được cấp cặp token mới.
      const claimed = await this.prisma.refreshToken.updateMany({
        where: { id: record.id, revoked: false },
        data: { revoked: true, revokedAt: now },
      });
      if (claimed.count !== 1) {
        lostRotationRace = true;
        throw new UnauthorizedException('Refresh Token đã được sử dụng.');
      }

      // Tạo cặp token mới cùng dòng phiên (giữ nguyên lựa chọn "Ghi nhớ đăng nhập" của lần đăng nhập)
      const tokens = await this.generateAndSetTokens(user, res, decoded?.rem !== false, family);

      return {
        message: 'Làm mới token thành công',
        user: {
          id: user.id.toString(),
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          mustChangePassword: user.mustChangePassword === true,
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

  /** Token đã bị xoay vòng (có token con trong cùng dòng phiên) — phân biệt với token bị thu hồi do đăng xuất / khóa */
  private async wasRotated(record: { id: bigint; familyId: string | null }): Promise<boolean> {
    if (!record.familyId) return false;
    const child = await this.prisma.refreshToken.findFirst({
      where: { familyId: record.familyId, id: { gt: record.id } },
      select: { id: true },
    });
    return !!child;
  }

  /** Hai request làm mới gần như cùng lúc: token vừa xoay vòng vài giây trước và dòng phiên còn token con hợp lệ */
  private async isConcurrentRotation(
    record: { familyId: string | null; revokedAt: Date | null },
    now: Date,
  ): Promise<boolean> {
    if (!record.familyId || !record.revokedAt) return false;
    if (now.getTime() - record.revokedAt.getTime() > ROTATION_GRACE_MS) return false;
    const active = await this.prisma.refreshToken.findFirst({
      where: { familyId: record.familyId, revoked: false, expiresAt: { gt: now } },
      select: { id: true },
    });
    return !!active;
  }

  /** Token đã xoay vòng bị dùng lại → thu hồi cả dòng phiên + access token đang lưu hành, ghi nhật ký */
  private async handleRefreshTokenReuse(
    userId: bigint,
    record: { id: bigint; familyId: string | null },
  ) {
    const now = new Date();
    if (record.familyId) {
      await this.prisma.refreshToken.updateMany({
        where: { familyId: record.familyId, revoked: false },
        data: { revoked: true, revokedAt: now },
      });
    }
    // Không biết access token nào thuộc dòng phiên bị lộ → vô hiệu mọi access token đã phát của người dùng;
    // các thiết bị hợp lệ còn refresh token của dòng phiên riêng nên tự làm mới, không bị đăng xuất.
    await this.revocation?.revokeAllBefore(userId, this.getRefreshExpiry().ms);
    this.notifications?.disconnectUser(userId);
    await this.audit?.record({
      actorId: null,
      action: AuditAction.REFRESH_TOKEN_REUSED,
      entityType: 'User',
      entityId: userId,
      after: { familyId: record.familyId, tokenId: record.id.toString() },
    });
    this.logger.warn(
      `[AuthService] Phát hiện refresh token đã xoay vòng bị dùng lại (user ${userId}, dòng phiên ${record.familyId}); đã thu hồi cả dòng phiên.`,
    );
  }

  /** Xác thực chặt (chưa hết hạn, chưa thu hồi) access token hoặc refresh token → id người dùng, hoặc null */
  private async resolveVerifiedUserId(accessTokenRaw?: string, refreshTokenRaw?: string): Promise<bigint | null> {
    if (accessTokenRaw) {
      try {
        const decoded = this.jwtService.verify(accessTokenRaw, { secret: this.getAccessSecret() });
        if (decoded?.sub && !(await this.revocation?.isRevoked(accessTokenRaw, decoded))) {
          return BigInt(decoded.sub);
        }
      } catch {
        // hết hạn / sai chữ ký → thử refresh token
      }
    }
    if (refreshTokenRaw) {
      try {
        const decoded = this.jwtService.verify(refreshTokenRaw, { secret: this.getRefreshSecret() });
        const userId = BigInt(decoded.sub);
        if (await this.findActiveRefreshToken(userId, refreshTokenRaw, decoded?.jti)) return userId;
      } catch {
        // không hợp lệ
      }
    }
    return null;
  }

  /**
   * ĐĂNG XUẤT HỆ THỐNG CHUYÊN NGHIỆP & BẢO MẬT (Enterprise Logout)
   * 1. Nhận diện danh tính: Access Token (kể cả đã hết hạn), hoặc Refresh Token
   * 2. Vô hiệu hóa dòng phiên hiện tại trong Database (hoặc toàn bộ thiết bị)
   * 3. Xóa sạch HttpOnly Cookies trên trình duyệt (access_token & refresh_token)
   * 4. Đăng xuất thiết bị hiện tại luôn thành công; đăng xuất MỌI thiết bị đòi token còn hiệu lực (CS-49) —
   *    nếu không, ai giữ một token cũ đã hết hạn cũng ép được chủ tài khoản đăng xuất liên tục.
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
    const { allDevices = false, refreshTokenRaw, accessTokenRaw } = options;

    if (allDevices) {
      const verifiedUserId = options.userId
        ? BigInt(options.userId)
        : await this.resolveVerifiedUserId(accessTokenRaw, refreshTokenRaw);
      if (!verifiedUserId) {
        // Vẫn đăng xuất thiết bị này, nhưng không cho đăng xuất mọi thiết bị bằng token đã hết hạn
        await this.logout({ refreshTokenRaw, accessTokenRaw, allDevices: false }, res);
        throw new UnauthorizedException(
          'Phiên đăng nhập đã hết hạn nên chỉ đăng xuất được thiết bị này. Vui lòng đăng nhập lại rồi chọn "Đăng xuất mọi thiết bị".',
        );
      }
      return this.logoutAllDevices(verifiedUserId, accessTokenRaw, res);
    }

    let resolvedUserId: bigint | null = options.userId ? BigInt(options.userId) : null;

    // 1. Nếu chưa có userId, cố gắng trích xuất từ Access Token (kể cả khi đã hết hạn) — chỉ để định vị
    //    phiên của CHÍNH thiết bị này; thu hồi vẫn đòi refresh token khớp hash bên dưới.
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
    //     bị copy ra ngoài cũng không gọi API / nối socket được nữa.
    if (this.revocation && accessTokenRaw) {
      try {
        const decoded = this.jwtService.decode<{ exp?: number } | null>(accessTokenRaw);
        await this.revocation.revokeAccessToken(accessTokenRaw, decoded?.exp);
      } catch (err) {
        this.logger.warn(`[AuthService] Không ghi được thu hồi access token: ${(err as Error).message}`);
      }
    }

    // 3. Thu hồi dòng phiên của thiết bị này trong Cơ sở dữ liệu
    let revokedCount = 0;
    if (resolvedUserId) {
      try {
        if (refreshTokenRaw) {
          const tokenRecord = await this.findActiveRefreshToken(
            resolvedUserId,
            refreshTokenRaw,
            this.readRefreshJti(refreshTokenRaw),
          );
          if (tokenRecord) {
            const result = await this.prisma.refreshToken.updateMany({
              where: tokenRecord.familyId
                ? { familyId: tokenRecord.familyId, revoked: false }
                : { id: tokenRecord.id, revoked: false },
              data: { revoked: true, revokedAt: new Date() },
            });
            revokedCount = result.count;
            await this.audit?.record({
              actorId: resolvedUserId,
              action: AuditAction.LOGOUT,
              entityType: 'User',
              entityId: resolvedUserId,
            });
          } else {
            // Không khớp token nào (đã thu hồi / hết hạn): chỉ xóa cookie, KHÔNG thu hồi phiên khác
            // để tránh đăng xuất nhầm thiết bị khác của cùng người dùng.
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
      message: 'Đăng xuất thành công. Phiên làm việc đã được đóng an toàn.',
      data: {
        allDevices: false,
        revokedSessions: revokedCount,
      },
    };
  }

  /** Đăng xuất mọi thiết bị của người dùng đã xác thực chặt */
  private async logoutAllDevices(userId: bigint, accessTokenRaw: string | undefined, res: Response) {
    let revokedCount = 0;
    try {
      if (this.revocation) {
        if (accessTokenRaw) {
          const decoded = this.jwtService.decode<{ exp?: number } | null>(accessTokenRaw);
          await this.revocation.revokeAccessToken(accessTokenRaw, decoded?.exp);
        }
        await this.revocation.revokeAllBefore(userId, this.getRefreshExpiry().ms);
      }
      const result = await this.prisma.refreshToken.updateMany({
        where: { userId, revoked: false },
        data: { revoked: true, revokedAt: new Date() },
      });
      revokedCount = result.count;
      await this.audit?.record({
        actorId: userId,
        action: AuditAction.LOGOUT_ALL,
        entityType: 'User',
        entityId: userId,
        after: { revokedSessions: revokedCount },
      });
      this.notifications?.disconnectUser(userId);
      this.logger.log(
        `[AuthService] User ${userId} đã đăng xuất khỏi TẤT CẢ thiết bị (Đã thu hồi ${revokedCount} phiên).`,
      );
    } catch (err: any) {
      this.logger.warn(`[AuthService] Cảnh báo khi đăng xuất mọi thiết bị: ${err.message}`);
    }
    this.clearAuthCookies(res);
    return {
      success: true,
      message: 'Đã đăng xuất thành công khỏi tất cả các thiết bị.',
      data: { allDevices: true, revokedSessions: revokedCount },
    };
  }

  // ==============================================================================
  // HELPER METHODS: Quản lý JWT Token và HttpOnly Cookie
  // ==============================================================================

  /**
   * Bản ghi refresh token khớp token thô (kể cả đã thu hồi — để phát hiện dùng lại). Chỉ trả khi hash khớp.
   * Token cũ chưa có `jti` → chỉ tìm trong các phiên còn hiệu lực.
   */
  private async findRefreshRecord(userId: bigint, refreshTokenRaw: string, jti: unknown) {
    if (typeof jti === 'string' && /^[1-9]\d*$/.test(jti)) {
      const record = await this.prisma.refreshToken.findUnique({ where: { id: BigInt(jti) } });
      if (!record || record.userId !== userId || !record.tokenHash) return null;
      return (await bcrypt.compare(refreshTokenRaw, record.tokenHash)) ? record : null;
    }
    return this.findActiveRefreshToken(userId, refreshTokenRaw, jti);
  }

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

  /**
   * Giữ tối đa MAX_ACTIVE_SESSIONS dòng phiên còn hiệu lực (thu hồi phiên cũ nhất, không xóa).
   * Bản ghi đã thu hồi được GIỮ tới khi tự hết hạn để phát hiện token bị dùng lại (CS-44);
   * tác vụ dọn định kỳ (AuthMaintenanceService) xóa bản ghi đã hết hạn.
   */
  private async pruneRefreshTokens(userId: bigint) {
    const now = new Date();
    const overflow = await this.prisma.refreshToken.findMany({
      where: { userId, revoked: false, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
      skip: MAX_ACTIVE_SESSIONS,
      select: { id: true },
    });
    if (overflow.length) {
      await this.prisma.refreshToken.updateMany({
        where: { id: { in: overflow.map((t) => t.id) }, revoked: false },
        data: { revoked: true, revokedAt: now },
      });
    }
  }

  /**
   * Cấp cặp token mới và đặt cookie.
   * `persistent = false` ("Ghi nhớ đăng nhập" bỏ chọn) → cookie phiên (không maxAge, đóng trình duyệt là hết);
   * lựa chọn được lưu trong claim `rem` của refresh token để các lần làm mới sau giữ nguyên.
   * `family` có khi làm mới (giữ dòng phiên); không có = đăng nhập mới, mở dòng phiên mới.
   */
  private async generateAndSetTokens(
    user: { id: bigint; email: string; fullName: string; role: UserRole; mustChangePassword?: boolean },
    res: Response,
    persistent = true,
    family?: SessionFamily,
  ) {
    const now = Date.now();
    const payload: TokenPayload = {
      sub: user.id.toString(),
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      iatMs: now,
      ...(user.mustChangePassword && { mcp: true }),
    };

    // Thời hạn JWT, cookie và bản ghi DB đều tính từ cùng một giá trị env (XT-6)
    const accessExpiry = this.getAccessExpiry();
    const refreshExpiry = this.getRefreshExpiry();
    const session: SessionFamily = family ?? {
      familyId: crypto.randomUUID(),
      familyCreatedAt: new Date(now),
    };
    // Refresh token không sống quá tuổi tối đa của dòng phiên (30 ngày từ lần đăng nhập)
    const refreshMs = Math.max(
      1000,
      Math.min(refreshExpiry.ms, session.familyCreatedAt.getTime() + MAX_SESSION_FAMILY_AGE_MS - now),
    );

    const accessToken = this.jwtService.sign(payload, {
      secret: this.getAccessSecret(),
      expiresIn: accessExpiry.expiresIn as any,
    });

    // Lưu Refresh Token vào Database để quản lý phiên.
    // Tạo bản ghi trước để lấy id làm `jti` → khi làm mới / đăng xuất tra thẳng đúng 1 bản ghi
    // thay vì so bcrypt lần lượt với mọi phiên của người dùng (chậm dần theo số lần đăng nhập).
    const expiresAt = new Date(now + refreshMs);
    const sessionRecord = await this.prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: '',
        expiresAt,
        familyId: session.familyId,
        familyCreatedAt: session.familyCreatedAt,
      },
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
        expiresIn: Math.ceil(refreshMs / 1000),
      },
    );

    await this.prisma.refreshToken.update({
      where: { id: sessionRecord.id },
      data: { tokenHash: await bcrypt.hash(refreshToken, PASSWORD_HASH_ROUNDS) },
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
      ...(persistent && { maxAge: refreshMs }),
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
