"use client";

import { useEffect } from "react";

/**
 * Khóa cuộn trang phía sau khi có popup / hộp thoại / ngăn kéo đang mở.
 * - Đếm số khóa đang giữ: nhiều popup chồng nhau (vd. Dialog mở ConfirmDialog) chỉ mở khóa khi popup cuối cùng đóng,
 *   tránh lỗi popup trong đóng trước làm trang phía sau cuộn lại được.
 * - Khóa trên cả <html> và <body> (trang cuộn bằng phần tử nào cũng bị chặn), `overscroll-behavior: none`
 *   chặn cuộn xuyên qua (scroll chaining) khi danh sách trong popup cuộn tới đáy.
 * - Bù đúng bề rộng thanh cuộn vừa ẩn vào padding-right của body để bố cục không bị giật sang phải.
 */
let lockCount = 0;
let saved: { htmlOverflow: string; htmlOverscroll: string; bodyOverflow: string; bodyPaddingRight: string } | null = null;

export function lockScroll(): () => void {
  if (typeof document === "undefined") return () => {};
  const html = document.documentElement;
  const body = document.body;
  if (lockCount === 0) {
    const scrollbarWidth = window.innerWidth - html.clientWidth;
    saved = {
      htmlOverflow: html.style.overflow,
      htmlOverscroll: html.style.overscrollBehavior,
      bodyOverflow: body.style.overflow,
      bodyPaddingRight: body.style.paddingRight,
    };
    if (scrollbarWidth > 0) {
      const current = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${current + scrollbarWidth}px`;
    }
    html.style.overflow = "hidden";
    html.style.overscrollBehavior = "none";
    body.style.overflow = "hidden";
  }
  lockCount++;

  let released = false;
  return () => {
    if (released) return;
    released = true;
    lockCount = Math.max(0, lockCount - 1);
    if (lockCount === 0 && saved) {
      html.style.overflow = saved.htmlOverflow;
      html.style.overscrollBehavior = saved.htmlOverscroll;
      body.style.overflow = saved.bodyOverflow;
      body.style.paddingRight = saved.bodyPaddingRight;
      saved = null;
    }
  };
}

/** Khóa cuộn trang phía sau trong lúc `active` là true (tự mở khóa khi tắt hoặc khi component bị gỡ). */
export function useScrollLock(active: boolean) {
  useEffect(() => {
    if (!active) return;
    return lockScroll();
  }, [active]);
}
