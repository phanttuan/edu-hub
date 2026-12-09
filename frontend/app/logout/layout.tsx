import type { Metadata } from "next";
import { dictionaryOf, getRequestLocale } from "@/lib/i18n/server";
import { NOINDEX } from "@/lib/seo";

/** Trang chuyển tiếp khi đăng xuất: không đưa lên Google */
export async function generateMetadata(): Promise<Metadata> {
  const dict = dictionaryOf(await getRequestLocale());
  return { title: dict.logoutPage.signingOut.replace(/…$/, ""), robots: NOINDEX };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
