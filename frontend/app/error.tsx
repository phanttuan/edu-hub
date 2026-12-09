"use client";

import { useEffect } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { LanguageSwitch, useI18n } from "@/lib/i18n";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useI18n();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="relative grid min-h-screen place-items-center bg-[#F6F8FB] px-4 py-16">
      <div className="absolute right-4 top-4">
        <LanguageSwitch />
      </div>
      <div className="w-full max-w-[460px] rounded-2xl border border-slate-200/70 bg-white p-8 text-center shadow-sm" role="alert">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-50 text-amber-600">
          <TriangleAlert className="h-7 w-7" aria-hidden />
        </span>
        <h1 className="mt-5 text-[24px] font-extrabold tracking-tight text-slate-900">{t("errors.globalTitle")}</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-500 text-balance">{t("errors.globalDesc")}</p>
        {error.digest && <p className="mt-2 text-[12px] text-slate-500">{t("errors.errorCode", { code: error.digest })}</p>}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={reset}
            className="rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm shadow-brand/30 transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
          >
            {t("common.retry")}
          </button>
          <Link
            href="/"
            className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-[14px] font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            {t("common.backHome")}
          </Link>
        </div>
      </div>
    </main>
  );
}
