import { Injectable, NotFoundException, BadRequestException, Optional, PayloadTooLargeException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { AuditAction, AuditLogService } from '../common/audit/audit-log.service.js';
import { invalidateUserStateCache } from '../common/guards/jwt-auth.guard.js';
import { AccountNoticeService } from '../modules/mail/account-notice.service.js';
import { PASSWORD_HASH_ROUNDS } from '../modules/auth/password-policy.js';
import { PrismaService } from '../database/prisma.service.js';
import { CacheService } from '../common/redis/cache.service.js';
import { TokenRevocationService } from '../common/redis/token-revocation.service.js';
import { NotificationService } from '../modules/notification/notification.service.js';
import { CloudinaryService } from '../modules/resource/cloudinary.service.js';
import { ResourceUploadService, decodeOriginalName } from '../modules/resource/resource-upload.service.js';
import { detectFileSignature } from '../modules/resource/file-signature.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import type { AuthProvider, UserProfileResponseDto } from './dto/user-profile-response.dto.js';

/**
 * Tài khoản chưa có mật khẩu (passwordHash = NULL — đăng ký bằng Google) là GOOGLE; còn lại LOCAL (CS-46).
 * Mã Google được lưu riêng ở cột googleSub, không còn nhét vào cột mật khẩu.
 */
export function resolveAuthProvider(passwordHash: string | null | undefined): AuthProvider {
  return passwordHash ? 'LOCAL' : 'GOOGLE';
}

type ProfileSource = {
  id: bigint;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: UserProfileResponseDto['role'];
  status: UserProfileResponseDto['status'];
  passwordHash: string | null;
  googleSub: string | null;
  mustChangePassword: boolean;
  createdAt: Date;
};

function toProfile(user: ProfileSource): UserProfileResponseDto {
  return {
    id: user.id.toString(),
    email: user.email,
    fullName: user.fullName,
    avatarUrl: user.avatarUrl ?? null,
    role: user.role,
    status: user.status,
    authProvider: resolveAuthProvider(user.passwordHash),
    hasPassword: !!user.passwordHash,
    googleLinked: !!user.googleSub,
    mustChangePassword: user.mustChangePassword === true,
    createdAt: user.createdAt,
  };
}

/** Ảnh đại diện: PNG / JPEG / WEBP, tối đa 2MB (khớp giới hạn ở trang hồ sơ) */
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024;
const AVATAR_IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);
/** Thư mục Cloudinary chứa ảnh đại diện (công khai, nhúng thẳng vào <img>) */
const AVATAR_PREFIX = 'classroom-hub/avatars/';

/** `https://res.cloudinary.com/<cloud>/image/upload/v1/classroom-hub/avatars/5/123-abc-anh.png` → public_id */
function avatarPublicIdFromUrl(url: string | null | undefined): string | null {
  if (!url || !/^https?:\/\/res\.cloudinary\.com\//i.test(url)) return null;
  const start = url.indexOf(AVATAR_PREFIX);
  if (start < 0) return null;
  const publicId = url.slice(start).replace(/[?#].*$/, '').replace(/\.[a-z0-9]+$/i, '');
  return publicId.length > AVATAR_PREFIX.length ? publicId : null;
}

/** Đọc một claim trong payload JWT mà KHÔNG xác minh chữ ký (người gọi phải tự xác minh bằng cách khác) */
function readJwtClaim(token: string | undefined, claim: string): unknown {
  const payload = token?.split('.')[1];
  if (!payload) return undefined;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))?.[claim];
  } catch {
    return undefined;
  }
}

@Injectable()
export class UserService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    private readonly uploadService: ResourceUploadService,
    // Đổi mật khẩu → vô hiệu access token đang lưu hành + ngắt socket (tùy chọn để unit test cũ không phải truyền)
    @Optional() private readonly revocation?: TokenRevocationService,
    @Optional() private readonly notifications?: NotificationService,
    @Optional() private readonly cache?: CacheService,
    @Optional() private readonly audit?: AuditLogService,
    @Optional() private readonly notices?: AccountNoticeService,
  ) {}

  async getProfile(userId: bigint): Promise<UserProfileResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('Người dùng không tồn tại');
    }

    return toProfile(user);
  }

  async updateProfile(userId: bigint, dto: UpdateProfileDto): Promise<UserProfileResponseDto> {
    const existing = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      throw new NotFoundException('Người dùng không tồn tại');
    }

    // avatarUrl gửi lên chỉ được là: rỗng (xóa ảnh), giữ nguyên giá trị đang lưu, hoặc ảnh do CHÍNH người này
    // tải lên qua POST /users/me/avatar. Không nhận URL tùy ý: (1) URL ảnh đại diện của người khác rồi tải ảnh
    // mới sẽ khiến hệ thống xóa ảnh gốc của họ; (2) URL ngoài hiển thị cho cả lớp là một điểm theo dõi (tracking).
    const nextAvatar = dto.avatarUrl === undefined ? undefined : dto.avatarUrl?.trim() || null;
    if (nextAvatar && nextAvatar !== existing.avatarUrl && !this.isOwnAvatarUrl(userId, nextAvatar)) {
      throw new BadRequestException('Ảnh đại diện phải được tải lên bằng chức năng "Đổi ảnh đại diện"');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        fullName: dto.fullName.trim(),
        ...(nextAvatar !== undefined && { avatarUrl: nextAvatar }),
      },
    });
    await this.invalidateOwnedCourseCaches(userId);

    return toProfile(updated);
  }

  /**
   * Tải ảnh đại diện lên Cloudinary (multer memory storage) rồi lưu URL công khai vào `avatarUrl`.
   * Ảnh cũ do hệ thống lưu (cùng thư mục avatars) được dọn sau khi cập nhật thành công.
   */
  async updateAvatar(userId: bigint, file: Express.Multer.File | undefined): Promise<UserProfileResponseDto> {
    if (!file) throw new BadRequestException('Chưa chọn ảnh đại diện');
    if (!file.size) throw new BadRequestException('Tệp ảnh rỗng');
    if (file.size > AVATAR_MAX_BYTES) {
      throw new PayloadTooLargeException('Ảnh đại diện tối đa 2MB');
    }
    if (!AVATAR_IMAGE_TYPES.has(file.mimetype)) {
      throw new BadRequestException('Chỉ hỗ trợ ảnh PNG, JPEG hoặc WEBP');
    }
    // Ảnh công khai nhúng thẳng vào <img> → nội dung thật phải đúng là ảnh (không tin MIME trình duyệt gửi)
    const detected = await detectFileSignature({ buffer: file.buffer });
    if (!detected || !AVATAR_IMAGE_TYPES.has(detected.mime)) {
      throw new BadRequestException('Nội dung tệp không phải ảnh PNG, JPEG hoặc WEBP');
    }

    const existing = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { avatarUrl: true },
    });
    if (!existing) {
      throw new NotFoundException('Người dùng không tồn tại');
    }

    const result = await this.cloudinary.uploadBuffer(file.buffer, {
      publicId: this.uploadService.buildPublicId(
        `${AVATAR_PREFIX}${userId}`,
        decodeOriginalName(file.originalname),
        false,
      ),
      resourceType: 'image',
      deliveryType: 'upload',
    });

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: { avatarUrl: result.secureUrl },
    });

    // Tên / ảnh giáo viên nằm trong cây nội dung khóa học đã đệm → bỏ đệm TRƯỚC khi xóa ảnh cũ,
    // nếu không cả lớp thấy URL ảnh đã bị xóa cho tới khi đệm hết hạn.
    await this.invalidateOwnedCourseCaches(userId);

    // Dọn ảnh cũ trên Cloudinary — CHỈ ảnh nằm trong thư mục avatars của chính người này
    // (link ngoài, ảnh của người khác bỏ qua). Lỗi chỉ ghi log.
    const previous = avatarPublicIdFromUrl(existing.avatarUrl);
    if (previous && previous.startsWith(`${AVATAR_PREFIX}${userId}/`)) {
      await this.cloudinary.destroyContentImages([previous]);
    }

    return toProfile(updated);
  }

  /** URL là ảnh đại diện do chính người dùng này tải lên (thư mục avatars/<userId>/ trên Cloudinary)? */
  private isOwnAvatarUrl(userId: bigint, url: string): boolean {
    const publicId = avatarPublicIdFromUrl(url);
    return !!publicId && publicId.startsWith(`${AVATAR_PREFIX}${userId}/`);
  }

  /** Cây nội dung các khóa học người này phụ trách có kèm tên / ảnh của họ → bỏ đệm khi hồ sơ đổi */
  private async invalidateOwnedCourseCaches(userId: bigint): Promise<void> {
    if (!this.cache) return;
    const owned = await this.prisma.course.findMany({ where: { ownerId: userId }, select: { id: true } });
    // Phiên bản theo khóa học (NC-A4): không quét SCAN toàn Redis
    await Promise.all(owned.map((course) => this.cache!.bumpVersion(`course:${course.id}`)));
  }

  async changePassword(
    userId: bigint,
    dto: ChangePasswordDto,
    currentRefreshToken?: string,
  ): Promise<{ message: string }> {
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new NotFoundException('Người dùng không tồn tại');
    }

    // Tài khoản Google chưa có mật khẩu -> báo rõ thay vì "mật khẩu hiện tại không chính xác" (CS-46)
    if (!user.passwordHash) {
      throw new BadRequestException(
        'Tài khoản Google này chưa đặt mật khẩu. Hãy đăng xuất và chọn "Quên mật khẩu" để tạo mật khẩu.',
      );
    }

    const isMatch = await bcrypt.compare(dto.currentPassword, user.passwordHash);
    if (!isMatch) {
      throw new BadRequestException('Mật khẩu hiện tại không chính xác');
    }

    const isSame = await bcrypt.compare(dto.newPassword, user.passwordHash);
    if (isSame) {
      throw new BadRequestException('Mật khẩu mới không được trùng với mật khẩu hiện tại');
    }

    const newHash = await bcrypt.hash(dto.newPassword, PASSWORD_HASH_ROUNDS);
    const keepSessionId = await this.resolveCurrentSessionId(userId, currentRefreshToken);

    // Đổi mật khẩu + thu hồi mọi phiên khác trong cùng transaction (chuẩn OWASP):
    // ai đang giữ refresh token cũ (vd. thiết bị bị lộ) không làm mới phiên được nữa.
    // Thiết bị đang thao tác giữ nguyên phiên để người dùng không bị đăng xuất.
    // Đổi xong thì bỏ cờ "buộc đổi mật khẩu" (tài khoản do quản trị viên tạo / đặt lại — CS-41/CS-48).
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: { passwordHash: newHash, mustChangePassword: false },
      });
      await tx.refreshToken.updateMany({
        where: {
          userId,
          revoked: false,
          ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
        },
        data: { revoked: true, revokedAt: now },
      });
      await this.audit?.recordIn(tx, {
        actorId: userId,
        action: AuditAction.PASSWORD_CHANGED,
        entityType: 'User',
        entityId: userId,
        ...(user.mustChangePassword && { after: { requiredByAdmin: true } }),
      });
    });

    // Thu hồi refresh token là chưa đủ: access token đã phát (tới 15 phút) và socket đang nối của thiết bị
    // khác vẫn dùng được. Vô hiệu mọi access token phát trước thời điểm này + ngắt socket — giống luồng
    // đặt lại mật khẩu. Thiết bị đang thao tác còn refresh token nên tự làm mới phiên, không bị đăng xuất.
    await this.revocation?.revokeAllBefore(userId);
    invalidateUserStateCache(userId);
    this.notifications?.disconnectUser(userId);
    // Báo qua email (CS-49): nếu không phải chủ tài khoản đổi, họ biết để đặt lại ngay
    this.notices?.notifyPasswordChanged(user, now);

    return { message: 'Đổi mật khẩu thành công' };
  }

  /**
   * Id phiên (bản ghi refresh_tokens) của thiết bị đang gửi request, hoặc null.
   * Lấy `jti` từ payload refresh token rồi xác nhận bằng bcrypt với hash lưu trong DB
   * (không cần secret JWT: chỉ token thật của đúng người dùng này mới khớp hash).
   */
  private async resolveCurrentSessionId(
    userId: bigint,
    refreshToken: string | undefined,
  ): Promise<bigint | null> {
    const jti = readJwtClaim(refreshToken, 'jti');
    if (typeof jti !== 'string' || !/^[1-9]\d*$/.test(jti)) return null;
    const record = await this.prisma.refreshToken.findUnique({ where: { id: BigInt(jti) } });
    if (!record || record.userId !== userId || record.revoked || !refreshToken) return null;
    return (await bcrypt.compare(refreshToken, record.tokenHash)) ? record.id : null;
  }
}
