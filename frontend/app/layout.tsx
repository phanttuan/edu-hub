import type { Metadata } from "next";
import { Plus_Jakarta_Sans, Dancing_Script } from "next/font/google";
import "./globals.css";
import SmoothScrollHandler from "./components/common/SmoothScrollHandler";
import ToastProvider from "./components/common/Toast";
import NavigationProgress from "./components/common/NavigationProgress";
import SessionSync from "./components/common/SessionSync";
import { ConfirmProvider } from "@/components/ui/ConfirmDialog";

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
  title: "EduHub | Nền tảng giáo dục kết hợp",
  description: "Hệ thống hỗ trợ giáo viên xây dựng, cung cấp và tổ chức đào tạo trực tuyến",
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
        <SmoothScrollHandler />
        <NavigationProgress />
        {/* CS-57: đăng xuất ở một tab → các tab khác cũng rời khu vực cần đăng nhập */}
        <SessionSync />
        <ToastProvider>
          <ConfirmProvider>{children}</ConfirmProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
