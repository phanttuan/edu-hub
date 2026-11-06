"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/**
 * Đọc tham số ?event=<id> (link từ thông báo "Sự kiện mới") cho trang Lịch.
 * Trả về id cần mở và hàm xóa tham số khỏi URL sau khi đã mở, để tải lại trang không mở lại lần nữa.
 * Trang dùng hook này phải bọc trong <Suspense> (yêu cầu của useSearchParams).
 */
export function useFocusEventParam(): [string | null, () => void] {
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const raw = searchParams.get("event");
  const focusEventId = raw && /^[1-9]\d*$/.test(raw) ? raw : null;

  const clear = useCallback(() => {
    router.replace(pathname, { scroll: false });
  }, [router, pathname]);

  return [focusEventId, clear];
}
