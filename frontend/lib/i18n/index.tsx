"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useSyncExternalStore } from "react";
import vi from "./vi.json";
import en from "./en.json";

export type Locale = "vi" | "en";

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

export const LOCALE_STORAGE_KEY = "eduhub_locale";

let currentLocale: Locale = "vi";
const listeners = new Set<() => void>();

function notifyListeners() {
  for (const fn of listeners) fn();
}

export function getLocale(): Locale {
  return currentLocale;
}

export function getIntlLocale(locale: Locale = currentLocale): string {
  return locale === "en" ? "en-US" : "vi-VN";
}

export function setLocale(next: Locale) {
  if (next !== "vi" && next !== "en") return;
  if (currentLocale !== next) {
    currentLocale = next;
    notifyListeners();
  }
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {}
    document.documentElement.lang = next;
  }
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
  locale: Locale = currentLocale,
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

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const locale = useSyncExternalStore<Locale>(subscribe, getLocale, () => "vi");

  useEffect(() => {
    try {
      const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
      if (saved === "en" || saved === "vi") {
        setLocale(saved);
      } else {
        document.documentElement.lang = currentLocale;
      }
    } catch {}

    const onStorage = (e: StorageEvent) => {
      if (e.key === LOCALE_STORAGE_KEY && (e.newValue === "vi" || e.newValue === "en")) {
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
  const fallbackLocale = useSyncExternalStore<Locale>(subscribe, getLocale, () => "vi");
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

export function LanguageSwitch({
  solid = true,
  className = "",
}: {
  /** false khi đặt trên nền tối trong suốt (Hero đầu trang chủ) */
  solid?: boolean;
  className?: string;
}) {
  const { locale, setLocale: updateLocale, t } = useI18n();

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
            onClick={() => updateLocale(code)}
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
