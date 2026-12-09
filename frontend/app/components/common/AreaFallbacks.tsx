"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { COURSE_LIST_HREF, type AppArea } from "./app-nav";
import TeacherTopbar from "@/app/teacher/components/TeacherTopbar";
import { useShellProfile } from "./use-shell-profile";

type RouteError = Error & { digest?: string };

export function ErrorCard({ error, reset, backHref, backLabel }: { error: RouteError; reset: () => void; backHref: string; backLabel: string }) {
  const { t } = useI18n();

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto my-10 w-full max-w-[480px] rounded-2xl border border-slate-200/70 bg-white p-8 text-center shadow-sm" role="alert">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-amber-50 text-amber-600">
        <TriangleAlert className="h-6 w-6" aria-hidden />
      </span>
      <h1 className="mt-4 text-[20px] font-extrabold tracking-tight text-slate-900">{t("errors.areaTitle")}</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-slate-600">{t("errors.areaDesc")}</p>
      {error.digest && <p className="mt-2 text-[12px] text-slate-500">{t("errors.errorCode", { code: error.digest })}</p>}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={reset}
          className="rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-brand-foreground shadow-sm transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
        >
          {t("common.retry")}
        </button>
        <Link
          href={backHref}
          className="rounded-xl border border-slate-200 bg-white px-5 py-2.5 text-[14px] font-semibold text-slate-700 transition hover:bg-slate-50"
        >
          {backLabel}
        </Link>
      </div>
    </div>
  );
}

const HOME: Record<AppArea, string> = { teacher: "/teacher", student: "/student", admin: "/admin" };

/**
 * Lỗi trong một khu vực (error.tsx): chỉ thay phần nội dung — khung (thanh bên, thanh đầu) do layout của khu vực
 * vẽ và vẫn giữ nguyên (NC-C1), người dùng chuyển sang trang khác được ngay.
 */
export function AreaError({ area, error, reset }: { area: AppArea; error: RouteError; reset: () => void }) {
  const { t } = useI18n();
  return <ErrorCard error={error} reset={reset} backHref={HOME[area]} backLabel={t("common.backToOverview")} />;
}

export function CourseAreaError({ area, error, reset }: { area: "teacher" | "student"; error: RouteError; reset: () => void }) {
  const { t } = useI18n();
  const pathname = usePathname() ?? "";
  const profile = useShellProfile();
  const listHref = COURSE_LIST_HREF[area];
  const match = pathname.match(/^(\/(?:teacher|student)\/content\/courses\/[^/]+)/);
  const courseHref = match?.[1];
  const onCourseHome = courseHref === pathname;
  return (
    <div className="min-h-screen bg-app">
      <TeacherTopbar
        profile={profile}
        audience={area}
        showLogo
        logoHref={listHref}
        breadcrumbs={[
          { href: listHref, label: t("nav.courses") },
          ...(courseHref && !onCourseHome ? [{ href: courseHref, label: t("nav.coursePage") }] : []),
        ]}
        menuItems={[
          { label: t("nav.profile"), href: `/${area}/profile` },
          { label: t("nav.logout"), href: "/login", isLogout: true },
        ]}
      />
      <div className="px-4">
        <ErrorCard
          error={error}
          reset={reset}
          backHref={courseHref && !onCourseHome ? courseHref : listHref}
          backLabel={courseHref && !onCourseHome ? t("common.backToCourse") : t("common.backToCourses")}
        />
      </div>
    </div>
  );
}

export function ContentSkeleton() {
  const { t } = useI18n();
  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-4 px-4 py-6 sm:px-6" role="status" aria-label={t("common.loading")}>
      <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200/80" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-36 animate-pulse rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/60" />
        ))}
      </div>
      <span className="sr-only">{t("common.loading")}</span>
    </div>
  );
}

/**
 * Khung chờ của một khu vực (loading.tsx) — chỉ phần nội dung, khung do layout giữ nguyên (NC-C1).
 * `area` giữ để tương thích nơi gọi cũ.
 */
export function AreaLoading({ area: _area }: { area?: AppArea }) {
  void _area;
  return <ContentSkeleton />;
}
