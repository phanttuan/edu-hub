import { describe, it, expect, beforeEach, vi } from 'vitest';
import { NotFoundException, BadRequestException } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import { UserService } from './user.service.js';
import { UserRole, UserStatus } from '../generated/prisma/enums.js';

describe('UserService', () => {
  let service: UserService;
  let mockPrisma: any;

  const mockUser = {
    id: BigInt(1),
    email: 'teacher@eduhub.com',
    fullName: 'Thầy Giáo A',
    passwordHash: '',
    role: UserRole.TEACHER,
    status: UserStatus.ACTIVE,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  beforeEach(async () => {
    mockUser.passwordHash = await bcrypt.hash('oldPassword123', 10);
    mockPrisma = {
      user: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      refreshToken: {
        findUnique: vi.fn(),
        updateMany: vi.fn(),
      },
      // Dạng mảng: các câu lệnh đã được tạo sẵn (mock trả về promise) → chờ tất cả
      $transaction: vi.fn(async (arg: any) => (typeof arg === 'function' ? arg(mockPrisma) : Promise.all(arg))),
    };
    // Cloudinary / upload chỉ dùng cho ảnh đại diện — không cần trong các test này
    service = new UserService(mockPrisma, {} as any, {} as any);
  });

  describe('getProfile', () => {
    it('should return user profile without passwordHash', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      const result = await service.getProfile(BigInt(1));

      expect(result.id).toBe('1');
      expect(result.email).toBe('teacher@eduhub.com');
      expect(result.fullName).toBe('Thầy Giáo A');
      expect((result as any).passwordHash).toBeUndefined();
    });

    it('should throw NotFoundException if user not found', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      await expect(service.getProfile(BigInt(999))).rejects.toThrow(NotFoundException);
    });
  });

  describe('updateProfile', () => {
    it('should update and return new fullName', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      mockPrisma.user.update.mockResolvedValue({ ...mockUser, fullName: 'Thầy Giáo B' });

      const result = await service.updateProfile(BigInt(1), { fullName: 'Thầy Giáo B' });
      expect(result.fullName).toBe('Thầy Giáo B');
    });

    it('should throw NotFoundException if user not found when updating', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);
      await expect(service.updateProfile(BigInt(999), { fullName: 'Thầy Giáo B' })).rejects.toThrow(NotFoundException);
    });
  });

  describe('changePassword', () => {
    it('should successfully change password when current password matches', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      mockPrisma.user.update.mockResolvedValue(mockUser);

      const result = await service.changePassword(BigInt(1), {
        currentPassword: 'oldPassword123',
        newPassword: 'newSecretPassword456',
      });

      expect(result.message).toBe('Đổi mật khẩu thành công');
      expect(mockPrisma.user.update).toHaveBeenCalled();
      // Không xác định được phiên hiện tại → thu hồi mọi phiên
      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: BigInt(1), revoked: false },
        data: expect.objectContaining({ revoked: true }),
      });
    });

    it('should invalidate outstanding access tokens and drop sockets after changing password', async () => {
      const revocation = { revokeAllBefore: vi.fn().mockResolvedValue(undefined) };
      const notifications = { disconnectUser: vi.fn() };
      service = new UserService(mockPrisma, {} as any, {} as any, revocation as any, notifications as any);
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await service.changePassword(BigInt(1), {
        currentPassword: 'oldPassword123',
        newPassword: 'newSecretPassword456',
      });

      // Refresh token bị thu hồi trong DB là chưa đủ: access token đã phát còn hạn tới 15 phút
      expect(revocation.revokeAllBefore).toHaveBeenCalledWith(BigInt(1));
      expect(notifications.disconnectUser).toHaveBeenCalledWith(BigInt(1));
    });

    it('should not touch tokens when the current password is wrong', async () => {
      const revocation = { revokeAllBefore: vi.fn() };
      service = new UserService(mockPrisma, {} as any, {} as any, revocation as any);
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await expect(
        service.changePassword(BigInt(1), { currentPassword: 'wrong', newPassword: 'newSecretPassword456' }),
      ).rejects.toThrow(BadRequestException);
      expect(revocation.revokeAllBefore).not.toHaveBeenCalled();
    });

    it('should revoke every other session but keep the current device session', async () => {
      const refreshToken = `h.${Buffer.from(JSON.stringify({ sub: '1', jti: '42' })).toString('base64url')}.sig`;
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      mockPrisma.refreshToken.findUnique.mockResolvedValue({
        id: BigInt(42),
        userId: BigInt(1),
        revoked: false,
        tokenHash: await bcrypt.hash(refreshToken, 4),
      });

      await service.changePassword(
        BigInt(1),
        { currentPassword: 'oldPassword123', newPassword: 'newSecretPassword456' },
        refreshToken,
      );

      expect(mockPrisma.$transaction).toHaveBeenCalledOnce();
      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: BigInt(1), revoked: false, id: { not: BigInt(42) } },
        data: expect.objectContaining({ revoked: true }),
      });
    });

    it('should not spare a session whose token does not match the stored hash (forged jti)', async () => {
      const forged = `h.${Buffer.from(JSON.stringify({ jti: '42' })).toString('base64url')}.sig`;
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      mockPrisma.refreshToken.findUnique.mockResolvedValue({
        id: BigInt(42),
        userId: BigInt(1),
        revoked: false,
        tokenHash: await bcrypt.hash('the-real-token', 4),
      });

      await service.changePassword(
        BigInt(1),
        { currentPassword: 'oldPassword123', newPassword: 'newSecretPassword456' },
        forged,
      );

      expect(mockPrisma.refreshToken.updateMany).toHaveBeenCalledWith({
        where: { userId: BigInt(1), revoked: false },
        data: expect.objectContaining({ revoked: true }),
      });
    });

    it('should reject change password for Google OAuth accounts with a clear message', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ ...mockUser, passwordHash: null });

      await expect(
        service.changePassword(BigInt(1), { currentPassword: 'whatever', newPassword: 'NewSecret456' }),
      ).rejects.toThrow(/Google/);
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it('should expose authProvider in profile', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ ...mockUser, passwordHash: null });
      const google = await service.getProfile(BigInt(1));
      expect(google.authProvider).toBe('GOOGLE');

      mockPrisma.user.findUnique.mockResolvedValue(mockUser);
      const local = await service.getProfile(BigInt(1));
      expect(local.authProvider).toBe('LOCAL');
    });

    it('should throw BadRequestException when current password is wrong', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await expect(
        service.changePassword(BigInt(1), {
          currentPassword: 'wrongPassword',
          newPassword: 'newSecretPassword456',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw BadRequestException when new password matches old password', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(mockUser);

      await expect(
        service.changePassword(BigInt(1), {
          currentPassword: 'oldPassword123',
          newPassword: 'oldPassword123',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw NotFoundException if user not found when changing password', async () => {
      mockPrisma.user.findUnique.mockResolvedValue(null);

      await expect(
        service.changePassword(BigInt(999), {
          currentPassword: 'oldPassword123',
          newPassword: 'newSecretPassword456',
        }),
      ).rejects.toThrow(NotFoundException);
    });
  });
});
