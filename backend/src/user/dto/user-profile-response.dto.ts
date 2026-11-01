import type { UserRole, UserStatus } from '../../generated/prisma/enums.js';

/** Phương thức đăng nhập của tài khoản: LOCAL (email + mật khẩu) hoặc GOOGLE (OAuth, không có mật khẩu) */
export type AuthProvider = 'LOCAL' | 'GOOGLE';

export interface UserProfileResponseDto {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: UserRole;
  status: UserStatus;
  authProvider: AuthProvider;
  createdAt: Date;
}
