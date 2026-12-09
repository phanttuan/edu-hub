"use client";

import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CalendarCheck, FileText, LifeBuoy, ShieldCheck, type LucideIcon } from "lucide-react";
import Navbar from "../common/Navbar";
import Footer from "../common/Footer";
import LegalToc from "./LegalToc";
import { useI18n, useLocalizedHref } from "@/lib/i18n";
import { LEGAL_EFFECTIVE_DATE } from "./legal-meta";

export { LEGAL_EFFECTIVE_DATE };

/** Một ý chính của văn bản, hiện thành thẻ tóm tắt ngay dưới phần đầu trang */
export interface LegalHighlight {
  icon: LucideIcon;
  title: string;
  text: string;
}

export interface LegalSection {
  id: string;
  title: string;
  body: React.ReactNode;
}


/** Email tiếp nhận yêu cầu về điều khoản / dữ liệu cá nhân (cấu hình qua NEXT_PUBLIC_SUPPORT_EMAIL) */
export const SUPPORT_EMAIL = process.env.NEXT_PUBLIC_SUPPORT_EMAIL?.trim() || "";

/** Khối "Liên hệ" dùng chung: có email thì hiện email, chưa cấu hình thì hướng về quản trị viên của đơn vị */
export function ContactLine() {
  const { t } = useI18n();
  return SUPPORT_EMAIL ? (
    <>
      {t("legal.common.contactEmailPrefix")}
      <a href={`mailto:${SUPPORT_EMAIL}`} className="font-semibold text-blue-600 hover:underline">
        {SUPPORT_EMAIL}
      </a>
    </>
  ) : (
    <>{t("legal.common.contactAdminFallback")}</>
  );
}

export default function LegalDocument({
  current,
  title,
  intro,
  highlights,
  sections,
}: {
  current: "/terms" | "/privacy";
  title: string;
  intro: React.ReactNode;
  highlights: LegalHighlight[];
  sections: LegalSection[];
}) {
  const { t } = useI18n();
  const lh = useLocalizedHref();
  const documents = [
    {
      href: "/terms" as const,
      label: t("legal.common.termsLabel"),
      short: t("legal.common.termsShort"),
      summary: t("legal.common.termsSummary"),
      Icon: FileText,
    },
    {
      href: "/privacy" as const,
      label: t("legal.common.privacyLabel"),
      short: t("legal.common.privacyShort"),
      summary: t("legal.common.privacySummary"),
      Icon: ShieldCheck,
    },
  ];
  const other = documents.find((d) => d.href !== current)!;

  return (
    <div className="flex min-h-screen flex-col bg-[#EFF6FF] text-slate-900 selection:bg-brand selection:text-white">
      <Navbar />

      {/* Phần đầu */}
      <section className="relative overflow-hidden bg-[#060F22] text-white">
        <Image
          src="/images/legal-hero.webp"
          alt=""
          fill
          priority
          sizes="100vw"
          className="object-cover object-center"
        />
        <div aria-hidden className="absolute inset-0 bg-[#071634]/80" />
        <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-[#060F22]/75 via-transparent to-[#060F22]/85" />

        <div className="relative mx-auto flex max-w-[1400px] flex-col items-center px-4 pb-24 pt-[124px] text-center sm:px-6 lg:px-8 lg:pt-[136px]">
          <p className="inline-flex items-center gap-3 text-[13px] font-bold uppercase tracking-[0.18em] text-sky-300">
            <span className="h-px w-8 bg-sky-300/70" aria-hidden />
            {t("legal.common.badge")}
            <span className="h-px w-8 bg-sky-300/70" aria-hidden />
          </p>
          <h1 className="mt-4 max-w-[980px] text-[34px] font-extrabold leading-[1.15] tracking-tight text-balance drop-shadow-[0_2px_16px_rgba(0,0,0,0.5)] sm:text-[46px] xl:text-[54px]">
            {title}
          </h1>
          <div className="mt-5 max-w-[780px] text-[16px] leading-[1.75] text-slate-200 text-pretty sm:text-balance sm:text-[18px]">{intro}</div>

          {/* Chuyển qua lại giữa hai văn bản */}
          <nav
            aria-label={t("legal.common.navAria")}
            className="mt-8 inline-flex rounded-full border border-white/15 bg-white/10 p-1.5 backdrop-blur-md"
          >
            {documents.map(({ href, label, short, Icon }) => {
              const active = href === current;
              return (
                <Link
                  key={href}
                  href={lh(href)}
                  aria-current={active ? "page" : undefined}
                  className={`inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-[14px] font-semibold transition sm:px-6 sm:text-[15px] ${
                    active ? "bg-white text-blue-700 shadow-lg shadow-slate-950/20" : "text-slate-200 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden />
                  <span className="sm:hidden">{short}</span>
                  <span className="hidden sm:inline">{label}</span>
                </Link>
              );
            })}
          </nav>
          <p className="mt-5 inline-flex items-center gap-2 text-[14px] font-medium text-slate-300">
            <CalendarCheck className="h-4 w-4 text-sky-300" aria-hidden />
            {t("legal.common.effectiveFrom", { date: LEGAL_EFFECTIVE_DATE })}
          </p>
        </div>
      </section>

      <main className="relative mx-auto w-full max-w-[1400px] flex-1 px-4 pb-16 sm:px-6 lg:px-8">
        {/* Ý chính */}
        <ul className="-mt-12 grid grid-cols-1 gap-4 md:grid-cols-3 md:gap-5">
          {highlights.map(({ icon: Icon, title: itemTitle, text }) => (
            <li
              key={itemTitle}
              className="flex items-start gap-4 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-[0_10px_30px_rgba(15,23,42,0.10)]"
            >
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
                <Icon className="h-[22px] w-[22px]" aria-hidden />
              </span>
              <div className="min-w-0">
                <p className="text-[16.5px] font-extrabold leading-snug tracking-tight text-slate-900">{itemTitle}</p>
                <p className="mt-1 text-[14.5px] leading-relaxed text-slate-600">{text}</p>
              </div>
            </li>
          ))}
        </ul>

        {/* Hai cột */}
        <div className="mt-8 grid grid-cols-1 gap-6 lg:grid-cols-[300px_minmax(0,1fr)] lg:gap-8">
          <LegalToc sections={sections.map(({ id, title: sectionTitle }) => ({ id, title: sectionTitle }))} />

          <div className="min-w-0 space-y-5">
            <article className="rounded-2xl border border-slate-200/70 bg-white px-5 py-2 shadow-[0_1px_2px_rgba(15,23,42,0.04)] sm:px-10 sm:py-4 xl:px-14">
              {sections.map((s, index) => (
                <section key={s.id} id={s.id} className="scroll-mt-24 border-b border-slate-100 py-8 last:border-0">
                  <h2 className="flex items-start gap-3.5 text-[21px] font-extrabold leading-snug tracking-tight text-slate-900 sm:text-[23px]">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-brand text-[15px] font-bold tabular-nums text-white shadow-sm shadow-brand/30">
                      {index + 1}
                    </span>
                    <span className="pt-0.5">{s.title}</span>
                  </h2>
                  <div className="mt-4 space-y-3.5 text-[16.5px] leading-[1.85] text-slate-600 sm:pl-[50px] [&_li]:ml-5 [&_li]:list-disc [&_li]:pl-1.5 [&_li]:marker:text-blue-400 [&_strong]:font-semibold [&_strong]:text-slate-800 [&_ul]:space-y-2.5">
                    {s.body}
                  </div>
                </section>
              ))}
            </article>

            {/* Cuối nội dung */}
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              <Link
                href={lh(other.href)}
                className="group flex items-center gap-4 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition hover:border-blue-200 hover:shadow-md"
              >
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600 ring-1 ring-blue-100">
                  <other.Icon className="h-[22px] w-[22px]" aria-hidden />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[12px] font-bold uppercase tracking-wider text-slate-500">
                    {t("legal.common.relatedDoc")}
                  </span>
                  <span className="mt-0.5 block text-[16px] font-extrabold tracking-tight text-slate-900 group-hover:text-blue-700">
                    {other.label}
                  </span>
                  <span className="mt-0.5 block text-[14px] leading-relaxed text-slate-600">{other.summary}</span>
                </span>
                <ArrowRight className="h-5 w-5 shrink-0 text-blue-600 transition group-hover:translate-x-0.5" aria-hidden />
              </Link>

              <div className="flex items-center gap-4 rounded-2xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-sky-50 text-sky-600 ring-1 ring-sky-100">
                  <LifeBuoy className="h-[22px] w-[22px]" aria-hidden />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold uppercase tracking-wider text-slate-500">
                    {t("legal.common.supportBadge")}
                  </p>
                  <p className="mt-0.5 text-[16px] font-extrabold tracking-tight text-slate-900">
                    {t("legal.common.needHelp")}
                  </p>
                  <p className="mt-0.5 text-[14px] leading-relaxed text-slate-600">
                    {t("legal.common.contactPrefix")}
                    <ContactLine />.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      <Footer />
    </div>
  );
}
