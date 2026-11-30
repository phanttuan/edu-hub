"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useFocusTrap } from "@/lib/use-focus-trap";
import { useI18n } from "@/lib/i18n";
import { cn } from "./cn";

const WIDTH = { sm: "max-w-[420px]", md: "max-w-[560px]", lg: "max-w-[760px]", xl: "max-w-[1040px]" } as const;

export interface DialogProps {
  open: boolean;
  /** Gọi khi người dùng đóng: Esc, bấm nền mờ (nếu `dismissible`), nút X */
  onClose: () => void;
  title: ReactNode;
  /** Mô tả ngắn dưới tiêu đề — được gắn `aria-describedby` */
  description?: ReactNode;
  children?: ReactNode;
  /** Vùng nút cuối hộp thoại (thường là <Button>) */
  footer?: ReactNode;
  size?: keyof typeof WIDTH;
  /**
   * Cho phép đóng bằng nền mờ / Esc / nút X (mặc định true). Đặt false khi đang lưu dữ liệu
   * để người dùng không đóng giữa chừng.
   */
  dismissible?: boolean;
  /** `alertdialog` cho hộp cần người dùng trả lời ngay (xác nhận xóa…) */
  role?: "dialog" | "alertdialog";
  className?: string;
}

/**
 * Hộp thoại dùng chung (NC-C2) theo mẫu WAI-ARIA dialog:
 * - `role="dialog"` + `aria-modal` + `aria-labelledby` / `aria-describedby`;
 * - giữ tiêu điểm trong hộp (Tab xoay vòng), Esc để đóng, trả tiêu điểm về nút đã mở khi đóng (`useFocusTrap`);
 * - khóa cuộn trang phía sau; vẽ qua portal nên không bị cha `overflow-hidden` cắt.
 * Ô cần tiêu điểm đầu tiên: đặt `autoFocus` (hook không cướp lại tiêu điểm).
 *
 *   <Dialog open={open} onClose={() => setOpen(false)} title="Đổi tên chủ đề"
 *           footer={<><Button variant="secondary" onClick={close}>Hủy</Button><Button onClick={save}>Lưu</Button></>}>
 *     …nội dung…
 *   </Dialog>
 */
export function Dialog({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  dismissible = true,
  role = "dialog",
  className,
}: DialogProps) {
  const { t } = useI18n();
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    // Portal chỉ dựng sau khi gắn vào trình duyệt (document chưa có khi dựng phía máy chủ)
    queueMicrotask(() => setMounted(true));
  }, []);

  useFocusTrap(panelRef, open && mounted, dismissible ? onClose : undefined);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  if (!open || !mounted) return null;

  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      <div
        aria-hidden
        onClick={dismissible ? onClose : undefined}
        className="absolute inset-0 animate-[confirmFade_150ms_ease-out] bg-slate-900/50 backdrop-blur-[3px]"
      />
      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        className={cn(
          "relative flex max-h-[calc(100vh-2rem)] w-full flex-col overflow-hidden rounded-card bg-white shadow-2xl shadow-slate-900/25",
          "animate-[confirmPop_180ms_cubic-bezier(0.16,1,0.3,1)]",
          WIDTH[size],
          className,
        )}
      >
        <div className="flex items-start gap-3 border-b border-line px-6 py-4">
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-[17px] font-bold leading-snug text-slate-900">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-[13.5px] leading-relaxed text-muted">
                {description}
              </p>
            )}
          </div>
          {dismissible && (
            <button
              type="button"
              onClick={onClose}
              aria-label={t("common.closeDialog")}
              className="-mr-2 grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-200"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          )}
        </div>
        {children !== undefined && <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>}
        {footer && <div className="flex flex-wrap justify-end gap-2.5 border-t border-line bg-slate-50/60 px-6 py-3.5">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
