import type { MetadataRoute } from "next";
import { LEGAL_EFFECTIVE_DATE } from "./components/legal/legal-meta";
import { PUBLIC_SEO_PATHS, type PublicSeoPath } from "@/lib/i18n/locale";
import { absoluteUrl } from "@/lib/seo";
import { GUIDE_FEATURES } from "@/lib/guide";

/**
 * Mỗi trang công khai có 2 URL (tiếng Việt / tiếng Anh `?lang=en`), khai báo hreflang vi / en / x-default để Google
 * hiểu đây là một cặp ngôn ngữ của cùng nội dung. lastModified chỉ ghi khi biết ngày sửa thật (Google bỏ qua lastmod
 * nếu thường xuyên sai): văn bản pháp lý lấy ngày hiệu lực, các trang khác không ghi.
 */
const PRIORITY: Partial<Record<PublicSeoPath, number>> = {
  "/": 1,
  "/register": 0.8,
  "/login": 0.7,
  "/guide": 0.6,
  "/terms": 0.3,
  "/privacy": 0.3,
};
/** Trang hướng dẫn từng tính năng (/guide/<slug>) */
const GUIDE_DETAIL_PRIORITY = 0.5;

/** "10/11/2026" (dd/MM/yyyy) → Date */
function parseVnDate(value: string): Date | undefined {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  return m ? new Date(Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]))) : undefined;
}

export default function sitemap(): MetadataRoute.Sitemap {
  const legalDate = parseVnDate(LEGAL_EFFECTIVE_DATE);
  const paths: PublicSeoPath[] = [...PUBLIC_SEO_PATHS, ...GUIDE_FEATURES.map((f) => `/guide/${f.slug}` as const)];
  return paths.flatMap((path) => {
    const priority = PRIORITY[path] ?? GUIDE_DETAIL_PRIORITY;
    const languages = { vi: absoluteUrl(path, "vi"), en: absoluteUrl(path, "en"), "x-default": absoluteUrl(path, "vi") };
    const lastModified = path === "/terms" || path === "/privacy" ? legalDate : undefined;
    return (["vi", "en"] as const).map((locale) => ({
      url: absoluteUrl(path, locale),
      ...(lastModified && { lastModified }),
      priority: locale === "vi" ? priority : Math.round(priority * 90) / 100,
      alternates: { languages },
    }));
  });
}
