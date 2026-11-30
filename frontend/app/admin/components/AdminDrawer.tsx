"use client";

import { useEffect, useId } from "react";
import { createPortal } from "react-dom";
import { ShieldCheck, X } from "lucide-react";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import { useI18n } from "@/lib/i18n";

export default function AdminDrawer({
  title,
  onClose,
  busy,
  children,
}: {
  title: string;
  onClose: () => void;
  busy: boolean;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const ref = useDialogFocus<HTMLElement>();

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !busy &&
        !document.querySelector('[role="alertdialog"]')
      )
        onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose, busy]);

  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[100] flex justify-end">
      <button
        type="button"
        tabIndex={-1}
        aria-label={t("admin.drawerClose")}
        disabled={busy}
        onClick={onClose}
        className="absolute inset-0 animate-[confirmFade_180ms_ease-out] bg-slate-950/40 backdrop-blur-sm"
      />
      <aside
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="admin-drawer relative flex h-dvh w-full max-w-[520px] flex-col bg-white shadow-2xl shadow-slate-950/20"
      >
        <header className="flex items-center justify-between border-b border-slate-100 px-6 py-5">
          <div>
            <p className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.18em] text-indigo-500">
              <ShieldCheck className="h-3.5 w-3.5" /> {t("nav.systemAdmin")}
            </p>
            <h2 id={titleId} className="text-lg font-bold text-slate-900">
              {title}
            </h2>
          </div>
          <button
            type="button"
            aria-label={t("admin.drawerClose")}
            disabled={busy}
            onClick={onClose}
            className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-500 transition hover:bg-slate-200 focus-visible:outline-2 focus-visible:outline-indigo-500 disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </header>
        <div className="flex-1 overflow-y-auto overscroll-contain p-6">
          <div className="space-y-5">{children}</div>
        </div>
        <div className="border-t border-slate-100 bg-slate-50 px-6 py-3 text-xs text-slate-500">
          {t("admin.drawerAuditNote")}
        </div>
      </aside>
    </div>,
    document.body,
  );
}
