import { AUTH_COOKIE_NAME, ROLE_COOKIE_NAME } from '../auth/auth-constants';
import { broadcastLogout } from '../auth/session-sync';

/**
 * Xử lý lỗi xác thực KHÔNG khôi phục được.
 *
 * CS-51: chỉ 401 (phiên đã hết hạn và làm mới thất bại) mới đưa về /login. 403 không chuyển trang nữa —
 * lỗi được ném lên màn hình đang gọi để hiện khối "Không có quyền" tại chỗ kèm thông báo của máy chủ.
 * Tham số vẫn nhận mã trạng thái để tương thích nơi gọi cũ; mã khác 401 bị bỏ qua.
 */
export function handleAuthError(statusCode: number): void {
  if (typeof window === 'undefined' || statusCode !== 401) return;

  try {
    localStorage.removeItem('user');
    localStorage.removeItem(AUTH_COOKIE_NAME);
    sessionStorage.clear();
    document.cookie = `${AUTH_COOKIE_NAME}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
    document.cookie = `${ROLE_COOKIE_NAME}=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT`;
  } catch {
    // Bỏ qua lỗi storage
  }
  // CS-57: phiên chung của trình duyệt đã hết → các tab khác cũng về trang đăng nhập
  broadcastLogout();

  const loginUrl = new URL('/login', window.location.origin);
  loginUrl.searchParams.set(
    'callbackUrl',
    `${window.location.pathname}${window.location.search}`,
  );
  window.location.assign(loginUrl.toString());
}
