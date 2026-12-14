"use client";

import { useEffect } from "react";
import { X } from "lucide-react";
import { useScrollLock } from "@/lib/use-scroll-lock";

/** Cửa sổ phóng to xem chi tiết ảnh khi người dùng bấm vào ảnh trong trình soạn thảo hoặc nội dung hiển thị */
export default function ImageLightbox({
  src,
  alt,
  closeLabel,
  onClose,
}: {
  src: string | null;
  alt?: string;
  closeLabel: string;
  onClose: () => void;
}) {
  useScrollLock(Boolean(src));

  useEffect(() => {
    if (!src) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [src, onClose]);

  if (!src) return null;

  return (
    /* eslint-disable-next-line jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt || closeLabel}
      onClick={onClose}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/85 p-6 backdrop-blur-xs sm:p-12"
    >
      <button
        type="button"
        onClick={onClose}
        aria-label={closeLabel}
        title={closeLabel}
        className="fixed right-4 top-4 grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-white/15 text-white transition hover:bg-white/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60 sm:right-6 sm:top-6"
      >
        <X className="h-5 w-5" aria-hidden />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element, jsx-a11y/click-events-have-key-events, jsx-a11y/no-noninteractive-element-interactions */}
      <img
        src={src}
        alt={alt ?? ""}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[calc(100vh-5rem)] max-w-[calc(100vw-3rem)] rounded-xl bg-white/5 object-contain shadow-2xl"
      />
    </div>
  );
}
