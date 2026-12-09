"use client";

import React from "react";
import Link from "next/link";
import Image from "next/image";
import { ArrowRight } from "lucide-react";
import ScrollReveal from "../common/ScrollReveal";
import { useI18n, useLocalizedHref } from "@/lib/i18n";

export default function CtaBannerSection() {
  const { t } = useI18n();
  const lh = useLocalizedHref();

  return (
    <section
      id="cta"
      className="scroll-mt-16 sm:scroll-mt-20 lg:scroll-mt-24 w-full relative overflow-hidden bg-sky-100 min-h-[360px] sm:min-h-[380px] lg:min-h-[400px] flex items-center justify-center"
    >
      {/* 1. Panoramic Background Image */}
      <div className="absolute inset-0 w-full h-full z-0 select-none pointer-events-none">
        <Image
          src="/images/background_contact.webp"
          alt={t("home.cta.bgAlt")}
          fill
          priority
          unoptimized
          className="object-cover object-center lg:object-[center_35%]"
        />
        <div className="absolute inset-0 bg-radial from-white/75 via-white/25 to-transparent pointer-events-none" />
      </div>

      {/* 2. Content Container */}
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 w-full relative z-10 py-10 sm:py-12 lg:py-14">
        <div className="flex flex-col lg:flex-row items-center justify-between gap-8 lg:gap-4">
          <div className="hidden lg:block lg:w-[280px] xl:w-[320px] shrink-0 pointer-events-none" />

          {/* Cột giữa */}
          <div className="flex-1 max-w-[620px] w-full flex flex-col items-center text-center">
            <ScrollReveal variant="fade-up" delay={80} duration={800}>
              <h2 className="text-3xl sm:text-4xl lg:text-[40px] font-extrabold text-[#0B132B] tracking-tight leading-[1.2] mb-3 sm:mb-4 text-balance">
                {t("home.cta.titleLine1")} <br />
                <span>{t("home.cta.titleLine2")}</span>
              </h2>
            </ScrollReveal>

            <ScrollReveal variant="fade-up" delay={160} duration={800}>
              <p className="text-slate-700 text-sm sm:text-base max-w-lg mx-auto font-normal leading-relaxed mb-6 sm:mb-8">
                {t("home.cta.subtitle")}
              </p>
            </ScrollReveal>

            <ScrollReveal variant="fade-up" delay={240} duration={800}>
              <div className="flex flex-wrap items-center justify-center gap-3.5 sm:gap-4">
                <Link
                  href={lh("/register")}
                  className="inline-flex items-center gap-2 px-6 sm:px-7 py-3 rounded-xl bg-brand hover:bg-brand-hover text-white font-semibold text-sm sm:text-base shadow-md shadow-brand/25 transition-all hover:translate-y-[-1px] group"
                >
                  <span>{t("home.cta.registerBtn")}</span>
                  <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
                </Link>

                <Link
                  href={lh("/login")}
                  className="inline-flex items-center gap-2 px-6 sm:px-7 py-3 rounded-xl bg-white/95 hover:bg-white text-blue-600 font-semibold text-sm sm:text-base border border-blue-200/90 shadow-xs transition-all hover:translate-y-[-1px]"
                >
                  <span>{t("home.cta.loginBtn")}</span>
                </Link>
              </div>
            </ScrollReveal>
          </div>

          {/* Cột phải — chữ viết tay trang trí; dưới lg nó rơi xuống giữa nền thành phố, chữ xanh khó đọc nên ẩn đi */}
          <div className="hidden lg:flex lg:w-[280px] xl:w-[320px] shrink-0 justify-end">
            <ScrollReveal variant="fade-up" delay={300} duration={800}>
              <div className="relative select-none text-blue-600 font-handwriting py-2">
                <div className="absolute -top-7 -right-2 flex flex-col items-center pointer-events-none">
                  <svg
                    className="w-7 h-7 sm:w-8 sm:h-8 text-blue-500 drop-shadow-xs -rotate-12 transition-transform duration-300 hover:scale-110"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m22 2-7 20-4-9-9-4Z" />
                    <path d="M22 2 11 13" />
                  </svg>
                </div>

                <svg
                  className="absolute -top-5 right-7 w-16 h-10 text-blue-400/80 pointer-events-none"
                  viewBox="0 0 70 40"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeDasharray="3 3"
                >
                  <path d="M5,35 Q25,5 65,10" />
                </svg>

                <p className="text-xl sm:text-2xl lg:text-[25px] font-bold tracking-wide leading-tight -rotate-[4deg] text-center lg:text-right drop-shadow-xs">
                  {t("home.cta.doodleLine1")} <br />
                  {t("home.cta.doodleLine2")} <br />
                  {t("home.cta.doodleLine3")}
                </p>

                {/* Máy bay giấy nhỏ phía dưới với vệt xoắn */}
                <div className="absolute -bottom-8 right-6 pointer-events-none flex items-center">
                  <svg
                    className="w-5 h-5 sm:w-6 sm:h-6 text-blue-500 drop-shadow-xs rotate-45"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="m22 2-7 20-4-9-9-4Z" />
                    <path d="M22 2 11 13" />
                  </svg>
                </div>

                <svg
                  className="absolute -bottom-6 right-12 w-14 h-8 text-blue-400/70 pointer-events-none"
                  viewBox="0 0 60 30"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeDasharray="2.5 2.5"
                >
                  <path d="M5,5 Q35,28 55,10" />
                </svg>
              </div>
            </ScrollReveal>
          </div>

        </div>
      </div>
    </section>
  );
}
