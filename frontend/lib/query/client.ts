import { QueryClient, isServer } from "@tanstack/react-query";

/**
 * NC-C4: cấu hình TanStack Query dùng chung cho cả ứng dụng.
 *
 * - `staleTime` 30 giây: chuyển qua lại giữa các trang trong khoảng này dùng ngay dữ liệu đã có, không gọi lại mạng
 *   (giống bộ đệm 30 giây tự viết trước đây ở http-client).
 * - Không thử lại lỗi 4xx (thiếu quyền, không tìm thấy, dữ liệu sai…): thử lại không đổi được kết quả, chỉ làm
 *   người dùng chờ lâu hơn. Lỗi mạng / 5xx thử lại tối đa 2 lần.
 * - Không tự tải lại khi quay về tab: các trang soạn thảo / làm đề không được nhảy dữ liệu dưới tay người dùng;
 *   trang cần dữ liệu tươi (thông báo, hàng chờ chấm) tự bật `refetchOnWindowFocus` trong `useQuery` của mình.
 * - Không thử lại thao tác ghi (mutation): tránh tạo trùng bài nộp / thông báo khi lỗi ở giữa chừng.
 */
export const DEFAULT_STALE_TIME = 30_000;
/** Dữ liệu không còn trang nào dùng được giữ thêm 5 phút rồi mới xóa khỏi bộ nhớ */
export const DEFAULT_GC_TIME = 5 * 60_000;
const MAX_RETRIES = 2;

/** Mã HTTP của lỗi (ApiError có `status`; lỗi khác → undefined). Không import ApiError để tránh vòng phụ thuộc với http-client. */
function statusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === "number" ? status : undefined;
}

/**
 * Có nên thử lại truy vấn lỗi không: 4xx → không; yêu cầu bị hủy → không; mạng / 5xx → tối đa 2 lần.
 * Xuất ra để kiểm thử và để `useQuery` riêng lẻ có thể dùng lại khi tự đặt `retry`.
 */
export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if ((error as Error | null)?.name === "AbortError") return false;
  const status = statusOf(error);
  if (status !== undefined && status >= 400 && status < 500) return false;
  return failureCount < MAX_RETRIES;
}

/** Tạo một QueryClient với cấu hình mặc định của EduHub */
export function makeQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: DEFAULT_STALE_TIME,
        gcTime: DEFAULT_GC_TIME,
        retry: shouldRetryQuery,
        retryDelay: (attempt) => Math.min(1000 * 2 ** attempt, 8000),
        refetchOnWindowFocus: false,
        refetchOnReconnect: true,
      },
      mutations: {
        retry: false,
      },
    },
  });
}

let browserClient: QueryClient | undefined;

/**
 * QueryClient dùng chung:
 * - trên trình duyệt: MỘT thể hiện cho cả phiên (Provider, http-client và mã ngoài React như kho thông báo cùng dùng);
 * - trên máy chủ: mỗi lần gọi một thể hiện mới, để dữ liệu của người dùng này không lọt sang yêu cầu của người khác.
 */
export function getQueryClient(): QueryClient {
  if (isServer) return makeQueryClient();
  if (!browserClient) {
    browserClient = makeQueryClient();
    // Đăng xuất / hết phiên → xóa sạch dữ liệu của tài khoản cũ khỏi bộ nhớ (xem clearClientSession trong lib/auth.ts)
    window.addEventListener("auth:session-cleared", () => browserClient?.clear());
  }
  return browserClient;
}
