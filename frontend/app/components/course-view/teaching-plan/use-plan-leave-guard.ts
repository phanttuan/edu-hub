"use client";

import { useCallback, useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { installTeachingPlanBackGuard } from "@/lib/teaching-plan-back-guard";
import { translate } from "@/lib/i18n";

/**
 * Chặn rời trang khi bản đề xuất chưa áp dụng: hỏi lại trước khi bấm liên kết nội bộ / nút quay lại của trình duyệt,
 * cảnh báo của trình duyệt khi đóng tab. Trả `leave()` — true nếu được phép rời (dùng cho `beforeNavigate` của CourseShell).
 */
export function usePlanLeaveGuard(dirty: boolean, uncertain: boolean): () => Promise<boolean> {
  const router = useRouter();
  const confirm = useConfirm();

  const leave = useCallback(
    async () =>
      !dirty ||
      (await confirm({
        title: translate("teachingPlan.leaveTitle"),
        message: uncertain ? translate("teachingPlan.leaveUncertainMsg") : translate("teachingPlan.leaveDirtyMsg"),
        confirmText: translate("teachingPlan.leaveConfirm"),
        tone: "warning",
      })),
    [dirty, uncertain, confirm],
  );

  const leaveRef = useRef(leave);
  const dirtyRef = useRef(dirty);
  const backGuardCleanup = useRef<(() => void) | null>(null);
  useEffect(() => {
    leaveRef.current = leave;
    dirtyRef.current = dirty;
    if (dirty && !backGuardCleanup.current) {
      backGuardCleanup.current = installTeachingPlanBackGuard(
        window,
        () => dirtyRef.current,
        () => leaveRef.current(),
      );
    }
  }, [dirty, leave]);
  useEffect(
    () => () => {
      backGuardCleanup.current?.();
      backGuardCleanup.current = null;
    },
    [],
  );

  useEffect(() => {
    if (!dirty) return;
    const unload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    const click = (event: MouseEvent) => {
      const anchor = (event.target as Element).closest?.("a[href]") as HTMLAnchorElement | null;
      if (
        !anchor ||
        anchor.target === "_blank" ||
        event.ctrlKey ||
        event.metaKey ||
        anchor.origin !== location.origin ||
        anchor.href === location.href
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      void leave().then((ok) => {
        if (ok) router.push(anchor.href);
      });
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
    };
  }, [dirty, leave, router]);

  return leave;
}
