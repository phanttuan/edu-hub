"use client";

import { useEffect, useRef } from "react";

/**
 * Phần tử được focus gần nhất NẰM NGOÀI popup — để biết nút nào đã mở popup kể cả khi popup
 * tự focus một ô (autoFocus) trước khi hook kịp ghi nhớ.
 */
let lastOutsideFocus: HTMLElement | null = null;
if (typeof document !== "undefined") {
  document.addEventListener(
    "focusin",
    (e) => {
      const el = e.target;
      if (el instanceof HTMLElement && !el.closest('[role="dialog"], [role="alertdialog"]')) lastOutsideFocus = el;
    },
    true,
  );
}

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Quản lý focus chuẩn cho hộp thoại (popup) khi dùng bàn phím / trình đọc màn hình:
 *  - mở: đưa focus vào popup (giữ nguyên nếu popup đã tự focus một ô, vd. ô nhập điểm);
 *  - Tab / Shift+Tab: chạy vòng trong popup, không lọt ra trang phía sau;
 *  - đóng: trả focus về đúng phần tử đã mở popup.
 * Gắn ref trả về vào phần tử có role="dialog".
 */
export function useDialogFocus<T extends HTMLElement = HTMLDivElement>(active = true) {
  const ref = useRef<T>(null);

  useEffect(() => {
    if (!active) return;
    const dialog = ref.current;
    if (!dialog) return;
    const current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Popup đã tự focus ô bên trong (autoFocus) → nút mở là phần tử ngoài popup được focus gần nhất
    const opener = current && !dialog.contains(current) ? current : lastOutsideFocus;

    // Chờ một nhịp để các ô autoFocus trong popup kịp nhận focus trước
    const raf = requestAnimationFrame(() => {
      if (dialog.contains(document.activeElement)) return;
      // Ưu tiên ô được đánh dấu data-autofocus (vd. ô tiêu đề), sau đó mới tới phần tử đầu tiên
      const first = dialog.querySelector<HTMLElement>("[data-autofocus]") ?? dialog.querySelector<HTMLElement>(FOCUSABLE);
      if (first) first.focus();
      else {
        dialog.tabIndex = -1;
        dialog.focus();
      }
    });

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Tab") return;
      const activeDialog = document.activeElement?.closest('[role="dialog"], [role="alertdialog"]');
      if (activeDialog && activeDialog !== dialog && !dialog.contains(activeDialog)) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || !dialog.contains(current))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (current === last || !dialog.contains(current))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKey);
      // Trả focus về nút đã mở popup (nếu nút đó vẫn còn trên trang)
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [active]);

  return ref;
}
