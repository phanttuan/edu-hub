export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string | null;
  role: 'ADMIN' | 'TEACHER' | 'STUDENT';
  status: 'ACTIVE' | 'LOCKED';
  /** LOCAL: email + mật khẩu; GOOGLE: đăng nhập Google (không có mật khẩu để đổi) */
  authProvider?: 'LOCAL' | 'GOOGLE';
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

