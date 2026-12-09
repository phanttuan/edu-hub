import type { Metadata, Viewport } from "next";
import { Plus_Jakarta_Sans, Dancing_Script } from "next/font/google";
import "./globals.css";
import SmoothScrollHandler from "./components/common/SmoothScrollHandler";
import ToastProvider from "@/components/ui/Toast";
import NavigationProgress from "./components/common/NavigationProgress";
import SessionSync from "./components/common/SessionSync";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { QueryProvider } from "@/lib/query/provider";
import { I18nProvider } from "@/lib/i18n";
import { dictionaryOf, getRequestLocale } from "@/lib/i18n/server";
import { ICON_LINKS, NOINDEX, SITE_NAME, THEME_COLOR, getSiteUrl, ogImage } from "@/lib/seo";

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

/**
 * Mặc định cho mọi trang. Trang công khai tự khai báo đầy đủ (canonical, hreflang, Open Graph riêng) qua
 * pageMetadata() trong lib/seo.ts; trang trong khu vực đăng nhập chỉ cần tiêu đề và không được lập chỉ mục.
 */
export async function generateMetadata(): Promise<Metadata> {
  const locale = await getRequestLocale();
  const { seo } = dictionaryOf(locale);
  return {
    metadataBase: new URL(getSiteUrl()),
    // Tên tab: "Trang | EduHub" (tên trang đứng trước — tab hẹp hoặc kết quả tìm kiếm bị cắt vẫn đọc được)
    title: { default: seo.home.title, template: `%s | ${SITE_NAME}` },
    description: seo.home.description,
    applicationName: SITE_NAME,
    appleWebApp: { title: SITE_NAME, capable: true, statusBarStyle: "default" },
    formatDetection: { telephone: false, email: false, address: false },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: locale === "en" ? "en_US" : "vi_VN",
      title: seo.home.title,
      description: seo.home.description,
      images: [ogImage(locale)],
    },
    twitter: { card: "summary_large_image", title: seo.home.title, description: seo.home.description },
    // Mặc định KHÔNG lập chỉ mục (khu vực đăng nhập, 404, 403…); trang công khai bật lại trong pageMetadata()
    robots: NOINDEX,
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: THEME_COLOR,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const locale = await getRequestLocale();
  return (
    <html
      lang={locale}
      data-scroll-behavior="smooth"
      className={`${plusJakartaSans.variable} ${dancingScript.variable} h-full antialiased`}
    >
      <head>
        {/* Favicon viết thẳng trong <head> (không qua metadata) — xem ICON_LINKS trong lib/seo.ts */}
        {ICON_LINKS.map((icon) => (
          <link key={icon.href} rel={icon.rel} href={icon.href} sizes={icon.sizes} type={icon.type} />
        ))}
      </head>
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
