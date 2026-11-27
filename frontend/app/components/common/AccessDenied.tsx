'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { ShieldAlert, Home, LogIn, LayoutDashboard, RotateCcw } from 'lucide-react';

export interface AccessDeniedProps {
  title?: string;
  message?: string;
  backHref?: string;
  backLabel?: string;
  showHomeButton?: boolean;
  /**
   * CS-51: "inline" = khối "Không có quyền" nằm ngay trong màn hình đang mở (giữ thanh bên, thanh trên),
   * hiện nguyên văn thông báo của máy chủ (vd. "Bài học chưa được xuất bản"). "page" = trang /forbidden.
   */
  variant?: 'page' | 'inline';
  /** Nút "Thử lại" (chỉ khi truyền vào) */
  onRetry?: () => void;
}

const DEFAULT_PAGE_MESSAGE =
  'Bạn không có quyền truy cập vào tài nguyên hoặc khóa học này. Có thể bạn chưa tham gia khóa học, tài khoản đã bị gỡ khỏi danh sách, hoặc liên kết không chính xác.';

/**
 * Khối báo không có quyền.
 * Dùng tại chỗ khi API trả 403 (lỗi `isForbiddenError(err)` từ http-client):
 *   `<AccessDenied variant="inline" message={err.message} backHref="/student/content" backLabel="Về danh sách khóa học" />`
 */
export default function AccessDenied({
  title,
  message,
  backHref,
  backLabel,
  showHomeButton,
  variant = 'page',
  onRetry,
}: AccessDeniedProps) {
  const [currentUser, setCurrentUser] = useState<{ role?: string } | null>(null);

  // Đọc user từ localStorage sau khi mount; đặt state qua microtask để không set-state đồng bộ trong effect
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      try {
        const raw = localStorage.getItem('user');
        if (raw) {
          setCurrentUser(JSON.parse(raw));
        }
      } catch {
        // Bỏ qua lỗi parse
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Xác định đường dẫn dashboard theo vai trò của người dùng
  let dashboardHref = '/student';
  if (currentUser?.role === 'ADMIN') {
    dashboardHref = '/admin';
  } else if (currentUser?.role === 'TEACHER') {
    dashboardHref = '/teacher';
  }

  if (variant === 'inline') {
    return (
      <div
        role="alert"
        className="mx-auto my-6 w-full max-w-xl rounded-2xl border border-rose-200 bg-white p-6 text-center shadow-sm sm:p-8"
      >
        <span className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-2xl border border-rose-200 bg-rose-50 text-rose-600">
          <ShieldAlert className="h-6 w-6" aria-hidden />
        </span>
        <h2 className="text-lg font-bold text-slate-900">{title ?? 'Không có quyền'}</h2>
        <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-slate-600 [text-wrap:pretty]">
          {message || 'Bạn không có quyền xem hoặc thực hiện thao tác này.'}
        </p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-[13.5px] font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <RotateCcw className="h-4 w-4" aria-hidden /> Thử lại
            </button>
          )}
          <Link
            href={backHref || dashboardHref}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-4 py-2 text-[13.5px] font-semibold text-brand-foreground shadow-sm transition hover:bg-brand-hover"
          >
            <LayoutDashboard className="h-4 w-4" aria-hidden />
            {backLabel || 'Về trang của tôi'}
          </Link>
          {showHomeButton && (
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-[13.5px] font-semibold text-slate-700 transition hover:bg-slate-50"
            >
              <Home className="h-4 w-4" aria-hidden /> Trang chủ
            </Link>
          )}
        </div>
      </div>
    );
  }

  // 1. Nếu đã đăng nhập:
  //    - Nút 1: "Về trang của tôi" (vào dashboard tương ứng)
  //    - Nút 2: "Trang chủ"
  // 2. Nếu chưa đăng nhập:
  //    - Nút 1: "Đăng nhập"
  //    - Nút 2: "Trang chủ"
  const isAuth = !!currentUser;
  const primaryHref = isAuth ? (backHref || dashboardHref) : '/login';
  const primaryLabel = isAuth ? (backLabel || 'Về trang của tôi') : 'Đăng nhập';

  return (
    <div className="w-full max-w-xl mx-auto bg-white rounded-3xl border border-slate-200/90 shadow-[0_20px_60px_rgba(15,23,42,0.08)] p-7 sm:p-10 text-center animate-in fade-in zoom-in-95 duration-300">
      {/* Biểu tượng khiên cảnh báo đỏ cao cấp */}
      <div className="w-20 h-20 bg-gradient-to-b from-rose-50 to-rose-100/70 border border-rose-200/80 rounded-3xl flex items-center justify-center mx-auto mb-6 text-rose-600 shadow-lg shadow-rose-500/10">
        <ShieldAlert className="w-10 h-10" />
      </div>

      {/* Tiêu đề lỗi màu đỏ */}
      <h1 className="text-xl sm:text-2xl lg:text-[26px] font-bold text-rose-600 tracking-tight mb-3 [text-wrap:balance]">
        {title ?? '403 – Quyền truy cập bị từ chối'}
      </h1>

      {/* Mô tả chi tiết */}
      <p className="text-sm md:text-base text-slate-600 mb-8 leading-relaxed max-w-lg mx-auto [text-wrap:pretty]">
        {message || DEFAULT_PAGE_MESSAGE}
      </p>

      {/* Các nút điều hướng */}
      <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
        {/* Nút chính: "Về trang của tôi" (nếu đã đăng nhập) HOẶC "Đăng nhập" (nếu chưa) */}
        <Link
          href={primaryHref}
          className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold bg-brand hover:bg-brand-hover text-brand-foreground transition-all shadow-md shadow-brand/25 cursor-pointer active:scale-[0.98]"
        >
          {isAuth ? (
            <>
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              <span>{primaryLabel}</span>
            </>
          ) : (
            <>
              <LogIn className="w-4 h-4 shrink-0" />
              <span>{primaryLabel}</span>
            </>
          )}
        </Link>

        {/* Nút phụ: "Trang chủ" */}
        {(showHomeButton ?? true) && (
          <Link
            href="/"
            className="w-full sm:flex-1 inline-flex items-center justify-center gap-2 px-6 py-3 rounded-xl text-sm font-semibold border border-slate-200 bg-white hover:bg-slate-50 hover:border-slate-300 text-slate-700 transition-all shadow-xs cursor-pointer active:scale-[0.98]"
          >
            <Home className="w-4 h-4 shrink-0" />
            <span>Trang chủ</span>
          </Link>
        )}
      </div>
    </div>
  );
}
