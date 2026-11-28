"use client";

import Link from "next/link";
import { Compass } from "lucide-react";
import { LanguageSwitch, useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";

export default function NotFound() {
  const { t } = useI18n();
  usePageTitle(t("errors.notFoundTitle"));

  return (
    <main className="relative grid min-h-screen place-items-center bg-[#F6F8FB] px-4 py-16">
      <div className="absolute right-4 top-4">
        <LanguageSwitch />
      </div>
      <div className="w-full max-w-[460px] rounded-2xl border border-slate-200/70 bg-white p-8 text-center shadow-sm">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-blue-50 text-blue-600">
          <Compass className="h-7 w-7" aria-hidden />
        </span>
        <p className="mt-5 text-[13px] font-bold uppercase tracking-wide text-blue-600">{t("errors.notFoundBadge")}</p>
        <h1 className="mt-1 text-[24px] font-extrabold tracking-tight text-slate-900">{t("errors.notFoundTitle")}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-500">{t("errors.notFoundDesc")}</p>
        <Link
          href="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm shadow-brand/30 transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
        >
          {t("common.backHome")}
        </Link>
      </div>
    </main>
  );
}
