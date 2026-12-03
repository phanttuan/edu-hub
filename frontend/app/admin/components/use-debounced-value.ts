"use client";

import { useEffect, useState } from "react";

/** Giá trị trễ `delayMs` sau lần đổi cuối — ô tìm kiếm chỉ gọi API khi người dùng ngừng gõ */
export function useDebouncedValue<T>(value: T, delayMs = 300): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return debounced;
}

/**
 * Số trang tự về 1 khi bộ lọc (`filterKey`) đổi — không cần dựng lại cả danh sách bằng `key`
 * (dựng lại sẽ xóa ngăn kéo đang mở và nháy trạng thái đang tải).
 */
export function usePageForFilters(filterKey: string): [number, (page: number) => void] {
  const [state, setState] = useState({ key: filterKey, page: 1 });
  const page = state.key === filterKey ? state.page : 1;
  return [page, (next: number) => setState({ key: filterKey, page: next })];
}
