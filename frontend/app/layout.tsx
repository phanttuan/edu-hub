import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Dancing_Script } from "next/font/google";
import "./globals.css";
import SmoothScrollHandler from "./components/common/SmoothScrollHandler";
import ToastProvider from "./components/common/Toast";
import NavigationProgress from "./components/common/NavigationProgress";
import SessionSync from "./components/common/SessionSync";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";
import { I18nProvider } from "@/lib/i18n";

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

export const metadata: Metadata = {
  title: "EduHub | Nền tảng dạy và học trực tuyến",
  description: "Tổ chức khóa học, học liệu, bài tập, kiểm tra và theo dõi kết quả học tập trên một nền tảng thống nhất.",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="vi"
      data-scroll-behavior="smooth"
      className={`${plusJakartaSans.variable} ${dancingScript.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col font-sans bg-white text-slate-900 selection:bg-brand selection:text-white">
        <I18nProvider>
          <SmoothScrollHandler />
          <NavigationProgress />
          {/* CS-57: đăng xuất ở một tab → các tab khác cũng rời khu vực cần đăng nhập */}
          <SessionSync />
          <ToastProvider>
            <ConfirmProvider>{children}</ConfirmProvider>
          </ToastProvider>
        </I18nProvider>
      </body>
    </html>
  );
}
