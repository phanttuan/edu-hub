"use client";

import { useEffect, useId, useRef } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { useI18n } from "@/lib/i18n";

/**
 * Modal nền dùng chung: click backdrop / nút X / phím ESC để đóng; giữ tiêu điểm bàn phím bên trong khi mở
 * và trả về nút đã mở khi đóng.
 * Render qua portal vào <body>: phần tử position: fixed nằm trong vùng đang có transform / animation
 * (vd. <main class="page-enter"> lúc chuyển trang) sẽ lấy vùng đó làm gốc tọa độ → modal lệch, bị cắt góc.
 */
export default function Modal({
  open,
  onClose,
  title,
  children,
  widthClass = "max-w-[520px]",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  widthClass?: string;
}) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useFocusTrap(dialogRef, open);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("common.closeDialog")}
        onClick={onClose}
        className="absolute inset-0 bg-slate-900/45 backdrop-blur-[2px]"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={`relative w-full ${widthClass} overflow-hidden rounded-2xl bg-white shadow-2xl shadow-slate-900/20`}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h3 id={titleId} className="text-[16px] font-bold text-slate-900">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("common.close")}
            className="grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="px-5 py-4">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
