import type { UserRole, UserStatus } from '../../generated/prisma/enums.js';

/**
 * Cách đăng nhập: LOCAL = có mật khẩu (có thể đã liên kết thêm Google); GOOGLE = chỉ đăng nhập Google, chưa đặt
 * mật khẩu (đặt mật khẩu đầu tiên qua "Quên mật khẩu" — CS-46)
 */
export type AuthProvider = 'LOCAL' | 'GOOGLE';

export interface UserProfileResponseDto {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: UserRole;
  status: UserStatus;
  authProvider: AuthProvider;
  /** Đã đặt mật khẩu (đăng nhập được bằng email + mật khẩu) */
  hasPassword: boolean;
  /** Đã liên kết tài khoản Google (đăng nhập được bằng nút Google) */
  googleLinked: boolean;
  /** Phải đổi mật khẩu trước khi dùng hệ thống (tài khoản do quản trị viên tạo / đặt lại) */
  mustChangePassword: boolean;
  createdAt: Date;
}
