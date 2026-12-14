import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  HelpCircle,
  Lightbulb,
  ListOrdered,
  MapPin,
} from "lucide-react";
import Navbar from "../../components/common/Navbar";
import Footer from "../../components/common/Footer";
import { getRequestLocale } from "@/lib/i18n/server";
import { localizedPath, type Locale } from "@/lib/i18n/locale";
import { SITE_NAME, absoluteUrl, getSiteUrl, jsonLdHtml, pageMetadata } from "@/lib/seo";
import {
  featuresOf,
  getCluster,
  getFeature,
  GUIDE_CLUSTERS,
  l,
  neighboursOf,
  shotOf,
} from "@/lib/guide";
import type { GuideFeature, GuideStep } from "@/lib/guide/types";
import { guideUi, roleLabel, ROLE_BADGE_DARK, type GuideUi } from "@/lib/guide/ui";
import GuideHero from "../components/GuideHero";
import StickyCenter from "../components/StickyCenter";
import AnnotatedShot, { type ShotCallout } from "../components/AnnotatedShot";
import BackToTop from "../components/BackToTop";
import RichText, { plainText } from "../components/RichText";

type Params = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const feature = getFeature(slug);
  const locale = await getRequestLocale();
  const ui = guideUi(locale);
  if (!feature) return { title: ui.notFoundTitle };
  return pageMetadata({
    locale,
    path: `/guide/${feature.slug}`,
    title: l(feature.title, locale),
    description: plainText(l(feature.summary, locale)),
    ogType: "article",
  });
}

/** Danh sách cụm và liên kết từng bài hướng dẫn (dùng chung cho sidebar và menu di động) */
function GuideClusterNav({
  current,
  locale,
  ui,
  itemHoverClass,
  summaryHoverClass,
  backLinkClass,
}: {
  current: GuideFeature;
  locale: Locale;
  ui: GuideUi;
  itemHoverClass: string;
  summaryHoverClass: string;
  backLinkClass: string;
}) {
  return (
    <nav aria-label={ui.sidebarLabel}>
      <Link href={localizedPath("/guide", locale)} className={backLinkClass}>
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {ui.allGuides}
      </Link>
      <div className="space-y-1">
        {GUIDE_CLUSTERS.map((c) => {
          const features = featuresOf(c.id);
          if (features.length === 0) return null;
          const Icon = c.icon;
          return (
            <details
              key={c.id}
              open={c.id === current.cluster}
              className="smooth-details group rounded-xl"
            >
              <summary
                className={`flex cursor-pointer list-none items-center gap-2.5 rounded-lg px-2 py-2 text-[14px] font-bold text-slate-800 transition [&::-webkit-details-marker]:hidden ${summaryHoverClass}`}
              >
                <Icon className="h-4 w-4 shrink-0 text-brand" aria-hidden />
                <span className="flex-1">{l(c.title, locale)}</span>
                <ChevronDown
                  className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-300 ease-out group-open:rotate-180"
                  aria-hidden
                />
              </summary>
              <ul className="mb-2 ml-[17px] mt-0.5 space-y-0.5 border-l border-slate-200 pl-2">
                {features.map((f) => {
                  const active = f.slug === current.slug;
                  return (
                    <li key={f.slug}>
                      <Link
                        href={localizedPath(`/guide/${f.slug}`, locale)}
                        aria-current={active ? "page" : undefined}
                        className={`block rounded-md px-2.5 py-1.5 text-[13.5px] leading-snug transition ${
                          active
                            ? "bg-brand font-semibold text-white shadow-sm"
                            : `text-slate-600 ${itemHoverClass}`
                        }`}
                      >
                        {l(f.title, locale)}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </details>
          );
        })}
      </div>
    </nav>
  );
}

/** Danh mục bên trái: mở sẵn nhóm của tính năng đang xem, các nhóm khác thu gọn (không cần JavaScript) */
function GuideSidebar({
  current,
  locale,
  ui,
}: {
  current: GuideFeature;
  locale: Locale;
  ui: GuideUi;
}) {
  return (
    <StickyCenter className="pb-4 pr-1">
      <GuideClusterNav
        current={current}
        locale={locale}
        ui={ui}
        backLinkClass="mb-3 inline-flex items-center gap-2 rounded-lg px-2 py-1.5 text-[14px] font-semibold text-brand transition hover:bg-brand-soft"
        summaryHoverClass="hover:bg-white"
        itemHoverClass="hover:bg-white hover:text-slate-900"
      />
    </StickyCenter>
  );
}

function StepCard({
  step,
  n,
  last,
  locale,
  ui,
}: {
  step: GuideStep;
  n: number;
  last: boolean;
  locale: Locale;
  ui: GuideUi;
}) {
  const shot = step.shot ? shotOf(step.shot.id, locale) : undefined;
  const callouts: ShotCallout[] =
    step.shot && shot
      ? step.shot.callouts.map((c, i) => ({
          n: i + 1,
          box: shot.meta.regions[c.region],
          side: c.badge,
          text: l(c.text, locale),
        }))
      : [];

  return (
    <li id={`step-${n}`} className="relative scroll-mt-24 pl-14 sm:pl-16">
      {/* Đường nối các bước */}
      {!last && (
        <span
          aria-hidden
          className="absolute bottom-0 left-[19px] top-12 w-0.5 bg-gradient-to-b from-brand/40 to-brand/10 sm:left-[23px]"
        />
      )}
      <span
        aria-hidden
        className="absolute left-0 top-1 grid h-10 w-10 place-items-center rounded-full bg-brand text-[16px] font-extrabold text-white shadow-lg shadow-brand/30 ring-4 ring-[#EFF6FF] sm:h-12 sm:w-12 sm:text-[18px]"
      >
        {n}
      </span>

      <div className={last ? "" : "pb-7"}>
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_4px_14px_rgba(15,23,42,0.05)] sm:p-6">
          <p className="text-[12.5px] font-bold uppercase tracking-[0.14em] text-brand">
            {ui.step(n)}
          </p>
          <h3 className="mt-1 text-[20px] font-extrabold leading-snug tracking-tight text-slate-900 sm:text-[22px]">
            {l(step.title, locale)}
          </h3>
          <div className="mt-3 space-y-3 text-justify text-[15.5px] leading-[1.75] text-slate-700">
            {step.body.map((p, i) => (
              <p key={i}>
                <RichText text={l(p, locale)} />
              </p>
            ))}
          </div>

          {step.shot && shot && (
            <div className="mt-5">
              <AnnotatedShot
                src={shot.src}
                width={shot.meta.width}
                height={shot.meta.height}
                alt={l(step.shot.alt, locale)}
                callouts={callouts}
                priority={n === 1}
                labels={{
                  zoomHint: ui.zoomHint,
                  zoomIn: ui.zoomIn,
                  closeZoom: ui.closeZoom,
                  callouts: ui.callouts,
                }}
              />
            </div>
          )}

          {step.tip && (
            <div className="mt-5 flex gap-3 rounded-xl border border-sky-200 bg-sky-50 p-4 text-[14.5px] leading-relaxed text-sky-950">
              <Lightbulb
                className="mt-0.5 h-5 w-5 shrink-0 text-sky-600"
                aria-hidden
              />
              <p className="text-justify">
                <span className="font-bold text-sky-800">{ui.tip}: </span>
                <RichText
                  text={l(step.tip, locale)}
                  strongClassName="font-semibold text-sky-950"
                />
              </p>
            </div>
          )}
          {step.warning && (
            <div className="mt-4 flex gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-[14.5px] leading-relaxed text-amber-950">
              <AlertTriangle
                className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
                aria-hidden
              />
              <p className="text-justify">
                <span className="font-bold text-amber-800">{ui.warning}: </span>
                <RichText
                  text={l(step.warning, locale)}
                  strongClassName="font-semibold text-amber-950"
                />
              </p>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

export default async function GuideDetailPage({ params }: Params) {
  const { slug } = await params;
  const feature = getFeature(slug);
  if (!feature) notFound();

  const locale = await getRequestLocale();
  const ui = guideUi(locale);
  const cluster = getCluster(feature.cluster);
  const { prev, next } = neighboursOf(feature.slug);
  const related = (feature.related ?? [])
    .map(getFeature)
    .filter((f): f is GuideFeature => !!f);
  const Icon = feature.icon;
  const ClusterIcon = cluster.icon;
  const title = l(feature.title, locale);
  const href = (path: string) => localizedPath(path, locale);

  const site = getSiteUrl();
  const pageUrl = absoluteUrl(`/guide/${feature.slug}`, locale);
  const firstShot = feature.steps[0]?.shot ? shotOf(feature.steps[0].shot.id, locale) : undefined;
  const articleImage = `${site}${firstShot ? firstShot.src : `/og/eduhub-${locale}.png`}`;
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: ui.home,
            item: absoluteUrl("/", locale),
          },
          {
            "@type": "ListItem",
            position: 2,
            name: ui.guideHome,
            item: absoluteUrl("/guide", locale),
          },
          {
            "@type": "ListItem",
            position: 3,
            name: title,
            item: pageUrl,
          },
        ],
      },
      {
        "@type": "TechArticle",
        headline: title,
        description: plainText(l(feature.summary, locale)),
        url: pageUrl,
        inLanguage: locale === "en" ? "en-US" : "vi-VN",
        articleSection: l(cluster.title, locale),
        image: articleImage,
        publisher: {
          "@type": "Organization",
          name: SITE_NAME,
          url: site,
        },
        mainEntityOfPage: {
          "@type": "WebPage",
          "@id": pageUrl,
        },
      },
    ],
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#EFF6FF] text-slate-900 selection:bg-brand selection:text-white">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={jsonLdHtml(jsonLd)}
      />
      <Navbar />

      <GuideHero compact>
        <nav aria-label={ui.breadcrumb}>
          <ol className="flex flex-wrap items-center justify-center gap-1.5 text-[13.5px] text-slate-300">
            <li>
              <Link href={href("/")} className="transition hover:text-white">
                {ui.home}
              </Link>
            </li>
            <li aria-hidden>
              <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
            </li>
            <li>
              <Link
                href={href("/guide")}
                className="transition hover:text-white"
              >
                {ui.guideHome}
              </Link>
            </li>
            <li aria-hidden>
              <ChevronRight className="h-3.5 w-3.5 text-slate-500" />
            </li>
            <li>
              <Link
                href={`${href("/guide")}#${cluster.id}`}
                className="transition hover:text-white"
              >
                {l(cluster.title, locale)}
              </Link>
            </li>
          </ol>
        </nav>

        <div className="mt-6 flex flex-col items-center text-center">
          <span className="grid h-16 w-16 shrink-0 place-items-center rounded-2xl bg-white/10 text-sky-300 ring-1 ring-white/20 backdrop-blur-md">
            <Icon className="h-8 w-8" aria-hidden />
          </span>
          <div className="mt-4 flex min-w-0 flex-col items-center">
            <p className="inline-flex items-center gap-2 text-[13px] font-bold uppercase tracking-[0.16em] text-sky-300">
              <ClusterIcon className="h-4 w-4" aria-hidden />
              {l(cluster.title, locale)}
            </p>
            <h1 className="mt-2 max-w-[900px] text-[30px] font-extrabold leading-[1.15] tracking-tight text-balance drop-shadow-[0_2px_16px_rgba(0,0,0,0.5)] sm:text-[42px]">
              {title}
            </h1>
            <p className="mt-3 max-w-[780px] text-[16px] leading-[1.7] text-slate-200 text-pretty sm:text-balance sm:text-[17px]">
              <RichText
                text={l(feature.summary, locale)}
                strongClassName="font-semibold text-white"
              />
            </p>
            <dl className="mt-6 flex flex-wrap items-center justify-center gap-x-6 gap-y-3 text-[14px]">
              <div className="flex flex-wrap items-center gap-2">
                <dt className="text-slate-400">{ui.forRoles}:</dt>
                {feature.roles.map((r) => (
                  <dd
                    key={r}
                    className={`rounded-full px-2.5 py-0.5 text-[12.5px] font-semibold ring-1 ${ROLE_BADGE_DARK[r]}`}
                  >
                    {roleLabel(r, locale)}
                  </dd>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <dt className="sr-only">{ui.stepsHeading}</dt>
                <ListOrdered className="h-4 w-4 text-sky-300" aria-hidden />
                <dd className="text-slate-200">
                  {ui.stepsCount(feature.steps.length)}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </GuideHero>

      <div className="relative mx-auto grid w-full max-w-[1400px] flex-1 grid-cols-1 gap-10 px-4 pb-20 pt-10 sm:px-6 lg:grid-cols-[270px_minmax(0,1fr)] lg:px-8">
        <aside className="hidden lg:block">
          <GuideSidebar current={feature} locale={locale} ui={ui} />
        </aside>

        <main className="min-w-0 max-w-[960px]">
          {/* Danh mục thu gọn cho màn hình di động / máy tính bảng */}
          <details className="smooth-details group mb-6 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_4px_14px_rgba(15,23,42,0.05)] lg:hidden">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3.5 text-[14.5px] font-bold text-slate-900 [&::-webkit-details-marker]:hidden">
              <span className="flex items-center gap-2.5">
                <ClusterIcon className="h-4 w-4 shrink-0 text-brand" aria-hidden />
                <span>{ui.sidebarLabel}</span>
              </span>
              <ChevronDown
                className="h-4 w-4 shrink-0 text-slate-400 transition-transform duration-300 ease-out group-open:rotate-180"
                aria-hidden
              />
            </summary>
            <div className="border-t border-slate-100 px-4 pb-4 pt-3">
              <GuideClusterNav
                current={feature}
                locale={locale}
                ui={ui}
                backLinkClass="mb-3 inline-flex items-center gap-2 rounded-lg px-2 py-1 text-[13.5px] font-semibold text-brand transition hover:bg-brand-soft"
                summaryHoverClass="hover:bg-slate-50"
                itemHoverClass="hover:bg-slate-50 hover:text-slate-900"
              />
            </div>
          </details>

          {/* Tổng quan: vị trí, điều kiện, mục lục các bước */}
          <div className="grid gap-4 md:grid-cols-2">
            <section className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_4px_14px_rgba(15,23,42,0.05)]">
              <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900">
                <MapPin className="h-[18px] w-[18px] text-brand" aria-hidden />
                {ui.whereToFind}
              </h2>
              <p className="mt-2 text-[14.5px] leading-relaxed text-slate-700">
                <RichText text={l(feature.location, locale)} />
              </p>
              {feature.prerequisites && feature.prerequisites.length > 0 && (
                <>
                  <h2 className="mt-5 flex items-center gap-2 text-[15px] font-bold text-slate-900">
                    <ClipboardList
                      className="h-[18px] w-[18px] text-brand"
                      aria-hidden
                    />
                    {ui.beforeYouStart}
                  </h2>
                  <ul className="mt-2 space-y-2">
                    {feature.prerequisites.map((p, i) => (
                      <li
                        key={i}
                        className="flex gap-2.5 text-justify text-[14.5px] leading-relaxed text-slate-700"
                      >
                        <CheckCircle2
                          className="mt-[3px] h-4 w-4 shrink-0 text-emerald-500"
                          aria-hidden
                        />
                        <span>
                          <RichText text={l(p, locale)} />
                        </span>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </section>

            <nav
              aria-label={ui.onThisPage}
              className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-[0_4px_14px_rgba(15,23,42,0.05)]"
            >
              <h2 className="flex items-center gap-2 text-[15px] font-bold text-slate-900">
                <ListOrdered
                  className="h-[18px] w-[18px] text-brand"
                  aria-hidden
                />
                {ui.stepsHeading}
              </h2>
              <ol className="mt-3 space-y-1">
                {feature.steps.map((s, i) => (
                  <li key={i}>
                    <a
                      href={`#step-${i + 1}`}
                      className="group flex items-start gap-3 rounded-lg px-2 py-1.5 text-[14.5px] text-slate-700 transition hover:bg-brand-soft hover:text-brand"
                    >
                      <span className="mt-px grid h-6 w-6 shrink-0 place-items-center rounded-full bg-brand-soft text-[12px] font-bold text-brand transition group-hover:bg-brand group-hover:text-white">
                        {i + 1}
                      </span>
                      <span className="leading-snug">{l(s.title, locale)}</span>
                    </a>
                  </li>
                ))}
                {feature.faqs && feature.faqs.length > 0 && (
                  <li>
                    <a
                      href="#faq"
                      className="group flex items-center gap-3 rounded-lg px-2 py-1.5 text-[14.5px] text-slate-700 transition hover:bg-brand-soft hover:text-brand"
                    >
                      <HelpCircle
                        className="h-6 w-6 shrink-0 p-0.5 text-slate-400 group-hover:text-brand"
                        aria-hidden
                      />
                      {ui.faqHeading}
                    </a>
                  </li>
                )}
              </ol>
            </nav>
          </div>

          {/* Các bước */}
          <h2 className="sr-only">{ui.stepsHeading}</h2>
          <ol className="mt-10">
            {feature.steps.map((step, i) => (
              <StepCard
                key={i}
                step={step}
                n={i + 1}
                last={i === feature.steps.length - 1}
                locale={locale}
                ui={ui}
              />
            ))}
          </ol>

          {feature.outcome && (
            <section className="mt-10 flex gap-4 rounded-2xl border border-emerald-200 bg-emerald-50 p-5 sm:p-6">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-emerald-500 text-white shadow-md shadow-emerald-500/30">
                <CheckCircle2 className="h-6 w-6" aria-hidden />
              </span>
              <div>
                <h2 className="text-[17px] font-extrabold text-emerald-900">
                  {ui.outcome}
                </h2>
                <p className="mt-1 text-justify text-[15px] leading-relaxed text-emerald-950">
                  <RichText
                    text={l(feature.outcome, locale)}
                    strongClassName="font-semibold"
                  />
                </p>
              </div>
            </section>
          )}

          {feature.faqs && feature.faqs.length > 0 && (
            <section
              id="faq"
              aria-labelledby="faq-title"
              className="mt-12 scroll-mt-24"
            >
              <h2
                id="faq-title"
                className="flex items-center gap-2.5 text-[22px] font-extrabold tracking-tight text-slate-900"
              >
                <HelpCircle className="h-6 w-6 text-brand" aria-hidden />
                {ui.faqHeading}
              </h2>
              <div className="mt-5 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-[0_4px_14px_rgba(15,23,42,0.05)]">
                {feature.faqs.map((f, i) => (
                  <details key={i} className="smooth-details group">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-4 px-5 py-4 text-[15.5px] font-semibold text-slate-900 transition hover:bg-slate-50 [&::-webkit-details-marker]:hidden">
                      {l(f.q, locale)}
                      <ChevronDown
                        className="h-5 w-5 shrink-0 text-slate-400 transition-transform duration-300 ease-out group-open:rotate-180"
                        aria-hidden
                      />
                    </summary>
                    <p className="px-5 pb-5 text-justify text-[15px] leading-relaxed text-slate-700">
                      <RichText text={l(f.a, locale)} />
                    </p>
                  </details>
                ))}
              </div>
            </section>
          )}

          {related.length > 0 && (
            <section aria-labelledby="related-title" className="mt-12">
              <h2
                id="related-title"
                className="text-[22px] font-extrabold tracking-tight text-slate-900"
              >
                {ui.relatedHeading}
              </h2>
              <ul className="mt-5 grid gap-4 sm:grid-cols-2">
                {related.map((f) => {
                  const RIcon = f.icon;
                  return (
                    <li key={f.slug}>
                      <Link
                        href={href(`/guide/${f.slug}`)}
                        className="group flex h-full items-start gap-3.5 rounded-2xl border border-slate-200/80 bg-white p-4 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-[0_12px_26px_rgba(15,108,191,0.12)]"
                      >
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-brand-soft text-brand transition group-hover:bg-brand group-hover:text-white">
                          <RIcon className="h-5 w-5" aria-hidden />
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[15px] font-bold text-slate-900 group-hover:text-brand">
                            {l(f.title, locale)}
                          </span>
                          <span className="mt-0.5 line-clamp-2 block text-[13.5px] leading-relaxed text-slate-600">
                            {plainText(l(f.summary, locale))}
                          </span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Hướng dẫn trước / sau */}
          <nav
            aria-label={ui.allGuides}
            className="mt-12 grid gap-4 border-t border-slate-200 pt-8 sm:grid-cols-2"
          >
            {prev ? (
              <Link
                href={href(`/guide/${prev.slug}`)}
                className="group rounded-2xl border border-slate-200/80 bg-white p-4 transition hover:border-brand/40 hover:shadow-md"
              >
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500">
                  <ArrowLeft
                    className="h-4 w-4 transition group-hover:-translate-x-0.5"
                    aria-hidden
                  />
                  {ui.previous}
                </span>
                <span className="mt-1 block text-[15.5px] font-bold text-slate-900 group-hover:text-brand">
                  {l(prev.title, locale)}
                </span>
              </Link>
            ) : (
              <span />
            )}
            {next && (
              <Link
                href={href(`/guide/${next.slug}`)}
                className="group rounded-2xl border border-slate-200/80 bg-white p-4 text-right transition hover:border-brand/40 hover:shadow-md"
              >
                <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-slate-500">
                  {ui.next}
                  <ArrowRight
                    className="h-4 w-4 transition group-hover:translate-x-0.5"
                    aria-hidden
                  />
                </span>
                <span className="mt-1 block text-[15.5px] font-bold text-slate-900 group-hover:text-brand">
                  {l(next.title, locale)}
                </span>
              </Link>
            )}
          </nav>
        </main>
      </div>

      <Footer />
      <BackToTop label={ui.backToTop} />
    </div>
  );
}
