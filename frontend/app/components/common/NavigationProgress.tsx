"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";

const START_EVENT = "app:navigation-start";
/** An toàn: không bao giờ treo thanh tiến trình quá lâu (vd. điều hướng bị hủy) */
const MAX_VISIBLE_MS = 15_000;

/**
 * Báo bắt đầu chuyển trang (vd. bấm thông báo) → hiện ngay thanh tiến trình mảnh ở đầu trang,
 * để người dùng biết hệ thống đang mở trang thay vì tưởng bấm không ăn.
 * Chỉ gọi khi chuyển sang đường dẫn KHÁC trang hiện tại (thanh tự tắt khi pathname đổi).
 */
export function startNavigationProgress() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(START_EVENT));
}

type Phase = "idle" | "loading" | "done";

/** Gắn một lần ở layout gốc (tồn tại xuyên suốt các lần chuyển trang) */
export default function NavigationProgress() {
  const pathname = usePathname();
  const { t } = useI18n();
  const [phase, setPhase] = useState<Phase>("idle");
  const [startPath, setStartPath] = useState<string | null>(null);
  const timers = useRef<number[]>([]);

  const clearTimers = () => {
    timers.current.forEach((id) => window.clearTimeout(id));
    timers.current = [];
  };

  useEffect(() => {
    const onStart = () => {
      clearTimers();
      setStartPath(window.location.pathname);
      setPhase("loading");
      timers.current.push(window.setTimeout(() => setPhase("idle"), MAX_VISIBLE_MS));
    };
    window.addEventListener(START_EVENT, onStart);
    return () => {
      window.removeEventListener(START_EVENT, onStart);
      clearTimers();
    };
  }, []);

  // Trang mới đã hiển thị (pathname đổi) → chạy nốt tới 100% rồi ẩn
  if (phase === "loading" && startPath !== null && pathname !== startPath) {
    setStartPath(null);
    setPhase("done");
  }
  useEffect(() => {
    if (phase !== "done") return;
    const timer = window.setTimeout(() => setPhase("idle"), 350);
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === "idle") return null;
  return (
    <div
      role="progressbar"
      aria-label={t("common.openingPage")}
      aria-busy={phase === "loading"}
      className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-[3px]"
    >
      <div
        className={`h-full bg-brand shadow-[0_0_8px_rgba(37,99,235,0.6)] ${
          phase === "loading"
            ? "animate-[navProgress_8s_cubic-bezier(0.1,0.7,0.3,1)_forwards]"
            : "w-full opacity-0 transition-opacity duration-300"
        }`}
      />
    </div>
  );
}
