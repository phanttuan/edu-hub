import type { Metadata } from "next";
import { DEFAULT_LOCALE, localizedPath, type Locale, type PublicSeoPath } from "./i18n/locale";

export const SITE_NAME = "EduHub";

/** Màu thương hiệu (thanh địa chỉ trên điện thoại, manifest) — khớp --color-brand trong app/globals.css */
export const THEME_COLOR = "#0f6cbf";

/**
 * Địa chỉ công khai của website (canonical, hreflang, sitemap, robots, Open Graph, JSON-LD) — luôn là URL tuyệt đối.
 * Đọc lúc chạy (không phải NEXT_PUBLIC_ nên đổi tên miền không cần build lại): SITE_URL → mặc định production
 * https://eduhubs.app, máy dev http://localhost:3000.
 */
export function getSiteUrl(): string {
  const configured = process.env.SITE_URL?.trim() || process.env.NEXT_PUBLIC_SITE_URL?.trim();
  const url = configured || (process.env.NODE_ENV === "production" ? "https://eduhubs.app" : "http://localhost:3000");
  return url.replace(/\/+$/, "");
}

/** URL tuyệt đối của một trang công khai theo ngôn ngữ (bản tiếng Anh có `?lang=en`) */
export function absoluteUrl(path: PublicSeoPath, locale: Locale): string {
  return getSiteUrl() + localizedPath(path, locale);
}

/**
 * Favicon theo cách giúp Google Search đọc nhanh và ổn định:
 * - File tĩnh trong public/ với URL CỐ ĐỊNH. Không dùng app/favicon.ico / app/icon của Next, vì Next gắn thêm mã
 *   băm vào URL (đổi sau mỗi lần build → Google phải đọc lại từ đầu).
 * - Ảnh vuông, kích thước là bội số của 48px (Google yêu cầu); favicon.ico chứa 16/32/48/256.
 * - Chỉ ICO + PNG (Google không đọc SVG). /favicon.ico và /apple-touch-icon.png cũng là đường dẫn trình duyệt tự tìm.
 * - Thẻ <link> viết thẳng trong <head> của layout gốc (không qua metadata) nên luôn nằm trong HTML đầu tiên,
 *   kể cả với trình thu thập favicon của Google vốn chỉ đọc HTML, không chạy JavaScript.
 * Đổi logo → chạy lại `node scripts/generate-icons.mjs` (tạo lại toàn bộ file, giữ nguyên tên).
 */
export const ICON_LINKS = [
  { rel: "icon", href: "/favicon.ico", sizes: "16x16 32x32 48x48 256x256", type: "image/x-icon" },
  { rel: "icon", href: "/icon-48.png", sizes: "48x48", type: "image/png" },
  { rel: "icon", href: "/icon-192.png", sizes: "192x192", type: "image/png" },
  { rel: "apple-touch-icon", href: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
] as const;

/** Ảnh xem trước khi chia sẻ liên kết (Facebook, Zalo, Messenger, Slack…) — 1200×630, mỗi ngôn ngữ một ảnh */
export function ogImage(locale: Locale) {
  return {
    url: `/og/eduhub-${locale}.png`,
    width: 1200,
    height: 630,
    alt: locale === "en" ? "EduHub – Online teaching and learning platform" : "EduHub – Nền tảng dạy và học trực tuyến",
  };
}

interface PageMetaInput {
  locale: Locale;
  path: PublicSeoPath;
  /** Tên trang ngắn, layout tự thêm " | EduHub" (vd. "Đăng nhập" → "Đăng nhập | EduHub") */
  title: string;
  description: string;
  /** Tiêu đề đầy đủ, không gắn hậu tố (trang chủ: "EduHub | Nền tảng …") */
  absoluteTitle?: boolean;
  /** Loại Open Graph (mặc định "website"; bài hướng dẫn chi tiết dùng "article") */
  ogType?: "website" | "article";
}

/**
 * Metadata ĐẦY ĐỦ cho một trang công khai:
 * - title (≤ 60 ký tự để Google không cắt) + description (khoảng 120–160 ký tự)
 * - canonical = URL của chính ngôn ngữ đang hiện; hreflang vi / en / x-default (x-default = bản tiếng Việt)
 * - Open Graph + Twitter RIÊNG của trang. Next không gộp sâu openGraph: trang không khai báo sẽ lấy nguyên khối của
 *   layout (thông tin trang chủ), nên khi dán liên kết /terms vào Zalo sẽ hiện nhầm trang chủ → phải khai báo đủ ở đây.
 */
export function pageMetadata({ locale, path, title, description, absoluteTitle = false, ogType = "website" }: PageMetaInput): Metadata {
  const fullTitle = absoluteTitle ? title : `${title} | ${SITE_NAME}`;
  const url = localizedPath(path, locale);
  const image = ogImage(locale);
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: {
      canonical: url,
      languages: {
        vi: localizedPath(path, "vi"),
        en: localizedPath(path, "en"),
        "x-default": localizedPath(path, DEFAULT_LOCALE),
      },
    },
    openGraph: {
      type: ogType,
      siteName: SITE_NAME,
      locale: locale === "en" ? "en_US" : "vi_VN",
      alternateLocale: locale === "en" ? "vi_VN" : "en_US",
      url,
      title: fullTitle,
      description,
      images: [image],
    },
    twitter: { card: "summary_large_image", title: fullTitle, description, images: [image.url] },
    robots: { index: true, follow: true },
  };
}

/** Trang không đưa lên Google (404, 403, đổi mật khẩu, đăng xuất…): vẫn cho đi theo liên kết */
export const NOINDEX: Metadata["robots"] = { index: false, follow: true };

/**
 * Chuỗi JSON-LD an toàn để nhúng vào <script type="application/ld+json">: thay "<" bằng < (JSON vẫn hợp lệ)
 * để nội dung không thể đóng thẻ script sớm.
 */
export function jsonLdHtml(data: unknown) {
  return { __html: JSON.stringify(data).replaceAll("<", "\\u003c") };
}
