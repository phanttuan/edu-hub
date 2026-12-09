"use client";

import React, { createContext, use, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import { usePathname, useRouter } from "next/navigation";
import vi from "./vi.json";
import en from "./en.json";
import {
  DEFAULT_LOCALE,
  LOCALE_COOKIE,
  LOCALE_COOKIE_MAX_AGE,
  LOCALE_QUERY,
  isLocale,
  isPublicSeoPath,
  localizedPath,
  type Locale,
} from "./locale";

export type { Locale } from "./locale";

type DeepSchema<T> = {
  [K in keyof T]: T[K] extends string ? string : DeepSchema<T[K]>;
};

export type Dictionary = DeepSchema<typeof vi>;

// Kiểm tra tại thời điểm biên dịch: vi.json và en.json luôn phải khớp 100% cấu trúc khóa
const DICTIONARIES: Record<Locale, Dictionary> = {
  vi,
  en,
};

type NestedKeyOf<T> = T extends object
  ? {
      [K in keyof T & string]: T[K] extends string ? K : `${K}.${NestedKeyOf<T[K]>}`;
    }[keyof T & string]
  : never;

export type TranslationKey = NestedKeyOf<typeof vi>;
export type TranslationParams = Record<string, string | number | null | undefined>;
export type TranslateFn = (key: TranslationKey, params?: TranslationParams) => string;

export const LOCALE_STORAGE_KEY = LOCALE_COOKIE;

/**
 * Ngôn ngữ hiện tại cho các hàm ngoài React (translate, định dạng ngày…). Trên trình duyệt nó được gán bằng
 * ngôn ngữ server gửi xuống trước lần render đầu tiên. Trên server biến này KHÔNG đổi theo request (mọi request
 * dùng chung module) — getLocale() đọc ngôn ngữ của request đang render từ context (xem renderLocaleOnServer).
 */
let currentLocale: Locale = readDocumentLocale();

/** Trình duyệt: `<html lang>` do server render theo cookie, có sẵn trước khi script chạy → khớp ngay lần hydrate đầu */
function readDocumentLocale(): Locale {
  if (typeof document === "undefined") return DEFAULT_LOCALE;
  const lang = document.documentElement?.lang;
  return isLocale(lang) ? lang : DEFAULT_LOCALE;
}
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

/**
 * Server: các nhãn dạng getter (`get label() { return translate(...) }`) và hàm định dạng được gọi ngay trong lúc
 * render component → đọc ngôn ngữ của chính request đó từ I18nContext, để HTML khớp với lần hydrate ở trình duyệt.
 * Gọi ngoài lúc render (không có context) thì dùng biến toàn cục.
 */
function renderLocaleOnServer(): Locale {
  try {
    // Cố ý: `use` đọc context được ở bất kỳ hàm nào chạy trong lúc render; ngoài lúc render nó ném lỗi → bắt lại
    // eslint-disable-next-line react-hooks/rules-of-hooks
    return use(I18nContext)?.locale ?? currentLocale;
  } catch {
    return currentLocale;
  }
}

export function getLocale(): Locale {
  return typeof window === "undefined" ? renderLocaleOnServer() : currentLocale;
}

/** Snapshot cho useSyncExternalStore — phải là giá trị thuần, không gọi hook */
function getClientLocale(): Locale {
  return currentLocale;
}

export function getIntlLocale(locale: Locale = getLocale()): string {
  return locale === "en" ? "en-US" : "vi-VN";
}

export function setLocale(next: Locale) {
  if (next !== "vi" && next !== "en") return;
  if (currentLocale !== next) {
    currentLocale = next;
    notifyListeners();
  }
  if (typeof window !== "undefined") {
    persistLocale(next);
    document.documentElement.lang = next;
  }
}

/** Cookie để server render đúng ngôn ngữ ở lần tải sau; localStorage để các tab khác đổi theo ngay */
function persistLocale(locale: Locale) {
  document.cookie = `${LOCALE_COOKIE}=${locale}; path=/; max-age=${LOCALE_COOKIE_MAX_AGE}; samesite=lax`;
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, locale);
  } catch {}
}

function readLocaleCookie(): Locale | null {
  const match = document.cookie.match(new RegExp(`(?:^|; )${LOCALE_COOKIE}=([^;]*)`));
  return match && isLocale(match[1]) ? match[1] : null;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function resolveKey(dict: unknown, path: string): string | undefined {
  let cursor: unknown = dict;
  for (const part of path.split(".")) {
    if (!cursor || typeof cursor !== "object" || !(part in cursor)) return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return typeof cursor === "string" ? cursor : undefined;
}

export function translate(
  key: TranslationKey,
  params?: TranslationParams,
  locale: Locale = getLocale(),
): string {
  const raw = resolveKey(DICTIONARIES[locale], key) ?? resolveKey(DICTIONARIES.vi, key) ?? key;
  if (!params) return raw;
  return raw.replace(/\{(\w+)\}/g, (_, token: string) => {
    const val = params[token];
    return val === null || val === undefined ? "" : String(val);
  });
}

export interface I18nContextValue {
  locale: Locale;
  intlLocale: string;
  setLocale: (next: Locale) => void;
  t: (key: TranslationKey, params?: TranslationParams) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({
  children,
  initialLocale = DEFAULT_LOCALE,
}: {
  children: React.ReactNode;
  /** Ngôn ngữ server đã đọc từ cookie và dùng để render HTML — trình duyệt hydrate bằng đúng ngôn ngữ này */
  initialLocale?: Locale;
}) {
  const locale = useSyncExternalStore<Locale>(subscribe, getClientLocale, () => initialLocale);

  useEffect(() => {
    if (readLocaleCookie()) {
      // Cookie là nguồn chuẩn; ghi lại localStorage cho khớp (tab khác nghe sự kiện storage)
      persistLocale(currentLocale);
    } else {
      // Người dùng cũ chỉ có localStorage (trước khi chuyển sang cookie): chuyển sang cookie một lần
      let saved: string | null = null;
      try {
        saved = localStorage.getItem(LOCALE_STORAGE_KEY);
      } catch {}
      setLocale(isLocale(saved) ? saved : currentLocale);
    }

    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCALE_STORAGE_KEY && isLocale(e.newValue) && e.newValue !== currentLocale) {
        currentLocale = e.newValue;
        document.documentElement.lang = e.newValue;
        notifyListeners();
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const t = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(key, params, locale),
    [locale],
  );

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      intlLocale: getIntlLocale(locale),
      setLocale,
      t,
    }),
    [locale, t],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  const fallbackLocale = useSyncExternalStore<Locale>(subscribe, getClientLocale, () => DEFAULT_LOCALE);
  const fallbackT = useCallback(
    (key: TranslationKey, params?: TranslationParams) => translate(key, params, fallbackLocale),
    [fallbackLocale],
  );
  if (ctx) return ctx;
  return {
    locale: fallbackLocale,
    intlLocale: getIntlLocale(fallbackLocale),
    setLocale,
    t: fallbackT,
  };
}

/**
 * Đường dẫn tới trang công khai theo ngôn ngữ đang hiện: trên trang tiếng Anh, `/terms` → `/terms?lang=en`
 * (Google đi theo liên kết sẽ gặp đúng bản tiếng Anh). Đường dẫn khác giữ nguyên.
 */
export function useLocalizedHref(): (href: string) => string {
  const { locale } = useI18n();
  return useCallback((href: string) => localizedPath(href, locale), [locale]);
}

export function LanguageSwitch({
  solid = true,
  className = "",
}: {
  /** false khi đặt trên nền tối trong suốt (Hero đầu trang chủ) */
  solid?: boolean;
  className?: string;
}) {
  const { locale, setLocale: updateLocale, t } = useI18n();
  const router = useRouter();
  const pathname = usePathname();

  const choose = (code: Locale) => {
    updateLocale(code);
    // Trang công khai: mỗi ngôn ngữ một URL (`?lang=en`) → đổi URL theo, server render lại tiêu đề / mô tả / hreflang
    // đúng ngôn ngữ. Giữ nguyên tham số khác (vd. callbackUrl ở trang đăng nhập) và vị trí cuộn.
    if (isPublicSeoPath(pathname)) {
      const url = new URL(window.location.href);
      if (code === DEFAULT_LOCALE) url.searchParams.delete(LOCALE_QUERY);
      else url.searchParams.set(LOCALE_QUERY, code);
      router.replace(`${url.pathname}${url.search}${url.hash}`, { scroll: false });
    }
  };

  return (
    <div
      role="group"
      aria-label={t("common.language")}
      className={`inline-flex shrink-0 items-center rounded-full border p-0.5 text-xs font-bold transition-colors ${
        solid
          ? "border-slate-200 bg-slate-100/90 text-slate-600"
          : "border-white/25 bg-white/10 text-white/85"
      } ${className}`}
    >
      {(["vi", "en"] as const).map((code) => {
        const active = locale === code;
        return (
          <button
            key={code}
            type="button"
            onClick={() => choose(code)}
            aria-pressed={active}
            title={code === "en" ? t("common.switchToEnglish") : t("common.switchToVietnamese")}
            className={`cursor-pointer rounded-full px-2.5 py-1 uppercase leading-none transition-all ${
              active
                ? solid
                  ? "bg-white text-brand shadow-xs"
                  : "bg-white text-slate-900 shadow-xs"
                : solid
                  ? "hover:text-slate-900"
                  : "hover:text-white"
            }`}
          >
            {code}
          </button>
        );
      })}
    </div>
  );
}
