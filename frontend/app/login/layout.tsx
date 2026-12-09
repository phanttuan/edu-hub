import type { Metadata } from "next";
import { dictionaryOf, getRequestLocale } from "@/lib/i18n/server";
import { pageMetadata } from "@/lib/seo";

/** Trang đăng nhập là Client Component nên metadata SEO khai báo ở layout */
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const { seo } = dictionaryOf(locale);
  return pageMetadata({ locale, path: "/login", title: seo.login.title, description: seo.login.description });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
