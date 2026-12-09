import type { Metadata } from "next";
import Link from "next/link";
import { Compass } from "lucide-react";
import { LanguageSwitch } from "@/lib/i18n";
import { dictionaryOf, getRequestLocale } from "@/lib/i18n/server";
import { PageTitle, T } from "./components/common/I18nText";

export async function generateMetadata(): Promise<Metadata> {
  const dict = dictionaryOf(await getRequestLocale());
  // Next tự gắn <meta name="robots" content="noindex"> cho trang 404 — không khai báo lại để khỏi trùng thẻ
  return { title: dict.errors.notFoundTitle, robots: null };
}

/**
 * NC-C5: trang 404 là Server Component (Next gửi not-found gốc kèm MỌI trang — càng ít mã máy khách càng tốt);
 * chỉ phần chữ theo ngôn ngữ và nút đổi ngôn ngữ chạy ở máy khách.
 */
export default function NotFound() {
  return (
    <main className="relative grid min-h-screen place-items-center bg-app px-4 py-16">
      <PageTitle k="errors.notFoundTitle" />
      <div className="absolute right-4 top-4">
        <LanguageSwitch />
      </div>
      <div className="w-full max-w-[460px] rounded-2xl border border-slate-200/70 bg-white p-8 text-center shadow-sm">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-brand-soft text-brand">
          <Compass className="h-7 w-7" aria-hidden />
        </span>
        <p className="mt-5 text-[13px] font-bold uppercase tracking-wide text-brand">
          <T k="errors.notFoundBadge" />
        </p>
        <h1 className="mt-1 text-[24px] font-extrabold tracking-tight text-slate-900">
          <T k="errors.notFoundTitle" />
        </h1>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-500 text-balance">
          <T k="errors.notFoundDesc" />
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm shadow-brand/30 transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
        >
          <T k="common.backHome" />
        </Link>
      </div>
    </main>
  );
}
