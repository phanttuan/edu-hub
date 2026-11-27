"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import AppShell from "./AppShell";
import { COURSE_LIST_HREF, type AppArea } from "./app-nav";
import TeacherTopbar from "@/app/teacher/components/TeacherTopbar";
import { useShellProfile } from "./use-shell-profile";

type RouteError = Error & { digest?: string };

export function ErrorCard({ error, reset, backHref, backLabel }: { error: RouteError; reset: () => void; backHref: string; backLabel: string }) {
  useEffect(() => {
    // Ghi ra console để lập trình viên / công cụ theo dõi lỗi thu thập được
    console.error(error);
  }, [error]);

  return (
    <div className="mx-auto my-10 w-full max-w-[480px] rounded-2xl border border-slate-200/70 bg-white p-8 text-center shadow-sm" role="alert">
      <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-amber-50 text-amber-600">
        <TriangleAlert className="h-6 w-6" aria-hidden />
      </span>
      <h1 className="mt-4 text-[20px] font-extrabold tracking-tight text-slate-900">Trang này gặp lỗi</h1>
      <p className="mt-2 text-[14px] leading-relaxed text-slate-600">
        Phần nội dung này không hiển thị được. Bạn có thể thử lại hoặc chuyển sang mục khác ở thanh bên.
      </p>
      {error.digest && <p className="mt-2 text-[12px] text-slate-500">Mã lỗi: {error.digest}</p>}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <button
          type="button"
          onClick={reset}
          className="rounded-xl bg-brand px-5 py-2.5 text-[14px] font-semibold text-brand-foreground shadow-sm transition hover:bg-brand-hover focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft"
        >
          Thử lại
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
 * Màn lỗi theo khu vực (CS-56): lỗi ở một trang chỉ thay phần nội dung, thanh bên + thanh trên vẫn còn
 * để người dùng đi tiếp sang mục khác thay vì mất cả ứng dụng.
 */
export function AreaError({ area, error, reset }: { area: "teacher" | "student"; error: RouteError; reset: () => void }) {
  return (
    <AppShell area={area} activeId="">
      <ErrorCard error={error} reset={reset} backHref={HOME[area]} backLabel="Về trang tổng quan" />
    </AppShell>
  );
}

/** Màn lỗi bên trong một khóa học: giữ thanh trên + lối về danh sách khóa học / trang khóa học */
export function CourseAreaError({ area, error, reset }: { area: "teacher" | "student"; error: RouteError; reset: () => void }) {
  const pathname = usePathname() ?? "";
  const profile = useShellProfile();
  const listHref = COURSE_LIST_HREF[area];
  // /teacher/content/courses/123/lessons/9 → /teacher/content/courses/123
  const match = pathname.match(/^(\/(?:teacher|student)\/content\/courses\/[^/]+)/);
  const courseHref = match?.[1];
  const onCourseHome = courseHref === pathname;
  return (
    <div className="min-h-screen bg-[#f0f2f5]">
      <TeacherTopbar
        profile={profile}
        audience={area}
        showLogo
        logoHref={listHref}
        breadcrumbs={[
          { href: listHref, label: "Khóa học" },
          ...(courseHref && !onCourseHome ? [{ href: courseHref, label: "Trang khóa học" }] : []),
        ]}
        menuItems={[
          { label: "Hồ sơ cá nhân", href: `/${area}/profile` },
          { label: "Đăng xuất", href: "/login" },
        ]}
      />
      <div className="px-4">
        <ErrorCard
          error={error}
          reset={reset}
          backHref={courseHref && !onCourseHome ? courseHref : listHref}
          backLabel={courseHref && !onCourseHome ? "Về trang khóa học" : "Về danh sách khóa học"}
        />
      </div>
    </div>
  );
}

/** Khung chờ nội dung (dùng trong loading.tsx) — chỉ phần nội dung, không che thanh bên */
export function ContentSkeleton() {
  return (
    <div className="mx-auto w-full max-w-[1280px] space-y-4 px-4 py-6 sm:px-6" role="status" aria-label="Đang tải">
      <div className="h-8 w-64 animate-pulse rounded-lg bg-slate-200/80" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }).map((_, i) => (
          <div key={i} className="h-36 animate-pulse rounded-2xl bg-white shadow-sm ring-1 ring-slate-200/60" />
        ))}
      </div>
      <span className="sr-only">Đang tải…</span>
    </div>
  );
}

/** Khung chờ theo khu vực: thanh bên + thanh trên vẫn hiện trong lúc trang đang tải */
export function AreaLoading({ area }: { area: "teacher" | "student" }) {
  return (
    <AppShell area={area} activeId="">
      <ContentSkeleton />
    </AppShell>
  );
}
