import type { Metadata } from "next";
import { dictionaryOf, getRequestLocale } from "@/lib/i18n/server";
import { pageMetadata } from "@/lib/seo";
import PrivacyContent from "./PrivacyContent";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const { seo } = dictionaryOf(locale);
  return pageMetadata({ locale, path: "/privacy", title: seo.privacy.title, description: seo.privacy.description });
}

export default function PrivacyPage() {
  return <PrivacyContent />;
}
