import Link from "next/link";
import { Compass } from "lucide-react";

export const metadata = { title: "EduHub | Không tìm thấy trang" };

/**
 * Trang 404 của toàn hệ thống: thay màn hình mặc định (tiếng Anh, không có thương hiệu) của Next.js
 * khi người dùng mở một đường dẫn không tồn tại.
 */
export default function NotFound() {
  return (
    <main className="grid min-h-screen place-items-center bg-[#F6F8FB] px-4 py-16">
      <div className="w-full max-w-[460px] rounded-2xl border border-slate-200/70 bg-white p-8 text-center shadow-sm">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-blue-50 text-blue-600">
          <Compass className="h-7 w-7" aria-hidden />
        </span>
        <p className="mt-5 text-[13px] font-bold uppercase tracking-wide text-blue-600">Lỗi 404</p>
        <h1 className="mt-1 text-[24px] font-extrabold tracking-tight text-slate-900">Không tìm thấy trang</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-500">
          Đường dẫn bạn mở không tồn tại hoặc đã được chuyển đi. Hãy kiểm tra lại địa chỉ hoặc quay về trang chủ.
        </p>
        <Link
          href="/"
          className="mt-6 inline-flex items-center justify-center rounded-xl bg-blue-600 px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm shadow-blue-600/30 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-100"
        >
          Về trang chủ
        </Link>
      </div>
    </main>
  );
}
