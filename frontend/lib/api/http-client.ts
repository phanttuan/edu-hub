import { handleAuthError } from './handle-auth-error';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export interface ApiFetchOptions extends RequestInit {
  /**
   * Không tự chuyển sang /login khi phiên đã hết hạn hẳn (401 sau khi làm mới thất bại) — nơi gọi tự xử lý.
   * Lỗi quyền thông thường được hiển thị tại chỗ. Tài khoản phải đổi mật khẩu được chuyển đến màn hình đổi mật khẩu.
   */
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

  const method = (init?.method ?? 'GET').toUpperCase();

  // 3. Thực hiện gọi API với credentials: 'include' để tự động gửi nhận HttpOnly Cookies bảo mật
  let response = await fetchOrFriendlyError(url, requestInit, method);

  // Vừa ghi dữ liệu → mọi kết quả GET đã đệm có thể đã cũ, xóa hết để lần đọc tiếp theo lấy từ máy chủ
  if (method !== 'GET') invalidateApiCache();

  // 4. Tự động làm mới phiên (Silent Refresh) nếu Access Token hết hạn (401)
  if (response.status === 401 && typeof window !== 'undefined') {
    const isRefreshOrAuthUrl =
      typeof input === 'string' &&
      (input.includes('/auth/refresh') || input.includes('/auth/login') || input.includes('/auth/register'));

    if (!isRefreshOrAuthUrl) {
      const refreshed = await refreshSession();
      if (refreshed) {
        // Backend đã cấp Set-Cookie mới -> gọi lại API ban đầu (cookie mới tự gửi kèm)
        response = await fetchOrFriendlyError(url, requestInit, method);
      }
    }
  }

  // 5. CS-51: chỉ 401 (đã thử làm mới phiên mà vẫn thất bại) mới đưa về trang đăng nhập.
  //    403 là lỗi quyền / nghiệp vụ ("Bài học chưa được xuất bản", "Bạn đã bị gỡ khỏi khóa học", admin chỉ xem…):
  //    KHÔNG chuyển trang — ném ApiError kèm thông báo của máy chủ để màn hình hiện tại chỗ, không mất dữ liệu đang nhập.
  if (response.status === 401 && !init?.skipAuthRedirect) {
    handleAuthError(response.status);
    throw new ApiError(fallbackErrorMessage(response.status), response.status);
  }

  if (!response.ok) {
    const errorData = (await response.json().catch(() => null)) as { message?: unknown; errors?: { retryAfterSeconds?: unknown; code?: unknown } } | null;
    // CS-41 / CS-48: tài khoản phải đổi mật khẩu trước khi dùng hệ thống → đưa tới trang đổi mật khẩu, quay lại trang cũ sau đó
    if (
      response.status === 403 &&
      errorData?.errors?.code === "PASSWORD_CHANGE_REQUIRED" &&
      typeof window !== "undefined" &&
      !window.location.pathname.startsWith("/change-password")
    ) {
      const destination = new URL('/change-password', window.location.origin);
      destination.searchParams.set('callbackUrl', window.location.pathname + window.location.search);
      window.location.replace(destination.toString());
    }
    const serverMessage = typeof errorData?.message === 'string' ? errorData.message.trim() : '';
    const retry = Number(errorData?.errors?.retryAfterSeconds);
    // CS-71: 502/503/504 không kèm lời giải thích = proxy báo máy chủ vừa khởi động lại / ngắt giữa chừng (hay gặp ở lời gọi AI dài)
    const interrupted = !serverMessage && GATEWAY_STATUSES.has(response.status);
    throw new ApiError(
      serverMessage || (interrupted ? INTERRUPTED_REQUEST_MESSAGE : fallbackErrorMessage(response.status)),
      response.status,
      Number.isFinite(retry) && retry > 0 ? retry : undefined,
      interrupted,
    );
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
    /** Mã HTTP; 0 = không nhận được phản hồi (mất mạng, máy chủ ngắt kết nối) */
    readonly status: number,
    readonly retryAfterSeconds?: number,
    /** CS-71: yêu cầu bị cắt ngang (mất kết nối / máy chủ khởi động lại) — nên cho người dùng bấm thử lại */
    readonly interrupted = false,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** CS-71: câu hiển thị khi yêu cầu (nhất là lời gọi AI dài) bị cắt ngang giữa chừng */
export const INTERRUPTED_REQUEST_MESSAGE =
  'Yêu cầu bị gián đoạn (máy chủ vừa khởi động lại hoặc mất kết nối). Vui lòng thử lại.';

const GATEWAY_STATUSES = new Set([502, 503, 504]);

/** Yêu cầu đã gửi đi ít nhất chừng này rồi mới đứt → coi là bị cắt ngang, không phải "không kết nối được" */
const INTERRUPT_THRESHOLD_MS = 3_000;

/** Lỗi 403 (không có quyền / bị chặn theo nghiệp vụ) — màn hình nên hiện khối "Không có quyền" tại chỗ (CS-51) */
export function isForbiddenError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.status === 403;
}

/** Yêu cầu bị gián đoạn (mất kết nối giữa chừng / 502 / 503 / 504) — CS-71 */
export function isInterruptedError(err: unknown): err is ApiError {
  return err instanceof ApiError && err.interrupted;
}

/**
 * fetch() ném TypeError "Failed to fetch" (tiếng Anh, tùy trình duyệt) khi mất mạng / máy chủ không phản hồi.
 * Nhiều màn hình hiện thẳng `err.message` → đổi thành thông báo tiếng Việt dễ hiểu. Lệnh hủy (AbortError) giữ nguyên.
 */
async function fetchOrFriendlyError(url: RequestInfo | URL, init: RequestInit, method = 'GET'): Promise<Response> {
  const startedAt = Date.now();
  try {
    return await fetch(url, init);
  } catch (err) {
    if ((err as Error)?.name === 'AbortError') throw err;
    // CS-71: yêu cầu ghi (gọi AI, tải tệp…) hoặc yêu cầu đã chờ một lúc rồi mới đứt → máy chủ có thể đã nhận
    // nhưng kết nối bị cắt (khởi động lại / mất mạng giữa chừng). Ngược lại: không kết nối được ngay từ đầu.
    const interrupted = method !== 'GET' || Date.now() - startedAt >= INTERRUPT_THRESHOLD_MS;
    throw new ApiError(
      interrupted
        ? INTERRUPTED_REQUEST_MESSAGE
        : 'Không kết nối được tới máy chủ. Vui lòng kiểm tra kết nối mạng rồi thử lại.',
      0,
      undefined,
      interrupted,
    );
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
