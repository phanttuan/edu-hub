"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { installTeachingPlanBackGuard } from "./teaching-plan-back-guard";

export interface UnsavedLeaveGuardOptions {
  dirty: boolean;
  title: string;
  message: string;
  confirmText: string;
  cancelText?: string;
}

/**
 * Chặn mọi đường rời trang khi biểu mẫu còn thay đổi chưa lưu:
 * - Bấm liên kết nội bộ (`<a href>` ở sidebar, thanh đầu, thông báo, breadcrumb…)
 * - Bấm nút Quay lại (Back) của trình duyệt (`popstate`)
 * - Đóng tab / tải lại trang (`beforeunload`)
 * Trả về `confirmLeave()` để dùng cho điều hướng bằng code hoặc `beforeNavigate` của `CourseShell`.
 */
export function useUnsavedLeaveGuard({
  dirty,
  title,
  message,
  confirmText,
  cancelText,
}: UnsavedLeaveGuardOptions): () => Promise<boolean> {
  const router = useRouter();
  const confirm = useConfirm();

  const dirtyRef = useRef(dirty);
  useEffect(() => {
    dirtyRef.current = dirty;
  }, [dirty]);

  const confirmLeave = useCallback(async () => {
    if (!dirtyRef.current) return true;
    const ok = await confirm({
      title,
      message,
      confirmText,
      ...(cancelText ? { cancelText } : {}),
      tone: "warning",
    });
    if (ok) dirtyRef.current = false;
    return ok;
  }, [confirm, title, message, confirmText, cancelText]);

  const leaveRef = useRef(confirmLeave);
  useEffect(() => {
    leaveRef.current = confirmLeave;
  }, [confirmLeave]);

  const backGuardCleanup = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (dirty && !backGuardCleanup.current) {
      backGuardCleanup.current = installTeachingPlanBackGuard(
        window,
        () => dirtyRef.current,
        () => leaveRef.current(),
      );
    } else if (!dirty && backGuardCleanup.current) {
      backGuardCleanup.current();
      backGuardCleanup.current = null;
    }
  }, [dirty]);

  useEffect(
    () => () => {
      backGuardCleanup.current?.();
      backGuardCleanup.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      event.preventDefault();
      event.returnValue = "";
    };
    const onClickCapture = (event: MouseEvent) => {
      if (!dirtyRef.current || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!anchor || anchor.target === "_blank" || anchor.hasAttribute("download")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;

      event.preventDefault();
      event.stopPropagation();
      void leaveRef.current().then((ok) => {
        if (ok) router.push(url.pathname + url.search + url.hash);
      });
    };

    window.addEventListener("beforeunload", onBeforeUnload);
    document.addEventListener("click", onClickCapture, true);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      document.removeEventListener("click", onClickCapture, true);
    };
  }, [dirty, router]);

  return confirmLeave;
}
