"use client";

import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";

export default function CourseCoverCard({
  href,
  code,
  name,
  subtitle,
  badges,
  topRight,
  bannerNote,
  muted = false,
  children,
}: {
  href: string;
  code?: string;
  name: string;
  subtitle?: React.ReactNode;
  badges?: React.ReactNode;
  topRight?: React.ReactNode;
  bannerNote?: React.ReactNode;
  muted?: boolean;
  children?: React.ReactNode;
}) {
  return (
    <div className="group relative flex flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-xs transition-all duration-200 hover:-translate-y-1 hover:shadow-xl">
      <div className="relative h-44 overflow-hidden bg-slate-900 p-4 text-white transition-opacity group-hover:opacity-95">
        {/* Bấm ảnh bìa = mở khóa học (cho chuột); bàn phím / trình đọc màn hình dùng liên kết tên khóa học bên dưới */}
        <Link href={href} tabIndex={-1} aria-hidden className="absolute inset-0 z-[5]" />
        <div
          className={`absolute inset-0 bg-cover bg-center transition-transform duration-500 ease-out group-hover:scale-105 ${
            muted ? "grayscale opacity-70" : ""
          }`}
          style={{ backgroundImage: `url('/images/course-default-avatar.jpg')` }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/25 to-slate-950/40" />

        <div className="pointer-events-none relative z-10 flex h-full flex-col justify-between [&_a]:pointer-events-auto [&_button]:pointer-events-auto">
          <div className="flex items-start justify-between gap-2">
            <span className="flex flex-wrap items-center gap-1.5">
              {code && <span className="rounded-md bg-white/20 px-2.5 py-1 text-[11px] font-bold backdrop-blur-md">{code}</span>}
              {badges}
            </span>
            {topRight}
          </div>
          {bannerNote && <div className="text-right text-xs opacity-80">{bannerNote}</div>}
        </div>
      </div>

      <div className="flex flex-1 flex-col justify-between p-4">
        <div>
          <Link
            href={href}
            className="line-clamp-2 block text-[15.5px] font-black text-slate-900 transition hover:text-brand"
          >
            {name}
          </Link>
          {subtitle && <p className="mt-1 line-clamp-1 text-[12.5px] text-slate-500">{subtitle}</p>}
        </div>
        {children && <div className="mt-4 border-t border-slate-100 pt-3">{children}</div>}
      </div>
    </div>
  );
}

export function CourseProgressFooter({ href, percent }: { href: string; percent: number }) {
  const { t } = useI18n();
  return (
    <>
      <div className="mb-1.5 flex items-center justify-between text-[12px]">
        <span className="text-slate-500">{t("courseCard.progressLabel")}</span>
        <span className="font-bold text-blue-600">{percent}%</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full transition-all duration-300 ${percent === 100 ? "bg-emerald-500" : "bg-brand"}`}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className="mt-3 flex items-center justify-end">
        <Link href={href} className="flex items-center gap-1 text-[13px] font-bold text-blue-600 hover:underline">
          {t("courseCard.studyNow")} <span aria-hidden>→</span>
        </Link>
      </div>
    </>
  );
}

export function CourseProgressChip({ percent }: { percent: number }) {
  const { t } = useI18n();
  return percent === 100 ? (
    <span className="flex items-center gap-1 rounded-full bg-emerald-500/90 px-2.5 py-0.5 text-[11px] font-bold text-white shadow-xs">
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> {t("courseCard.completed")}
    </span>
  ) : (
    <span className="rounded-full bg-black/30 px-2.5 py-0.5 text-[11px] font-bold text-white">{percent}%</span>
  );
}

export function CourseAccessFooter({ href, studentCount }: { href: string; studentCount: number }) {
  const { t } = useI18n();
  return (
    <div className="flex items-center justify-between">
      <span className="text-[12px] text-slate-500">{t("courseCard.studentsCount", { count: studentCount })}</span>
      <Link href={href} className="flex items-center gap-1 text-[13px] font-bold text-blue-600 hover:underline">
        {t("courseCard.enter")} <span aria-hidden>→</span>
      </Link>
    </div>
  );
}
