import crypto from 'node:crypto';
import {
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
  PASSWORD_PATTERN,
  PASSWORD_PATTERN_MESSAGE,
} from './dto/register.dto.js';
import { UserRole } from '../../generated/prisma/enums.js';

/** Chi phí bcrypt dùng chung cho mật khẩu */
export const PASSWORD_HASH_ROUNDS = 10;

/** Lỗi chính sách mật khẩu (null = hợp lệ) — dùng ở nơi không có ValidationPipe (script tạo admin) */
export function passwordPolicyError(password: string): string | null {
  if (password.length < PASSWORD_MIN_LENGTH) return `Mật khẩu phải có tối thiểu ${PASSWORD_MIN_LENGTH} ký tự.`;
  if (password.length > PASSWORD_MAX_LENGTH) return `Mật khẩu không được vượt quá ${PASSWORD_MAX_LENGTH} ký tự.`;
  if (!PASSWORD_PATTERN.test(password)) return PASSWORD_PATTERN_MESSAGE;
  return null;
}

/**
 * Mật khẩu tạm ngẫu nhiên 14 ký tự (đủ chữ hoa / thường / số, bỏ ký tự dễ nhầm 0/O, 1/l/I) cho tài khoản
 * quản trị viên tạo hoặc buộc đặt lại. Người dùng phải đổi ngay ở lần đăng nhập đầu (mustChangePassword).
 */
export function generateTemporaryPassword(): string {
  const groups = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789'];
  const all = groups.join('');
  const chars = groups.map((g) => g[crypto.randomInt(g.length)]);
  while (chars.length < 14) chars.push(all[crypto.randomInt(all.length)]);
  // Xáo trộn Fisher–Yates để ký tự bắt buộc không luôn nằm đầu
  for (let i = chars.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** Nhãn vai trò tiếng Việt (CS-49: trước đây bị lặp "Học viên / Học viên") */
export function roleLabel(role: UserRole | string): string {
  if (role === UserRole.ADMIN) return 'Quản trị viên';
  if (role === UserRole.TEACHER) return 'Giáo viên';
  return 'Học viên';
}

/** Tên miền email (chữ thường) của một địa chỉ */
export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1).trim().toLowerCase();
}

/**
 * Danh sách tên miền được tự đăng ký vai trò Giáo viên (CS-43), đọc từ TEACHER_SIGNUP_DOMAINS (phân tách dấu phẩy).
 * Rỗng → không giới hạn (giữ luồng demo hiện có); có giá trị → chỉ email thuộc các tên miền này (hoặc tên miền con).
 */
export function parseTeacherSignupDomains(raw: string | undefined | null): string[] {
  return (raw ?? '')
    .split(',')
    .map((d) => d.trim().toLowerCase().replace(/^@/, ''))
    .filter(Boolean);
}

export function isTeacherSignupAllowed(email: string, domains: string[]): boolean {
  if (domains.length === 0) return true;
  const domain = emailDomain(email);
  return domains.some((d) => domain === d || domain.endsWith(`.${d}`));
}
