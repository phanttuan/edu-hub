export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: 'ADMIN' | 'TEACHER' | 'STUDENT';
  status: 'ACTIVE' | 'LOCKED';
  /** LOCAL: có mật khẩu; GOOGLE: chỉ đăng nhập Google, chưa đặt mật khẩu (đặt qua "Quên mật khẩu") */
  authProvider?: 'LOCAL' | 'GOOGLE';
  /** Đã đặt mật khẩu */
  hasPassword?: boolean;
  /** Đã liên kết tài khoản Google */
  googleLinked?: boolean;
  /** Phải đổi mật khẩu trước khi dùng hệ thống (tài khoản do quản trị viên tạo / đặt lại — CS-41/CS-48) */
  mustChangePassword?: boolean;
  createdAt: string;
}

export interface UpdateProfilePayload {
  fullName: string;
  avatarUrl?: string | null;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
}
