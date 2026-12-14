import type { Metadata } from "next";
import { createElement } from "react";
import { BookOpenCheck, Layers, UsersRound } from "lucide-react";
import Navbar from "../components/common/Navbar";
import Footer from "../components/common/Footer";
import { getRequestLocale } from "@/lib/i18n/server";
import { SITE_NAME, absoluteUrl, jsonLdHtml, pageMetadata } from "@/lib/seo";
import { featuresOf, GUIDE_CLUSTERS, GUIDE_FEATURES, l } from "@/lib/guide";
import { guideUi } from "@/lib/guide/ui";
import { normalizeSearch } from "@/lib/guide/search";
import GuideHero from "./components/GuideHero";
import GuideExplorer, { type ExplorerCluster } from "./components/GuideExplorer";
import BackToTop from "./components/BackToTop";
import { plainText } from "./components/RichText";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const ui = guideUi(locale);
  return pageMetadata({ locale, path: "/guide", title: ui.metaTitle, description: ui.metaDescription });
}

export default async function GuidePage() {
  const locale = await getRequestLocale();
  const ui = guideUi(locale);

  const clusters: ExplorerCluster[] = GUIDE_CLUSTERS.map((c) => ({
    id: c.id,
    title: l(c.title, locale),
    description: l(c.description, locale),
    icon: createElement(c.icon, { "aria-hidden": true }),
    features: featuresOf(c.id).map((f) => ({
      slug: f.slug,
      title: l(f.title, locale),
      summary: plainText(l(f.summary, locale)),
      roles: f.roles,
      stepCount: f.steps.length,
      icon: createElement(f.icon, { "aria-hidden": true }),
      haystack: normalizeSearch(
        [f.title, f.summary, f.location, ...f.steps.map((s) => s.title), ...(f.faqs ?? []).map((q) => q.q)]
          .map((t) => plainText(l(t, locale)))
          .join(" "),
      ),
    })),
  })).filter((c) => c.features.length > 0);

  const stats = [
    { icon: BookOpenCheck, value: GUIDE_FEATURES.length, label: ui.statFeatures },
    { icon: Layers, value: clusters.length, label: ui.statClusters },
    { icon: UsersRound, value: null, label: ui.statRoles },
  ];

  const pageUrl = absoluteUrl("/guide", locale);
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          { "@type": "ListItem", position: 1, name: ui.home, item: absoluteUrl("/", locale) },
          { "@type": "ListItem", position: 2, name: ui.guideHome, item: pageUrl },
        ],
      },
      {
        "@type": "CollectionPage",
        name: ui.heroTitle,
        description: ui.metaDescription,
        url: pageUrl,
        inLanguage: locale === "en" ? "en-US" : "vi-VN",
        isPartOf: {
          "@type": "WebSite",
          name: SITE_NAME,
          url: absoluteUrl("/", locale),
        },
      },
    ],
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#EFF6FF] text-slate-900 selection:bg-brand selection:text-white">
      <script type="application/ld+json" dangerouslySetInnerHTML={jsonLdHtml(jsonLd)} />
      <Navbar />

      <GuideHero>
        <div className="flex flex-col items-center text-center">
          <p className="inline-flex items-center gap-3 text-[13px] font-bold uppercase tracking-[0.18em] text-sky-300">
            <span className="h-px w-8 bg-sky-300/70" aria-hidden />
            {ui.badge}
            <span className="h-px w-8 bg-sky-300/70" aria-hidden />
          </p>
          <h1 className="mt-4 max-w-[980px] text-[34px] font-extrabold leading-[1.15] tracking-tight text-balance drop-shadow-[0_2px_16px_rgba(0,0,0,0.5)] sm:text-[46px] xl:text-[54px]">
            {ui.heroTitle}
          </h1>
          <p className="mt-5 max-w-[780px] text-[16px] leading-[1.75] text-slate-200 text-pretty sm:text-balance sm:text-[18px]">
            {ui.heroIntro}
          </p>
          <ul className="mt-8 flex flex-wrap justify-center gap-3">
            {stats.map(({ icon: Icon, value, label }) => (
              <li
                key={label}
                className="inline-flex items-center gap-2.5 rounded-full border border-white/15 bg-white/10 px-4 py-2 text-[14px] text-slate-200 backdrop-blur-md"
              >
                <Icon className="h-4 w-4 text-sky-300" aria-hidden />
                {value !== null && <span className="text-[16px] font-extrabold text-white">{value}</span>}
                {label}
              </li>
            ))}
          </ul>
        </div>
      </GuideHero>

      <main className="relative mx-auto w-full max-w-[1400px] flex-1 px-4 pb-20 sm:px-6 lg:px-8">
        <GuideExplorer locale={locale} clusters={clusters} />
      </main>

      <Footer />
      <BackToTop label={ui.backToTop} />
    </div>
  );
}
