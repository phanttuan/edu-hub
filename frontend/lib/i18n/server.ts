import { cookies, headers } from "next/headers";
import vi from "./vi.json";
import en from "./en.json";
import { LOCALE_COOKIE, LOCALE_HEADER, isLocale, parseLocale, type Locale } from "./locale";

/**
 * Ngôn ngữ của request đang render (chỉ dùng ở Server Component / generateMetadata):
 * `?lang=` trên URL (proxy.ts chuyển thành header) → cookie người dùng đã chọn → tiếng Việt.
 */
export async function getRequestLocale(): Promise<Locale> {
  const fromUrl = (await headers()).get(LOCALE_HEADER);
  if (isLocale(fromUrl)) return fromUrl;
  return parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
}

/** Từ điển đầy đủ theo ngôn ngữ — cho metadata (server không dùng được useI18n) */
export function dictionaryOf(locale: Locale) {
  return locale === "en" ? en : vi;
}
