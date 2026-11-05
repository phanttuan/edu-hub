import { handleAuthError } from './handle-auth-error';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export interface ApiFetchOptions extends RequestInit {
  skipAuthRedirect?: boolean;
}

/**
 * Promise refresh đang chạy (nếu có) — nhiều request 401 cùng lúc chỉ gọi /auth/refresh MỘT lần.
 * Backend xoay vòng refresh token (token cũ bị thu hồi ngay), nên gọi song song sẽ làm các lần sau thất bại.
 */
let refreshInFlight: Promise<boolean> | null = null;

/**
 * Gọi /auth/refresh bằng HttpOnly cookie. Trả về true nếu backend đã cấp cặp cookie mới.
 */
export function refreshSession(): Promise<boolean> {
  if (!refreshInFlight) {
    const doRefresh = () =>
      fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      })
        .then((res) => res.ok)
        .catch(() => false);
    // Tuần tự GIỮA CÁC TAB (Web Locks): nhiều tab cùng gửi một refresh token → request tới sau dùng token
    // vừa bị xoay vòng, backend coi là token cũ và xóa cookie → đăng xuất mọi tab. Có khóa thì tab tới sau
    // chờ tab trước xong rồi làm mới bằng cookie mới. Trình duyệt không hỗ trợ Web Locks → làm mới như cũ.
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const run = async (): Promise<boolean> =>
      locks ? await locks.request('classroom-hub:auth-refresh', doRefresh) : doRefresh();
    refreshInFlight = run().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

/**
 * Gọi API và trả về JSON đã parse (dùng cho hầu hết endpoint).
 */
export async function apiFetch<T = unknown>(
  input: RequestInfo | URL,
  init?: ApiFetchOptions
): Promise<T> {
  const response = await apiFetchRaw(input, init);
  return (await response.json()) as T;
}

/**
 * Gọi API và trả về Response thô (tải tệp nhị phân như .zip) — tự refresh phiên và ném lỗi khi !ok.
 *
 * Xác thực hoàn toàn bằng HttpOnly cookie (credentials: 'include'); client không giữ token
 * nên không gắn header Authorization. Nhờ vậy sau khi refresh, lần gọi lại dùng ngay cookie mới.
 */
export async function apiFetchRaw(
  input: RequestInfo | URL,
  init?: ApiFetchOptions
): Promise<Response> {
  // 1. Tự động ghép tiền tố API_BASE_URL nếu truyền đường dẫn tương đối (vd: '/profile')
  let url = input;
  if (typeof input === 'string') {
    if (input.startsWith('http://') || input.startsWith('https://')) {
      url = input;
    } else {
      const normalizedPath = input.startsWith('/') ? input : `/${input}`;
      url = `${API_BASE_URL}${normalizedPath}`;
    }
  }

  // 2. Tự động set Content-Type là application/json khi gửi data
  const headers = new Headers(init?.headers);
  if (!headers.has('Content-Type') && init?.body && typeof init.body === 'string') {
    headers.set('Content-Type', 'application/json');
  }

  const requestInit: RequestInit = {
    ...init,
    credentials: init?.credentials || 'include',
    headers,
  };

  // 3. Thực hiện gọi API với credentials: 'include' để tự động gửi nhận HttpOnly Cookies bảo mật
  let response = await fetch(url, requestInit);

  // 4. Tự động làm mới phiên (Silent Refresh) nếu Access Token hết hạn (401)
  if (response.status === 401 && typeof window !== 'undefined') {
    const isRefreshOrAuthUrl =
      typeof input === 'string' &&
      (input.includes('/auth/refresh') || input.includes('/auth/login') || input.includes('/auth/register'));

    if (!isRefreshOrAuthUrl) {
      const refreshed = await refreshSession();
      if (refreshed) {
        // Backend đã cấp Set-Cookie mới -> gọi lại API ban đầu (cookie mới tự gửi kèm)
        response = await fetch(url, requestInit);
      }
    }
  }

  // 5. Bắt lỗi 401/403 của auth-guard khi không thể khôi phục phiên (trừ khi yêu cầu bỏ qua chuyển hướng)
  if ((response.status === 401 || response.status === 403) && !init?.skipAuthRedirect) {
    handleAuthError(response.status);
    throw new Error(`HTTP Error ${response.status}: ${response.statusText}`);
  }

  if (!response.ok) {
    const errorData = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(errorData?.message || `Lỗi hệ thống: ${response.statusText}`);
  }

  return response;
}
