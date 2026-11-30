"use client";

import { useSyncExternalStore } from "react";

/**
 * Theo dõi một media query. Phía máy chủ / lần render đầu trả `serverValue`
 * (mặc định true để bố cục máy tính không bị coi là di động khi chưa có window).
 */
export function useMediaQuery(query: string, serverValue = true): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const mql = window.matchMedia(query);
      mql.addEventListener("change", onChange);
      return () => mql.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}
