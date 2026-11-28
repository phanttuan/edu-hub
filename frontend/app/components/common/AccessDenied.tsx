"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldAlert, Home, LogIn, LayoutDashboard, RotateCcw } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export interface AccessDeniedProps {
  title?: string;
  message?: string;
  backHref?: string;
  backLabel?: string;
  showHomeButton?: boolean;
  variant?: "page" | "inline";
  onRetry?: () => void;
}

export default function AccessDenied({
  title,
  message,
  backHref,
  backLabel,
  showHomeButton,
  variant = "page",
  onRetry,
}: AccessDeniedProps) {
  const { t } = useI18n();
  const [currentUser, setCurrentUser] = useState<{ role?: string } | null>(null);

  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const raw = localStorage.getItem("user");
        if (raw) {
          setCurrentUser(JSON.parse(raw));
        }
      } catch {}
    });
    return () => {
      cancelled = true;
    };
  }, []);

  let dashboardHref = "/student";
  if (currentUser?.role === "ADMIN") {
    dashboardHref = "/admin";
  } else if (currentUser?.role === "TEACHER") {
    dashboardHref = "/teacher";
  }

  if (variant === "inline") {
    return (
      <div
        role="alert"
        className="mx-auto my-6 w-full max-w-xl rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm sm:p-8"
      >
        <span className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600">
          <ShieldAlert className="h-6 w-6" aria-hidden />
        </span>
        <h2 className="text-lg font-bold text-slate-900">{title ?? t("errors.forbiddenInlineTitle")}</h2>
        <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-slate-600 [text-wrap:pretty]">
          {message || t("errors.forbiddenInlineDesc")}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-[13.5px] font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden /> {t("common.retry")}
            </button>
          )}
          <Link
            href={backHref || dashboardHref}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-[13.5px] font-semibold text-brand-foreground shadow-sm transition hover:bg-brand-hover"
          >
            <LayoutDashboard className="h-4 w-4" aria-hidden />
            {backLabel || t("common.backToMyPage")}
          </Link>
          {showHomeButton && (
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-[13.5px] font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Home className="h-4 w-4" aria-hidden /> {t("common.backHome")}
            </Link>
          )}
        </div>
      </div>
    );
  }

  const isAuth = !!currentUser;
  const primaryHref = isAuth ? (backHref || dashboardHref) : "/login";
  const primaryLabel = isAuth ? (backLabel || t("common.backToMyPage")) : t("nav.login");

  return (
    <div className="w-full max-w-xl mx-auto bg-white rounded-3xl border border-slate-200/90 shadow-[0_20px_60px_rgba(15,23,42,0.08)] p-7 sm:p-10 text-center animate-in fade-in zoom-in-95 duration-300">
      <div className="w-20 h-20 bg-gradient-to-b from-rose-50 to-rose-100/70 border border-rose-200/80 rounded-3xl flex items-center justify-center mx-auto mb-6 text-rose-600 shadow-lg shadow-rose-500/10">
        <ShieldAlert className="w-10 h-10" />
      </div>

      <h1 className="text-xl sm:text-2xl lg:text-[26px] font-bold text-rose-600 tracking-tight mb-3 [text-wrap:balance]">
        {title ?? t("errors.forbiddenPageTitle")}
      </h1>

      <p className="text-sm md:text-base text-slate-600 mb-8 leading-relaxed max-w-lg mx-auto [text-wrap:pretty]">
        {message || t("errors.forbiddenPageDesc")}
      </p>

      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
        <Link
          href={primaryHref}
          className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold bg-brand hover:bg-brand-hover text-brand-foreground transition-all shadow-md shadow-brand/25 cursor-pointer active:scale-[0.98]"
        >
          {isAuth ? (
            <>
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span>{primaryLabel}</span>
            </>
          ) : (
            <>
              <LogIn className="w-4 h-4 shrink-0" />
              <span>{primaryLabel}</span>
            </>
          )}
        </Link>

        {(showHomeButton ?? true) && (
          <Link
            href="/"
            className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700 transition-all shadow-xs cursor-pointer active:scale-[0.98]"
          >
            <Home className="w-4 h-4 shrink-0" />
            <span>{t("common.backHome")}</span>
          </Link>
        )}
      </div>
    </div>
  );
}
