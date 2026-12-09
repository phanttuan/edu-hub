"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { queryKeys } from "@/lib/query/keys";
import Link from "next/link";
import CourseCoverCard, { CourseProgressChip, CourseProgressFooter } from "@/app/components/course/CourseCoverCard";
import {
  LayoutGrid,
  List,
  Plus,
  Search,
} from "lucide-react";
import type { CourseProgressSummaryDto } from "@/lib/types/learning-content";
import { fetchMyCourseProgress } from "@/lib/api/learning-content-api";
import JoinCourseModal from "../components/JoinCourseModal";
import StudentCourseMenu from "../components/StudentCourseMenu";
import { toast } from "@/components/ui/Toast";
import { COURSE_STATUS_LABEL, type CourseDto } from "@/lib/types/course";
import { getIntlLocale, translate, useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

export default function StudentContentPage() {
  const { t, locale } = useI18n();
  usePageTitle(t("nav.courses"));
  const [topSearch, setTopSearch] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [sort, setSort] = useState<"name" | "progress">("name");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [joinOpen, setJoinOpen] = useState(false);
  const queryClient = useQueryClient();

  // NC-C4: khóa học + tiến độ của học viên qua TanStack Query
  const progressQuery = useQuery({
    queryKey: queryKeys.course.list({ view: "my-progress" }),
    queryFn: () => fetchMyCourseProgress(),
  });
  const courses: CourseProgressSummaryDto[] = useMemo(
    () => (progressQuery.error ? [] : progressQuery.data ?? []),
    [progressQuery.data, progressQuery.error],
  );
  const loading = progressQuery.isPending || (progressQuery.isFetching && !!progressQuery.error);
  const loadError = progressQuery.error
    ? (progressQuery.error as Error).message || translate("courseList.loadFailedFallback")
    : "";

  const handleJoinSuccess = async (_joined: CourseDto, message: string) => {
    setJoinOpen(false);
    toast.success(t("courseList.joinSuccessTitle"), message);
    await queryClient.invalidateQueries({ queryKey: queryKeys.course.all });
  };

  const filtered = useMemo(() => {
    const q = (query || topSearch).trim().toLowerCase();
    let list = [...courses];
    if (statusFilter === "in-progress") {
      list = list.filter((c) => (c.progressPercent || 0) < 100);
    } else if (statusFilter === "completed") {
      list = list.filter((c) => (c.progressPercent || 0) === 100);
    } else if (statusFilter === "ACTIVE" || statusFilter === "CLOSED" || statusFilter === "ARCHIVED") {
      list = list.filter((c) => c.status === statusFilter);
    }
    if (q) {
      list = list.filter(
        (c) => c.name.toLowerCase().includes(q) || c.owner?.fullName?.toLowerCase().includes(q)
      );
    }
    if (sort === "name") {
      list.sort((a, b) => a.name.localeCompare(b.name, getIntlLocale(locale)));
    } else if (sort === "progress") {
      list.sort((a, b) => (b.progressPercent || 0) - (a.progressPercent || 0));
    }
    return list;
  }, [courses, query, topSearch, statusFilter, sort, locale]);

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({
    activeId: "content",
    searchPlaceholder: t("courseList.searchCoursesPlaceholder"),
    searchValue: topSearch,
    onSearchChange: setTopSearch,
  });

  return (
    <>
      <div className="mx-auto w-full">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[26px] font-black tracking-tight text-slate-900">
              {t("courseList.studentTitle")}
            </h1>
            <p className="mt-0.5 text-[14px] text-slate-500">
              {t("courseList.studentSubtitle")}
            </p>
          </div>
          <button
            onClick={() => setJoinOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-5 py-2.5 text-[14px] font-bold text-white shadow-md shadow-blue-600/20 transition hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" /> {t("courseList.joinCourseBtn")}
          </button>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[16px] font-bold text-slate-800">
              {t("courseList.overviewHeading")}
            </h2>
            <div className="text-[12px] font-semibold text-slate-600">
              {t("courseList.studentHasCount", { count: filtered.length })}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-semibold text-slate-700 outline-none focus:border-blue-500"
            >
              <option value="all">{t("courseList.filterAll")}</option>
              <option value="in-progress">{t("courseList.filterInProgress")}</option>
              <option value="completed">{t("courseList.filterCompleted")}</option>
              <option value="ACTIVE">{COURSE_STATUS_LABEL.ACTIVE}</option>
              <option value="CLOSED">{COURSE_STATUS_LABEL.CLOSED}</option>
              <option value="ARCHIVED">{COURSE_STATUS_LABEL.ARCHIVED}</option>
            </select>

            <div className="relative min-w-[200px] flex-1">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("courseList.searchShortPlaceholder")}
                className="h-10 w-full rounded-lg border border-slate-300 pl-9 pr-3 text-[13px] outline-none focus:border-blue-500"
              />
            </div>

            <select
              value={sort}
              onChange={(e) => setSort(e.target.value as "name" | "progress")}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none focus:border-blue-500"
            >
              <option value="name">{t("courseList.sortName")}</option>
              <option value="progress">{t("courseList.sortProgress")}</option>
            </select>

            <div className="flex overflow-hidden rounded-lg border border-slate-300">
              <button
                onClick={() => setView("grid")}
                title={t("courseList.viewGridTitle")}
                className={`flex h-10 items-center gap-1.5 px-3 text-[13px] font-semibold ${
                  view === "grid"
                    ? "bg-brand text-white"
                    : "bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <LayoutGrid className="h-4 w-4" /> {t("courseList.viewGrid")}
              </button>
              <button
                onClick={() => setView("list")}
                title={t("courseList.viewListTitle")}
                className={`flex h-10 items-center gap-1.5 px-3 text-[13px] font-semibold ${
                  view === "list"
                    ? "bg-brand text-white"
                    : "bg-white text-slate-600 hover:bg-slate-50"
                }`}
              >
                <List className="h-4 w-4" /> {t("courseList.viewList")}
              </button>
            </div>
          </div>
        </div>

        {loading ? (
          <div className="mt-12 flex flex-col items-center justify-center py-12 text-center">
            <div className="h-9 w-9 animate-spin rounded-full border-3 border-blue-600 border-t-transparent" />
            <p className="mt-3 text-sm font-medium text-slate-500">{t("courseList.loadingCourses")}</p>
          </div>
        ) : loadError ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border border-rose-200 bg-rose-50 py-12 text-center">
            <h3 className="text-base font-bold text-rose-800">{t("courseList.loadFailedTitle")}</h3>
            <p className="mt-1 max-w-md text-sm text-rose-700">{loadError}</p>
            <button
              onClick={() => void progressQuery.refetch()}
              className="mt-4 rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover"
            >
              {t("courseList.retryBtn")}
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-white py-16 text-center">
            <div className="grid h-16 w-16 place-items-center rounded-2xl bg-blue-50 text-3xl">
              🎓
            </div>
            <h3 className="mt-4 text-lg font-bold text-slate-800">{t("courseList.emptyTitle")}</h3>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              {query || statusFilter !== "all"
                ? t("courseList.emptyFilteredBody")
                : t("courseList.emptyStudentInitialBody")}
            </p>
            <button
              onClick={() => setJoinOpen(true)}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" /> {t("courseList.joinWithCodeBtn")}
            </button>
          </div>
        ) : view === "grid" ? (
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((course) => {
              const pct = course.progressPercent || 0;
              const href = `/student/content/courses/${course.id}`;
              return (
                <CourseCoverCard
                  key={course.id}
                  href={href}
                  name={course.name}
                  subtitle={course.owner?.fullName || t("courseList.teacherFallback")}
                  topRight={
                    <span className="flex shrink-0 items-center gap-1.5">
                      <CourseProgressChip percent={pct} />
                      <StudentCourseMenu courseId={course.id} courseName={course.name} />
                    </span>
                  }
                  bannerNote={t("courseList.completedItemsBanner", {
                    done: course.completedItems ?? course.completedLessons ?? 0,
                    total: course.totalItems ?? course.totalLessons ?? 0,
                  })}
                  badges={
                    course.status !== "ACTIVE" ? (
                      <span className="rounded-md bg-slate-900/60 px-2 py-1 text-[11px] font-bold text-white">
                        {COURSE_STATUS_LABEL[course.status]}
                      </span>
                    ) : undefined
                  }
                >
                  <CourseProgressFooter href={href} percent={pct} />
                </CourseCoverCard>
              );
            })}
          </div>
        ) : (
          <div className="mt-6 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
            {filtered.map((course) => (
              <div
                key={course.id}
                className="flex items-center justify-between p-4 hover:bg-slate-50 transition"
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className="h-12 w-16 shrink-0 rounded-lg bg-cover bg-center border border-slate-200 shadow-2xs"
                    style={{ backgroundImage: `url('/images/course-default-avatar.jpg')` }}
                  />
                  <div>
                    <Link
                      href={`/student/content/courses/${course.id}`}
                      className="text-[15px] font-bold text-slate-900 hover:text-blue-600"
                    >
                      {course.name}
                    </Link>
                    <p className="text-[12.5px] text-slate-500">
                      {course.owner?.fullName || t("courseList.teacherFallback")} • {COURSE_STATUS_LABEL[course.status]} •{" "}
                      {t("courseList.progressInline", { percent: course.progressPercent })}
                    </p>
                  </div>
                </div>
                <Link
                  href={`/student/content/courses/${course.id}`}
                  className="rounded-lg bg-brand px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-blue-700 shadow-xs"
                >
                  {t("courseList.studyBtn")}
                </Link>
              </div>
            ))}
          </div>
        )}
      </div>
      <JoinCourseModal open={joinOpen} onClose={() => setJoinOpen(false)} onSuccess={handleJoinSuccess} />
    </>
  );
}
