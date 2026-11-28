"use client";

import React from "react";
import Link from "next/link";
import FooterLogo from "./FooterLogo";
import { useI18n } from "@/lib/i18n";

export default function Footer() {
  const { t } = useI18n();

  return (
    <footer className="bg-[#0B1528] border-t border-blue-900/40 pt-16 pb-12 text-slate-300">
      <div className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-10 pb-12 border-b border-slate-800">
          <div className="lg:col-span-2 space-y-4">
            <FooterLogo />
            <p className="text-sm text-slate-300 max-w-sm leading-relaxed">{t("footer.tagline")}</p>
            <p className="text-xs text-sky-400 font-semibold tracking-wide">{t("footer.motto")}</p>
          </div>

          <div>
            <h4 className="text-sm font-bold text-white uppercase tracking-wider mb-4">{t("footer.product")}</h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link href="#overview" className="hover:text-white transition-colors">{t("nav.overview")}</Link>
              </li>
              <li>
                <Link href="#how-it-works" className="hover:text-white transition-colors">{t("nav.workflow")}</Link>
              </li>
              <li>
                <Link href="#features" className="hover:text-white transition-colors">{t("nav.features")}</Link>
              </li>
              <li>
                <Link href="#roles" className="hover:text-white transition-colors">{t("nav.roles")}</Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-sm font-bold text-white uppercase tracking-wider mb-4">{t("footer.account")}</h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link href="/login" className="hover:text-white transition-colors">{t("nav.login")}</Link>
              </li>
              <li>
                <Link href="/register" className="hover:text-white transition-colors">{t("nav.createAccount")}</Link>
              </li>
            </ul>
          </div>

          <div>
            <h4 className="text-sm font-bold text-white uppercase tracking-wider mb-4">{t("footer.legal")}</h4>
            <ul className="space-y-2.5 text-sm">
              <li>
                <Link href="/terms" className="hover:text-white transition-colors">{t("footer.terms")}</Link>
              </li>
              <li>
                <Link href="/privacy" className="hover:text-white transition-colors">{t("footer.privacy")}</Link>
              </li>
              <li>
                <Link href="/privacy#quyen" className="hover:text-white transition-colors">{t("footer.userRights")}</Link>
              </li>
              <li>
                <Link href="/privacy#lien-he" className="hover:text-white transition-colors">{t("footer.support")}</Link>
              </li>
            </ul>
          </div>
        </div>

        <div className="pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
          <p>{t("footer.copyright")}</p>
        </div>
      </div>
    </footer>
  );
}
