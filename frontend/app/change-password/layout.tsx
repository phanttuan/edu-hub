import type { Metadata } from "next";
import { dictionaryOf, getRequestLocale } from "@/lib/i18n/server";
import { NOINDEX } from "@/lib/seo";

/** Trang riêng của người đã đăng nhập: có tiêu đề nhưng không đưa lên Google */
export async function generateMetadata(): Promise<Metadata> {
  const dict = dictionaryOf(await getRequestLocale());
  return { title: dict.changePassword.pageTitle, robots: NOINDEX };
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
