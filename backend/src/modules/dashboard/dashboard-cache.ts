/**
 * Đệm trang tổng quan theo người dùng (NC-B23).
 * - Không gian khóa riêng từng người: dữ liệu theo vai trò (điểm của học viên, hàng chấm của giáo viên…) không bao giờ
 *   lẫn giữa người dùng; khóa con kèm vai trò nên đổi vai trò cũng không đọc nhầm bản cũ.
 * - TTL ngắn: thay đổi đến từ người khác (giáo viên chấm điểm, học viên nộp bài) hiện ra sau tối đa chừng ấy giây.
 * - Thao tác của chính người dùng làm thay đổi trang tổng quan của họ (sửa lịch…) gọi `bumpVersion(dashboardCacheNamespace(id))`
 *   để thấy ngay.
 */
export const DASHBOARD_CACHE_TTL_MS = 30_000;

export const dashboardCacheNamespace = (userId: bigint | string) => `dashboard:user:${userId}`;
