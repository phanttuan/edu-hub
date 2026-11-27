"use client";

import { useEffect, useState } from "react";
import { CalendarDays } from "lucide-react";
import { formatLongDate } from "@/lib/format-date";

/**
 * Khối chào mừng đầu trang dùng chung cho cả 3 role
 * (student / teacher / admin): tiêu đề + mô tả bên trái,
 * hộp ngày "Hôm nay" bên phải.
 */
export default function GreetingHeader({
  name,
  subtitle,
  dateLabel,
}: {
  name: string;
  subtitle: string;
  /** Bỏ trống → tự tính ngày hôm nay ở trình duyệt bằng formatLongDate (lib/format-date.ts) */
  dateLabel?: string;
}) {
  const [today, setToday] = useState("");
  useEffect(() => {
    if (dateLabel) return;
    // Tính ở trình duyệt (múi giờ người dùng), qua microtask để không set-state đồng bộ trong effect
    queueMicrotask(() => setToday(formatLongDate(new Date())));
  }, [dateLabel]);

  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
      <div>
        <h1 className="text-[24px] font-extrabold tracking-tight sm:text-[28px]">
          {/* Chưa biết tên (đang tải hồ sơ) → chỉ "Xin chào", không hiện tên mẫu */}
          Xin chào{name ? `, ${name}` : ""} <span aria-hidden>👋</span>
        </h1>
        <p className="mt-1 text-[14px] text-slate-600">{subtitle}</p>
      </div>
      <div className="flex items-center gap-3 rounded-xl border border-slate-200/70 bg-white px-4 py-3">
        <span className="grid h-10 w-10 place-items-center rounded-lg bg-brand-soft text-brand">
          <CalendarDays className="h-5 w-5" />
        </span>
        <span>
          <span className="block text-[12px] text-slate-500">Hôm nay</span>
          {/* min-h giữ chỗ khi ngày chưa có (tính ở trình duyệt) để khối không nhảy */}
          <span className="block min-h-[21px] text-[14px] font-bold text-slate-900">{dateLabel || today}</span>
        </span>
      </div>
    </div>
  );
}
