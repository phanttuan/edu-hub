"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Khối "dính" khi cuộn, nằm giữa chiều cao màn hình: ở đầu trang vẫn đứng đúng chỗ như bình thường, cuộn xuống thì
 * neo ở giữa (không sát mép trên dưới thanh điều hướng 6rem). Chiều cao khối đổi khi mở / thu gọn nhóm nên đo lại
 * bằng ResizeObserver và đưa vào biến CSS.
 */
export default function StickyCenter({ children, className = "" }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => el.style.setProperty("--sticky-h", `${el.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div
      ref={ref}
      className={`sticky max-h-[calc(100vh-7rem)] overflow-y-auto ${className}`}
      style={{ top: "max(6rem, calc(50vh - var(--sticky-h, 0px) / 2))" }}
    >
      {children}
    </div>
  );
}
