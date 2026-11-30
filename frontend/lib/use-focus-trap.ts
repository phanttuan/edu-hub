"use client";

import { useEffect, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/**
 * Giữ tiêu điểm bàn phím bên trong một hộp thoại / ngăn kéo đang mở (WAI-ARIA dialog):
 * - khi mở: đưa tiêu điểm vào phần tử có `data-autofocus`, không có thì phần tử đầu tiên bấm được (hoặc chính vùng chứa);
 * - Tab / Shift+Tab xoay vòng trong vùng chứa, không lọt ra trang phía sau;
 * - Esc gọi `onEscape` (nếu có);
 * - khi đóng: trả tiêu điểm về phần tử đã mở hộp thoại.
 */
export function useFocusTrap(ref: RefObject<HTMLElement | null>, active: boolean, onEscape?: () => void) {
  useEffect(() => {
    if (!active) return;
    const container = ref.current;
    if (!container) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const focusables = () =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.offsetParent !== null || el === document.activeElement,
      );

    // Không cướp tiêu điểm nếu nội dung đã tự đặt (vd. ô nhập có autoFocus)
    if (!container.contains(document.activeElement)) {
      // Ưu tiên phần tử đánh dấu `data-autofocus` (vd. nút Hủy của hộp xác nhận xóa), sau đó tới phần tử đầu tiên
      const first = container.querySelector<HTMLElement>("[data-autofocus]") ?? focusables()[0];
      if (first) first.focus({ preventScroll: true });
      else {
        if (!container.hasAttribute("tabindex")) container.setAttribute("tabindex", "-1");
        container.focus({ preventScroll: true });
      }
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && onEscape) {
        onEscape();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || !container.contains(current))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (current === last || !container.contains(current))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      if (previous && document.contains(previous)) previous.focus({ preventScroll: true });
    };
    // onEscape cố ý không nằm trong deps: callback inline đổi mỗi lần render sẽ làm bẫy khởi động lại và nhảy tiêu điểm
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, ref]);
}
