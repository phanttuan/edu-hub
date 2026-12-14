/**
 * Phần dùng chung giữa server và trình duyệt (KHÔNG có "use client"): Server Component đọc được hằng số thật,
 * thay vì nhận tham chiếu client như khi import từ `./index.tsx`.
 *
 * Ngôn ngữ lưu ở cookie để server render đúng ngôn ngữ ngay từ HTML đầu tiên (không lệch khi hydrate);
 * localStorage chỉ còn là bản sao để đồng bộ giữa các tab.
 *
 * Trang công khai (SEO) có thêm URL riêng cho từng ngôn ngữ: tiếng Việt giữ nguyên đường dẫn, tiếng Anh thêm
 * `?lang=en` (vd. /terms?lang=en). Googlebot không gửi cookie nên đây là cách duy nhất để bản tiếng Anh được
 * lập chỉ mục. Thứ tự ưu tiên khi render: `?lang=` → cookie → tiếng Việt (proxy.ts chuyển `?lang=` thành header).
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

/** Tham số chọn ngôn ngữ trên URL của trang công khai */
export const LOCALE_QUERY = "lang";
/** Header proxy.ts gắn vào request khi URL có `?lang=` hợp lệ — layout gốc đọc header này trước cookie */
export const LOCALE_HEADER = "x-eduhub-locale";

/** Trang công khai được lập chỉ mục, mỗi trang có 2 URL (vi / en) — dùng cho sitemap, hreflang, nút đổi ngôn ngữ */
export const PUBLIC_SEO_PATHS = ["/", "/login", "/register", "/terms", "/privacy", "/guide"] as const;
/** Trang hướng dẫn chi tiết từng tính năng: /guide/<slug> (slug chữ thường, số, gạch ngang) */
export type GuideDetailPath = `/guide/${string}`;
export type PublicSeoPath = (typeof PUBLIC_SEO_PATHS)[number] | GuideDetailPath;

const GUIDE_DETAIL_RE = /^\/guide\/[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isPublicSeoPath(pathname: string | null | undefined): pathname is PublicSeoPath {
  if (!pathname) return false;
  return (PUBLIC_SEO_PATHS as readonly string[]).includes(pathname) || GUIDE_DETAIL_RE.test(pathname);
}

/**
 * URL của trang công khai theo ngôn ngữ: `/privacy#lien-he` → `/privacy?lang=en#lien-he` (tiếng Anh),
 * tiếng Việt giữ nguyên. Đường dẫn ngoài danh sách SEO (khu vực đăng nhập, liên kết neo `#...`) không đổi.
 */
export function localizedPath(href: string, locale: Locale): string {
  const hashAt = href.indexOf("#");
  const path = hashAt >= 0 ? href.slice(0, hashAt) : href;
  const hash = hashAt >= 0 ? href.slice(hashAt) : "";
  if (!isPublicSeoPath(path)) return href;
  return locale === DEFAULT_LOCALE ? `${path}${hash}` : `${path}?${LOCALE_QUERY}=${locale}${hash}`;
}
