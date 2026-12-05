import type { Metadata } from "next";
import { cookies } from "next/headers";
import { Plus_Jakarta_Sans, Dancing_Script } from "next/font/google";
import "./globals.css";
import SmoothScrollHandler from "./components/common/SmoothScrollHandler";
import ToastProvider from "@/components/ui/Toast";
import NavigationProgress from "./components/common/NavigationProgress";
import SessionSync from "./components/common/SessionSync";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { QueryProvider } from "@/lib/query/provider";
import { I18nProvider } from "@/lib/i18n";
import vi from "@/lib/i18n/vi.json";
import en from "@/lib/i18n/en.json";
import { LOCALE_COOKIE, parseLocale } from "@/lib/i18n/locale";

const plusJakartaSans = Plus_Jakarta_Sans({
  variable: "--font-sans",
  subsets: ["vietnamese", "latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const dancingScript = Dancing_Script({
  variable: "--font-handwriting",
  subsets: ["vietnamese", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

/** Ngôn ngữ người dùng đã chọn (cookie) — server render đúng ngôn ngữ ngay từ HTML đầu tiên */
async function requestLocale() {
  return parseLocale((await cookies()).get(LOCALE_COOKIE)?.value);
}

export async function generateMetadata(): Promise<Metadata> {
  const dict = (await requestLocale()) === "en" ? en : vi;
  return { title: dict.meta.title, description: dict.meta.description };
}

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await requestLocale();
  return (
    <html
      lang={locale}
      data-scroll-behavior="smooth"
      className={`${plusJakartaSans.variable} ${dancingScript.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans bg-white text-slate-900 selection:bg-brand selection:text-white">
        <I18nProvider initialLocale={locale}>
          <SmoothScrollHandler />
          <NavigationProgress />
          {/* CS-57: đăng xuất ở một tab → các tab khác cũng rời khu vực cần đăng nhập */}
          <SessionSync />
          {/* NC-C4: bộ đệm truy vấn dùng chung (TanStack Query) cho mọi trang */}
          <QueryProvider>
            <ToastProvider>
              <ConfirmProvider>{children}</ConfirmProvider>
            </ToastProvider>
          </QueryProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
