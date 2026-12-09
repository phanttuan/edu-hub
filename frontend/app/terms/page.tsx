import type { Metadata } from "next";
import { dictionaryOf, getRequestLocale } from "@/lib/i18n/server";
import { pageMetadata } from "@/lib/seo";
import TermsContent from "./TermsContent";

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const { seo } = dictionaryOf(locale);
  return pageMetadata({ locale, path: "/terms", title: seo.terms.title, description: seo.terms.description });
}

export default function TermsPage() {
  return <TermsContent />;
}
