import React from "react";
import type { Metadata } from "next";
import { dictionaryOf, getRequestLocale } from "@/lib/i18n/server";
import { SITE_NAME, absoluteUrl, getSiteUrl, jsonLdHtml, pageMetadata } from "@/lib/seo";
import Navbar from "./components/common/Navbar";
import Footer from "./components/common/Footer";
import SectionDivider from "./components/common/SectionDivider";
import HeroSection from "./components/home/HeroSection";
import ProblemSection from "./components/home/ProblemSection";
import WorkflowSection from "./components/home/WorkflowSection";
import FeaturesRadarSection from "./components/home/FeaturesRadarSection";
import RolesSection from "./components/home/RolesSection";
import CtaBannerSection from "./components/home/CtaBannerSection";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const { seo } = dictionaryOf(locale);
  return pageMetadata({ locale, path: "/", title: seo.home.title, description: seo.home.description, absoluteTitle: true });
}

export default async function HomePage() {
  const locale = await getRequestLocale();
  const { seo } = dictionaryOf(locale);
  const site = getSiteUrl();
  // Dữ liệu có cấu trúc cho Google: WebSite → tên trang hiện trong kết quả tìm kiếm là "EduHub" (thay vì tên miền);
  // Organization → logo thương hiệu. Tên giống hệt tên tab, logo và nội dung để Google gom về một thực thể.
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "WebSite",
        "@id": `${site}/#website`,
        name: SITE_NAME,
        alternateName: [`${SITE_NAME} – ${seo.tagline}`, "eduhubs.app"],
        url: `${site}/`,
        description: seo.home.description,
        inLanguage: locale === "en" ? "en-US" : "vi-VN",
        publisher: { "@id": `${site}/#organization` },
      },
      {
        "@type": "Organization",
        "@id": `${site}/#organization`,
        name: SITE_NAME,
        url: `${site}/`,
        logo: { "@type": "ImageObject", url: `${site}/icon-512.png`, width: 512, height: 512 },
        image: `${site}/og/eduhub-${locale}.png`,
      },
      {
        "@type": "WebPage",
        "@id": `${absoluteUrl("/", locale)}#webpage`,
        url: absoluteUrl("/", locale),
        name: seo.home.title,
        description: seo.home.description,
        inLanguage: locale === "en" ? "en-US" : "vi-VN",
        isPartOf: { "@id": `${site}/#website` },
      },
    ],
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#EFF6FF] text-slate-900 selection:bg-brand selection:text-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(jsonLd)} />
      <Navbar />

      <main className="flex-1">
        <HeroSection />
        <ProblemSection />
        <SectionDivider />
        <WorkflowSection />
        <SectionDivider />
        <FeaturesRadarSection />
        <SectionDivider />
        <RolesSection />
        <CtaBannerSection />
      </main>

      <Footer />
    </div>
  );
}
