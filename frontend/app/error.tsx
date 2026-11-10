"use client";

import { useEffect } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";

/**
 * Màn hình lỗi của toàn hệ thống: hiện khi một trang gặp lỗi lúc hiển thị, thay cho màn hình mặc định
 * (tiếng Anh, không có thương hiệu) của Next.js. Không hiện chi tiết kỹ thuật cho người dùng.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    // Ghi ra console để lập trình viên / công cụ theo dõi lỗi thu thập được
    console.error(error);
  }, [error]);

  return (
    <main className="grid min-h-screen place-items-center bg-[#F6F8FB] px-4 py-16">
      <div className="w-full max-w-[460px] rounded-2xl border border-slate-200/70 bg-white p-8 text-center shadow-sm" role="alert">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-amber-50 text-amber-600">
          <TriangleAlert className="h-7 w-7" aria-hidden />
        </span>
        <h1 className="mt-5 text-[24px] font-extrabold tracking-tight text-slate-900">Đã có lỗi xảy ra</h1>
        <p className="mt-2 text-[14px] leading-relaxed text-slate-500">
          Trang này không hiển thị được. Bạn hãy thử lại; nếu vẫn lỗi, vui lòng quay lại sau ít phút.
        </p>
        {error.digest && <p className="mt-2 text-[12px] text-slate-400">Mã lỗi: {error.digest}</p>}
        <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={reset}
            className="rounded-xl bg-blue-600 px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm shadow-blue-600/30 transition hover:bg-blue-700 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-blue-100"
          >
            Thử lại
          </button>
          <Link
            href="/"
            className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-[14px] font-semibold text-slate-700 transition hover:bg-slate-50"
          >
            Về trang chủ
          </Link>
        </div>
      </div>
    </main>
  );
}
