import { Injectable, NotFoundException, BadRequestException, PayloadTooLargeException } from '@nestjs/common';
import bcrypt from 'bcrypt';
import { PrismaService } from '../database/prisma.service.js';
import { CloudinaryService } from '../modules/resource/cloudinary.service.js';
import { ResourceUploadService, decodeOriginalName } from '../modules/resource/resource-upload.service.js';
import { detectFileSignature } from '../modules/resource/file-signature.js';
import { UpdateProfileDto } from './dto/update-profile.dto.js';
import { ChangePasswordDto } from './dto/change-password.dto.js';
import type { AuthProvider, UserProfileResponseDto } from './dto/user-profile-response.dto.js';

/** Tiền tố passwordHash đánh dấu tài khoản đăng ký qua Google OAuth (không có mật khẩu thật) */
export const GOOGLE_OAUTH_HASH_PREFIX = 'GOOGLE_OAUTH:';

export function resolveAuthProvider(passwordHash: string | null | undefined): AuthProvider {
  return passwordHash && passwordHash.startsWith(GOOGLE_OAUTH_HASH_PREFIX) ? 'GOOGLE' : 'LOCAL';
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
  ) {}

  async getProfile(userId: bigint): Promise<UserProfileResponseDto> {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
    });

    if (!user) {
      throw new NotFoundException('Người dùng không tồn tại');
    }

    return {
      id: user.id.toString(),
      email: user.email,
      fullName: user.fullName,
      avatarUrl: user.avatarUrl ?? null,
      role: user.role,
      status: user.status,
      authProvider: resolveAuthProvider(user.passwordHash),
      createdAt: user.createdAt,
    };
  }

  async updateProfile(userId: bigint, dto: UpdateProfileDto): Promise<UserProfileResponseDto> {
    const existing = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!existing) {
      throw new NotFoundException('Người dùng không tồn tại');
    }

    const updated = await this.prisma.user.update({
      where: { id: userId },
      data: {
        fullName: dto.fullName.trim(),
        ...(dto.avatarUrl !== undefined && { avatarUrl: dto.avatarUrl ? dto.avatarUrl.trim() : null }),
      },
    });

    return {
      id: updated.id.toString(),
      email: updated.email,
      fullName: updated.fullName,
      avatarUrl: updated.avatarUrl ?? null,
      role: updated.role,
      status: updated.status,
      authProvider: resolveAuthProvider(updated.passwordHash),
      createdAt: updated.createdAt,
    };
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

    // Dọn ảnh cũ trên Cloudinary (chỉ ảnh do hệ thống tải lên; link ngoài bỏ qua). Lỗi chỉ ghi log
    const previous = avatarPublicIdFromUrl(existing.avatarUrl);
    if (previous) await this.cloudinary.destroyContentImages([previous]);

    return {
      id: updated.id.toString(),
      email: updated.email,
      fullName: updated.fullName,
      avatarUrl: updated.avatarUrl ?? null,
      role: updated.role,
      status: updated.status,
      authProvider: resolveAuthProvider(updated.passwordHash),
      createdAt: updated.createdAt,
    };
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

    // Tài khoản Google không có mật khẩu để đổi -> báo rõ thay vì "mật khẩu hiện tại không chính xác"
    if (resolveAuthProvider(user.passwordHash) === 'GOOGLE') {
      throw new BadRequestException(
        'Tài khoản này đăng nhập bằng Google nên không có mật khẩu. Vui lòng quản lý mật khẩu trong tài khoản Google của bạn.',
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

    const newHash = await bcrypt.hash(dto.newPassword, 10);
    const keepSessionId = await this.resolveCurrentSessionId(userId, currentRefreshToken);

    // Đổi mật khẩu + thu hồi mọi phiên khác trong cùng transaction (chuẩn OWASP):
    // ai đang giữ refresh token cũ (vd. thiết bị bị lộ) không làm mới phiên được nữa.
    // Thiết bị đang thao tác giữ nguyên phiên để người dùng không bị đăng xuất.
    await this.prisma.$transaction([
      this.prisma.user.update({
        where: { id: userId },
        data: { passwordHash: newHash },
      }),
      this.prisma.refreshToken.updateMany({
        where: {
          userId,
          revoked: false,
          ...(keepSessionId ? { id: { not: keepSessionId } } : {}),
        },
        data: { revoked: true },
      }),
    ]);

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
