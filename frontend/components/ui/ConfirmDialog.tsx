"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { AlertTriangle, HelpCircle, Trash2, X, type LucideIcon } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { Button } from "./Button";
import { Dialog } from "./Dialog";

export type ConfirmTone = "danger" | "warning" | "primary";

export interface ConfirmOptions {
  title: string;
  /** Nội dung giải thích; chuỗi hoặc JSX (vd. in đậm tên đối tượng) */
  message?: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  tone?: ConfirmTone;
  icon?: LucideIcon;
}

type ConfirmFn = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmContext = createContext<ConfirmFn | null>(null);

const TONES: Record<ConfirmTone, { icon: LucideIcon; iconBox: string; button: string }> = {
  danger: {
    icon: Trash2,
    iconBox: "bg-red-50 text-red-600 ring-8 ring-red-50/60",
    button: "bg-red-600 hover:bg-red-700 focus-visible:ring-red-200 shadow-red-600/20",
  },
  warning: {
    icon: AlertTriangle,
    iconBox: "bg-amber-50 text-amber-600 ring-8 ring-amber-50/60",
    button: "bg-amber-500 hover:bg-amber-600 focus-visible:ring-amber-200 shadow-amber-500/20",
  },
  primary: {
    icon: HelpCircle,
    iconBox: "bg-brand-soft text-brand ring-8 ring-brand-soft/60",
    button: "bg-brand hover:bg-brand-hover focus-visible:ring-brand/30 shadow-brand/20",
  },
};

/**
 * Hộp xác nhận dùng chung thay cho window.confirm():
 *   const confirm = useConfirm();
 *   if (!(await confirm({ title: "Xóa topic?", tone: "danger" }))) return;
 * Đóng (= Hủy) khi bấm ra ngoài, nút X hoặc phím Esc; Enter để đồng ý.
 */
export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();
  const [options, setOptions] = useState<ConfirmOptions | null>(null);
  const resolverRef = useRef<((value: boolean) => void) | null>(null);
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  const confirm = useCallback<ConfirmFn>((opts) => {
    // Hộp cũ chưa trả lời → coi như Hủy
    resolverRef.current?.(false);
    setOptions(opts);
    return new Promise<boolean>((resolve) => {
      resolverRef.current = resolve;
    });
  }, []);

  const close = useCallback((result: boolean) => {
    resolverRef.current?.(result);
    resolverRef.current = null;
    setOptions(null);
  }, []);

  useEffect(() => {
    if (!options) return;
    // Nhớ phần tử đang focus để trả lại khi đóng hộp (vd. nút "Xóa điểm" trong popup sửa điểm)
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Thao tác nguy hiểm: focus nút Hủy để Enter vô tình không xóa dữ liệu
    // Mở bằng chuột thì không hiện vòng focus (trông như nút đã được chọn sẵn); mở bằng bàn phím vẫn hiện như cũ
    const keyboardOpened = opener?.matches(":focus-visible") ?? false;
    (options.tone === "danger" ? cancelRef : confirmRef).current?.focus({ focusVisible: keyboardOpened } as FocusOptions);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(false);
        return;
      }
      // CS-57: giữ tiêu điểm trong hộp xác nhận — Tab / Shift+Tab xoay vòng, không lọt ra trang phía sau
      if (e.key !== "Tab" || !dialogRef.current) return;
      const items = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>('button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const current = document.activeElement;
      if (e.shiftKey && (current === first || !dialogRef.current.contains(current))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (current === last || !dialogRef.current.contains(current))) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
      if (opener && document.contains(opener)) opener.focus();
    };
  }, [options, close]);

  const tone = TONES[options?.tone ?? "primary"];
  const Icon = options?.icon ?? tone.icon;

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      {options && (
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
          <button
            type="button"
            aria-label={t("common.close")}
            tabIndex={-1}
            onClick={() => close(false)}
            className="animate-[confirmFade_150ms_ease-out] absolute inset-0 cursor-default bg-slate-900/50 backdrop-blur-[3px]"
          />
          <div
            ref={dialogRef}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            aria-describedby={options.message ? "confirm-message" : undefined}
            className="animate-[confirmPop_180ms_cubic-bezier(0.16,1,0.3,1)] relative w-full max-w-[420px] rounded-2xl bg-white p-6 shadow-2xl shadow-slate-900/25"
          >
            <button
              type="button"
              onClick={() => close(false)}
              aria-label={t("common.close")}
              className="absolute right-3.5 top-3.5 grid h-8 w-8 place-items-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-4 w-4" />
            </button>

            <div className="flex flex-col items-center text-center">
              <div className={`grid h-14 w-14 place-items-center rounded-full ${tone.iconBox}`}>
                <Icon className="h-6 w-6" />
              </div>
              <h2 id="confirm-title" className="mt-5 text-balance text-[18px] font-bold leading-snug text-slate-900">
                {options.title}
              </h2>
              {options.message && (
                /* Căn giữa + cân dòng: các dòng dài gần bằng nhau, không giãn khoảng trắng như căn đều trong hộp hẹp,
                   không rớt 1 chữ lẻ xuống dòng cuối */
                <div
                  id="confirm-message"
                  className="mx-auto mt-2 max-w-[340px] text-balance text-center text-[14px] leading-relaxed text-slate-600"
                >
                  {options.message}
                </div>
              )}
            </div>

            <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row">
              <button
                ref={cancelRef}
                type="button"
                onClick={() => close(false)}
                className="flex-1 rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-[14px] font-semibold text-slate-700 transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-slate-100"
              >
                {options.cancelText ?? t("common.cancel")}
              </button>
              <button
                ref={confirmRef}
                type="button"
                onClick={() => close(true)}
                className={`flex-1 rounded-xl px-4 py-2.5 text-[14px] font-semibold text-white shadow-md transition focus-visible:outline-none focus-visible:ring-4 ${tone.button}`}
              >
                {options.confirmText ?? t("common.agree")}
              </button>
            </div>
          </div>
        </div>
      )}
    </ConfirmContext.Provider>
  );
}

/**
 * Hộp xác nhận dạng điều khiển (controlled) — dùng khi cần giữ hộp mở trong lúc chờ thao tác chạy xong
 * (nút đồng ý hiện vòng quay, không đóng được giữa chừng). Trường hợp đơn giản dùng `useConfirm()`.
 *
 *   <ConfirmDialog open={!!target} title="Xóa chủ đề?" tone="danger" loading={deleting}
 *                  onConfirm={doDelete} onCancel={() => setTarget(null)} />
 */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmText,
  cancelText,
  tone = "primary",
  loading = false,
  onConfirm,
  onCancel,
}: Omit<ConfirmOptions, "icon"> & {
  open: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      role="alertdialog"
      size="sm"
      dismissible={!loading}
      title={title}
      description={message}
      footer={
        <>
          {/* Thao tác nguy hiểm: tiêu điểm đầu ở nút Hủy để Enter vô tình không xóa dữ liệu */}
          <Button variant="secondary" onClick={onCancel} disabled={loading} data-autofocus={tone === "danger" || undefined}>
            {cancelText ?? t("common.cancel")}
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            className={tone === "warning" ? "bg-warning hover:bg-amber-800" : undefined}
            onClick={onConfirm}
            loading={loading}
            data-autofocus={tone !== "danger" || undefined}
          >
            {confirmText ?? t("common.agree")}
          </Button>
        </>
      }
    />
  );
}

export function useConfirm(): ConfirmFn {
  const ctx = useContext(ConfirmContext);
  if (!ctx) throw new Error("useConfirm phải dùng bên trong <ConfirmProvider>");
  return ctx;
}
