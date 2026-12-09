/**
 * Múi giờ nghiệp vụ. Lớp học vận hành theo giờ Việt Nam, còn máy chủ ứng dụng / cơ sở dữ liệu có thể đặt ở
 * nước khác. Quy ước:
 * - Mọi thời điểm lưu và truyền dưới dạng UTC (Date / ISO-8601). Phiên PostgreSQL luôn đặt TimeZone=UTC.
 * - Chỉ khi cần "ngày" hay "giờ đồng hồ" (nửa đêm, 03:00 hằng đêm, ngày lọc dạng YYYY-MM-DD, nội dung email…)
 *   mới quy đổi theo APP_TIME_ZONE — không bao giờ dựa vào múi giờ của máy chủ.
 */
export const APP_TIME_ZONE = 'Asia/Ho_Chi_Minh';

/** Việt Nam cố định UTC+7, không có giờ mùa hè → quy đổi bằng độ lệch cố định là chính xác */
export const APP_UTC_OFFSET_MS = 7 * 60 * 60_000;

/** Tham số khởi tạo phiên PostgreSQL (ứng dụng và script seed): luôn làm việc theo UTC */
export const PG_SESSION_OPTIONS = '-c TimeZone=UTC';

/** Nhãn hiển thị kèm giờ trong thông báo / email */
export const APP_TIME_ZONE_LABEL = 'GMT+7';

const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** 00:00 giờ Việt Nam của ngày `YYYY-MM-DD`; chuỗi không đúng dạng → null */
export function startOfAppDay(dateOnly: string): Date | null {
  const m = DATE_ONLY.exec(dateOnly);
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - APP_UTC_OFFSET_MS);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Ngày `YYYY-MM-DD` theo giờ Việt Nam của một thời điểm */
export function appDateKey(at: Date): string {
  return new Date(at.getTime() + APP_UTC_OFFSET_MS).toISOString().slice(0, 10);
}
