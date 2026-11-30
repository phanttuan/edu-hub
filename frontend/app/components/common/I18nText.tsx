"use client";

import { useI18n, type TranslationKey, type TranslationParams } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";

/**
 * NC-C5: một đoạn chữ theo ngôn ngữ đang chọn, đặt được bên trong Server Component.
 * Ngôn ngữ do người dùng chọn lưu ở trình duyệt (localStorage) nên phần chữ phải dựng ở máy khách; khung trang
 * (bố cục, biểu tượng, liên kết) vẫn là Server Component, không phải tải mã JavaScript.
 */
export function T({ k, params }: { k: TranslationKey; params?: TranslationParams }) {
  const { t } = useI18n();
  return <>{t(k, params)}</>;
}

/** Đặt tiêu đề tab theo ngôn ngữ đang chọn (bản dịch của `metadata.title` tĩnh) */
export function PageTitle({ k }: { k: TranslationKey }) {
  const { t } = useI18n();
  usePageTitle(t(k));
  return null;
}
