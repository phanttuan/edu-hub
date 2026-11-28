import { toast } from '@/app/components/common/Toast';
import { AUTH_COOKIE_NAME, ROLE_COOKIE_NAME } from './auth/auth-constants';
import { translate } from './i18n';

const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export interface LogoutOptions {
  /**
   * Đăng xuất khỏi toàn bộ các thiết bị (true) hay chỉ thiết bị hiện tại (false)
   * Mặc định: false
   */
  allDevices?: boolean;
}

export interface LogoutResponse {
  success: boolean;
  message: string;
  data?: {
    allDevices: boolean;
    revokedSessions: number;
  };
}

/** Thông tin người dùng (không nhạy cảm) lưu cục bộ để hiển thị giao diện (Navbar, Shell...) */
export interface StoredSessionUser {
  id?: string | bigint;
  email?: string;
  fullName?: string;
  role?: string;
  avatarUrl?: string | null;
  status?: string;
}

/**
 * Lưu thông tin người dùng (không chứa token) để hiển thị giao diện.
 *
 * Bảo mật: Access Token và Refresh Token do Backend thiết lập trong HttpOnly Cookie (chống XSS),
 * client KHÔNG lưu token vào localStorage hay cookie JS. Tham số `_tokens` chỉ giữ để tương thích
 * chữ ký cũ và bị bỏ qua hoàn toàn.
 *
 * Vai trò không lưu ở cookie JS: proxy và backend chỉ tin vào JWT trong cookie HttpOnly.
 */
export function saveAuthSession(
  _tokens?: unknown,
  user?: StoredSessionUser,
) {
  if (typeof window === 'undefined') return;

  // Dọn token sót lại từ phiên bản cũ (từng lưu ở localStorage / cookie JS)
  clearLegacyTokenStorage();

  if (user) {
    try {
      localStorage.setItem('user', JSON.stringify(user));
    } catch {}
  }
}

/** Xóa token mà các phiên bản cũ từng lưu phía client (localStorage + cookie JS trùng tên auth_token) */
function clearLegacyTokenStorage() {
  try {
    localStorage.removeItem(AUTH_COOKIE_NAME);
  } catch {}
  // Cookie JS `auth_token` cũ (không HttpOnly) — cookie HttpOnly thật của backend không bị ảnh hưởng
  document.cookie = `${AUTH_COOKIE_NAME}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
}

/**
 * Trả về đường dẫn nội bộ an toàn từ `callbackUrl`, hoặc null nếu không hợp lệ.
 * Chống open redirect: `//evil.com`, `/\evil.com`, `https://evil.com`... đều bị loại vì sau khi
 * phân giải theo origin hiện tại, origin của chúng khác origin của trang.
 */
export function safeCallbackPath(callbackUrl: string | null | undefined): string | null {
  if (!callbackUrl || typeof window === 'undefined' || !callbackUrl.startsWith('/')) return null;
  try {
    const url = new URL(callbackUrl, window.location.origin);
    if (url.origin !== window.location.origin) return null;
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return null;
  }
}

/** Dọn sạch mọi dữ liệu phiên lưu phía client (không đụng tới HttpOnly cookie — backend xóa) */
export function clearClientSession() {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem('user');
    sessionStorage.clear();
  } catch {
    // Bỏ qua nếu môi trường cấm storage
  }
  clearLegacyTokenStorage();
  document.cookie = `${ROLE_COOKIE_NAME}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  // Báo cho các kho dữ liệu theo phiên (vd. thông báo realtime) ngắt kết nối và xóa dữ liệu của tài khoản cũ
  window.dispatchEvent(new Event("auth:session-cleared"));
}

/**
 * Gọi API Đăng xuất bảo mật
 * - Gửi kèm HttpOnly cookie credentials: 'include' (backend thu hồi refresh token và xóa cookie)
 * - Xóa sạch thông tin phiên lưu trữ cục bộ
 * - Kích hoạt Toast thông báo phiên làm việc đã đóng an toàn
 * - Trả về kết quả từ máy chủ
 */
export async function logoutUser(
  options: LogoutOptions = {},
): Promise<LogoutResponse> {
  try {
    const response = await fetch(`${API_BASE_URL}/auth/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      credentials: 'include', // Đảm bảo trình duyệt tự động gửi và nhận chỉ thị xóa HttpOnly Cookie
      body: JSON.stringify({
        allDevices: options.allDevices ?? false,
      }),
    });

    const result = await response.json();

    clearClientSession();

    // Đặt flash toast để trang đích (/login) hiển thị thông báo đăng xuất
    toast.flash(
      'info',
      translate('toast.logoutSuccessTitle'),
      translate('toast.logoutSuccessMsg'),
      { icon: 'logout' },
    );

    return result;
  } catch {
    // Luôn dọn dẹp client-side ngay cả khi mạng có sự cố
    clearClientSession();

    return {
      success: true, // Vẫn trả về true để client cho phép redirect về login êm đẹp
      message: translate('toast.logoutLocalMsg'),
    };
  }
}

/** Trang đổi mật khẩu bắt buộc (tài khoản do quản trị viên tạo / đặt lại — CS-41/CS-48) */
export const CHANGE_PASSWORD_PATH = '/change-password';

/**
 * Đích đến sau khi đăng nhập: tài khoản bị buộc đổi mật khẩu luôn qua trang đổi mật khẩu trước
 * (kèm callbackUrl để quay lại trang định vào). Máy chủ cũng chặn mọi API khác bằng 403 PASSWORD_CHANGE_REQUIRED.
 */
export function resolvePostLoginDestination(
  user: { mustChangePassword?: boolean } | null | undefined,
  destination: string,
): string {
  if (!user?.mustChangePassword) return destination;
  return `${CHANGE_PASSWORD_PATH}?callbackUrl=${encodeURIComponent(destination)}`;
}
