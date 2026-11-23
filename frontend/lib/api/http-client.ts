import { handleAuthError } from './handle-auth-error';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export interface ApiFetchOptions extends RequestInit {
  skipAuthRedirect?: boolean;
  /**
   * Nhớ kết quả GET này trong bộ đệm bấy nhiêu ms (chỉ dùng cho dữ liệu đọc nhiều, ít đổi: nội dung khóa học,
   * chi tiết bài tập / đề kiểm tra / bài học, hồ sơ người dùng…). Trong hạn → trả ngay không gọi mạng, nên
   * chuyển trang trong khóa học hoặc bấm thông báo đã rê chuột qua gần như tức thì. Mọi request ghi
   * (POST / PATCH / PUT / DELETE) xóa sạch bộ đệm để không hiện dữ liệu cũ sau khi người dùng vừa sửa.
   */
  cacheTtl?: number;
}

/** Hạn bộ đệm mặc định cho dữ liệu đọc (ms) */
export const API_CACHE_TTL = 30_000;

/** Request GET đang chạy theo URL — nhiều nơi cùng xin một dữ liệu (StrictMode, nhiều component) chỉ gọi mạng 1 lần */
const inflight = new Map<string, Promise<unknown>>();
/** Kết quả GET đã nhận, kèm thời điểm nhận (chỉ các request có cacheTtl) */
const cache = new Map<string, { data: unknown; at: number }>();

/**
 * Tăng mỗi lần xóa đệm. Request GET bắt đầu ở "thế hệ" cũ có thể mang dữ liệu trước thao tác ghi:
 * nó không được ghi kết quả vào đệm, và lần đọc sau không được dùng chung promise của nó.
 */
let cacheEpoch = 0;

/** Xóa bộ đệm GET (toàn bộ, hoặc các URL bắt đầu bằng prefix) — tự gọi sau mỗi request ghi */
export function invalidateApiCache(prefix?: string) {
  cacheEpoch += 1;
  if (!prefix) {
    cache.clear();
    inflight.clear();
    return;
  }
  for (const key of cache.keys()) if (key.startsWith(prefix)) cache.delete(key);
  for (const key of inflight.keys()) if (key.startsWith(prefix)) inflight.delete(key);
}

function resolveUrl(input: RequestInfo | URL): string {
  if (typeof input !== 'string') return input instanceof URL ? input.toString() : input.url;
  if (input.startsWith('http://') || input.startsWith('https://')) return input;
  return `${API_BASE_URL}${input.startsWith('/') ? input : `/${input}`}`;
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

/** Đọc body JSON; phản hồi rỗng (204 No Content / body trống) → undefined thay vì ném SyntaxError */
async function parseJsonBody(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const text = await response.text();
  return text ? JSON.parse(text) : undefined;
}

/**
 * Gọi API và trả về JSON đã parse (dùng cho hầu hết endpoint).
 */
export async function apiFetch<T = unknown>(
  input: RequestInfo | URL,
  init?: ApiFetchOptions
): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  if (method !== 'GET') {
    const response = await apiFetchRaw(input, init);
    return (await parseJsonBody(response)) as T;
  }

  const key = resolveUrl(input);
  const ttl = init?.cacheTtl ?? 0;
  if (ttl > 0) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttl) return hit.data as T;
  }
  const running = inflight.get(key);
  if (running) return running as Promise<T>;

  const epoch = cacheEpoch;
  const request: Promise<T> = apiFetchRaw(input, init)
    .then((response) => parseJsonBody(response) as Promise<T>)
    .then((data) => {
      // Có thao tác ghi xen giữa lúc gửi và lúc nhận → dữ liệu này có thể đã cũ, không đưa vào đệm
      if (ttl > 0 && epoch === cacheEpoch) cache.set(key, { data, at: Date.now() });
      return data;
    })
    .finally(() => {
      // Chỉ gỡ khi vẫn là request đang đăng ký (sau khi xóa đệm, khóa này có thể đã thuộc request mới)
      if (inflight.get(key) === request) inflight.delete(key);
    });
  inflight.set(key, request);
  return request;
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
  let response = await fetchOrFriendlyError(url, requestInit);

  // Vừa ghi dữ liệu → mọi kết quả GET đã đệm có thể đã cũ, xóa hết để lần đọc tiếp theo lấy từ máy chủ
  if ((init?.method ?? 'GET').toUpperCase() !== 'GET') invalidateApiCache();

  // 4. Tự động làm mới phiên (Silent Refresh) nếu Access Token hết hạn (401)
  if (response.status === 401 && typeof window !== 'undefined') {
    const isRefreshOrAuthUrl =
      typeof input === 'string' &&
      (input.includes('/auth/refresh') || input.includes('/auth/login') || input.includes('/auth/register'));

    if (!isRefreshOrAuthUrl) {
      const refreshed = await refreshSession();
      if (refreshed) {
        // Backend đã cấp Set-Cookie mới -> gọi lại API ban đầu (cookie mới tự gửi kèm)
        response = await fetchOrFriendlyError(url, requestInit);
      }
    }
  }

  // 5. Bắt lỗi 401/403 của auth-guard khi không thể khôi phục phiên (trừ khi yêu cầu bỏ qua chuyển hướng)
  if ((response.status === 401 || response.status === 403) && !init?.skipAuthRedirect) {
    handleAuthError(response.status);
    throw new ApiError(fallbackErrorMessage(response.status), response.status);
  }

  if (!response.ok) {
    const errorData = (await response.json().catch(() => null)) as { message?: unknown; errors?: { retryAfterSeconds?: unknown } } | null;
    const serverMessage = typeof errorData?.message === 'string' ? errorData.message.trim() : '';
    const retry = Number(errorData?.errors?.retryAfterSeconds);
    throw new ApiError(serverMessage || fallbackErrorMessage(response.status), response.status, Number.isFinite(retry) && retry > 0 ? retry : undefined);
  }

  return response;
}

/**
 * Lỗi do máy chủ trả về (HTTP không thành công). `message` luôn là câu tiếng Việt hiển thị được cho người dùng
 * (lời giải thích của máy chủ, hoặc câu mặc định theo mã trạng thái); `status` để nơi gọi xử lý theo mã
 * thay vì dò chuỗi trong thông báo.
 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/**
 * fetch() ném TypeError "Failed to fetch" (tiếng Anh, tùy trình duyệt) khi mất mạng / máy chủ không phản hồi.
 * Nhiều màn hình hiện thẳng `err.message` → đổi thành thông báo tiếng Việt dễ hiểu. Lệnh hủy (AbortError) giữ nguyên.
 */
async function fetchOrFriendlyError(url: RequestInfo | URL, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    throw new Error('Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng rồi thử lại.');
  }
}

/** Thông báo khi máy chủ không trả kèm lời giải thích (body không phải JSON, proxy trả lỗi…) */
function fallbackErrorMessage(status: number): string {
  if (status === 401) return 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.';
  if (status === 403) return 'Bạn không có quyền thực hiện thao tác này.';
  if (status === 404) return 'Không tìm thấy dữ liệu yêu cầu.';
  if (status === 413) return 'Dữ liệu gửi lên vượt quá dung lượng cho phép.';
  if (status === 429) return 'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.';
  if (status >= 500) return 'Máy chủ đang gặp sự cố. Vui lòng thử lại sau ít phút.';
  return 'Yêu cầu không thực hiện được. Vui lòng thử lại.';
}
