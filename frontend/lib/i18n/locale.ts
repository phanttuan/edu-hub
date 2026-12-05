/**
 * Phần dùng chung giữa server và trình duyệt (KHÔNG có "use client"): Server Component đọc được hằng số thật,
 * thay vì nhận tham chiếu client như khi import từ `./index.tsx`.
 *
 * Ngôn ngữ lưu ở cookie để server render đúng ngôn ngữ ngay từ HTML đầu tiên (không lệch khi hydrate);
 * localStorage chỉ còn là bản sao để đồng bộ giữa các tab.
 */
export type Locale = "vi" | "en";

export const DEFAULT_LOCALE: Locale = "vi";
export const LOCALE_COOKIE = "eduhub_locale";
/** 1 năm */
export const LOCALE_COOKIE_MAX_AGE = 60 * 60 * 24 * 365;

export function isLocale(value: unknown): value is Locale {
  return value === "vi" || value === "en";
}

export function parseLocale(value: string | null | undefined): Locale {
  return isLocale(value) ? value : DEFAULT_LOCALE;
}
