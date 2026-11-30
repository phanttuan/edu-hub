import { handleAuthError } from './handle-auth-error';
import { translate } from '../i18n';
import { getQueryClient } from '../query/client';
import { queryKeys } from '../query/keys';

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
   * Mã mới nên dùng `useQuery` + `queryKeys` (lib/query) thay cho tham số này.
   */
  cacheTtl?: number;
  /**
   * Hủy yêu cầu (vd. `signal` mà `useQuery` truyền vào queryFn, hoặc AbortController khi rời trang).
   * Yêu cầu bị hủy ném `DOMException` tên `AbortError` — dùng `isAbortError(err)` để bỏ qua, không báo lỗi.
   * GET có `signal` không đi qua bộ đệm / gộp request.
   */
  signal?: AbortSignal | null;
}

/** Hạn bộ đệm mặc định cho dữ liệu đọc (ms) */
export const API_CACHE_TTL = 30_000;

/**
 * NC-C4: bộ đệm GET (`cacheTtl`) và việc gộp request trùng nay nằm trong QueryClient của TanStack Query
 * (khóa `queryKeys.http`), thay cho Map tự viết. Hành vi giữ nguyên:
 *  - nhiều nơi cùng xin một URL đang chạy → chỉ gọi mạng một lần;
 *  - kết quả có `cacheTtl` được dùng lại trong hạn;
 *  - mọi request ghi xóa bộ đệm; GET bắt đầu trước lần ghi không ghi kết quả (có thể đã cũ) vào đệm.
 * Cách làm: khóa truy vấn mang "thế hệ" (epoch). Xóa đệm = gỡ các truy vấn đã xong + tăng thế hệ, nên truy vấn
 * đang chạy vẫn trả kết quả cho nơi đang chờ (không bị hủy giữa chừng) nhưng lần đọc sau dùng khóa mới → gọi mạng lại.
 */
let cacheEpoch = 0;
/** Thế hệ riêng của từng URL — tăng khi xóa đệm theo tiền tố trúng một truy vấn đang chạy */
const urlEpochs = new Map<string, number>();

function epochOf(url: string): string {
  return `${cacheEpoch}.${urlEpochs.get(url) ?? 0}`;
}

/**
 * Xóa bộ đệm GET (toàn bộ, hoặc các URL bắt đầu bằng prefix) — tự gọi sau mỗi request ghi.
 * Không có prefix: đồng thời đánh dấu MỌI truy vấn `useQuery` là cũ (không tải lại ngay; trang đang mở giữ dữ liệu,
 * lần mở sau lấy mới) — vừa sửa xong không bao giờ thấy lại dữ liệu trước khi sửa.
 */
export function invalidateApiCache(prefix?: string) {
  const client = getQueryClient();
  // Chỉ gỡ truy vấn đã xong — gỡ truy vấn đang chạy sẽ HỦY nó và làm nơi đang chờ nhận lỗi CancelledError
  const idle = { queryKey: queryKeys.http.all, fetchStatus: 'idle' as const };
  if (!prefix) {
    cacheEpoch += 1;
    urlEpochs.clear();
    client.removeQueries(idle);
    void client.invalidateQueries({ refetchType: 'none' });
    return;
  }
  const full = resolveUrl(prefix);
  const matches = (url: unknown): url is string => typeof url === 'string' && (url.startsWith(prefix) || url.startsWith(full));
  for (const query of client.getQueryCache().findAll({ queryKey: queryKeys.http.all })) {
    const url = query.queryKey[2];
    if (matches(url) && query.state.fetchStatus !== 'idle') urlEpochs.set(url, (urlEpochs.get(url) ?? 0) + 1);
  }
  client.removeQueries({ ...idle, predicate: (query) => matches(query.queryKey[2]) });
}

/**
 * Bóc lớp vỏ `{ success, data }` mà backend bọc quanh mọi phản hồi (TransformInterceptor).
 * Phản hồi không có vỏ → trả nguyên. Dùng cho API mới thay vì mỗi file tự viết `unwrap`.
 */
export function unwrapData<T>(res: unknown): T {
  if (res && typeof res === 'object' && 'data' in res && (res as { data?: unknown }).data !== undefined) {
    return (res as { data: T }).data;
  }
  return res as T;
}

/** Yêu cầu bị hủy bằng AbortSignal (không phải lỗi cần báo cho người dùng) */
export function isAbortError(err: unknown): boolean {
  return (err as { name?: unknown } | null)?.name === 'AbortError';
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
 * GET: gộp các lần gọi trùng URL đang chạy; có `cacheTtl` thì dùng lại kết quả trong hạn (xem invalidateApiCache).
 */
export async function apiFetch<T = unknown>(
  input: RequestInfo | URL,
  init?: ApiFetchOptions
): Promise<T> {
  const method = (init?.method ?? 'GET').toUpperCase();
  // Ghi; hoặc GET có AbortSignal riêng (hủy request này không được làm hỏng nơi khác đang chờ chung);
  // hoặc đang chạy trên máy chủ (không dùng bộ đệm chung giữa các người dùng) → gọi thẳng
  if (method !== 'GET' || init?.signal || typeof window === 'undefined') {
    const response = await apiFetchRaw(input, init);
    return (await parseJsonBody(response)) as T;
  }

  const url = resolveUrl(input);
  const ttl = init?.cacheTtl ?? 0;
  return getQueryClient().fetchQuery<T>({
    queryKey: queryKeys.http.url(url, ttl > 0 ? 'cached' : 'live', epochOf(url)),
    queryFn: async () => (await parseJsonBody(await apiFetchRaw(input, init))) as T,
    // ttl = 0: luôn gọi mạng (chỉ gộp các lần gọi đang chạy cùng lúc) và không giữ kết quả
    staleTime: ttl,
    gcTime: ttl > 0 ? Math.max(ttl, 60_000) : 0,
    retry: false,
  });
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
  const url = typeof input === 'string' ? resolveUrl(input) : input;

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
      serverMessage || (interrupted ? translate('errors.interrupted') : fallbackErrorMessage(response.status)),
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
      interrupted ? translate('errors.interrupted') : translate('errors.networkUnreachable'),
      0,
      undefined,
      interrupted,
    );
  }
}

/** Thông báo khi máy chủ không trả kèm lời giải thích (body không phải JSON, proxy trả lỗi…) */
function fallbackErrorMessage(status: number): string {
  if (status === 401) return translate('errors.sessionExpired');
  if (status === 403) return translate('errors.forbidden');
  if (status === 404) return translate('errors.notFound');
  if (status === 413) return translate('errors.payloadTooLarge');
  if (status === 429) return translate('errors.tooManyRequests');
  if (status >= 500) return translate('errors.serverError');
  return translate('errors.requestFailed');
}
