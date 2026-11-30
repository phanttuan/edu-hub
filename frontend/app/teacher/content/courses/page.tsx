"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import CourseCoverCard, { CourseAccessFooter } from "@/app/components/course/CourseCoverCard";
import {
  LayoutGrid,
  List,
  Plus,
  Search,
  Archive,
  ArrowLeft,
} from "lucide-react";
import TeacherShell from "../../components/TeacherShell";
import { fetchTeacherCourses } from "@/lib/api/course-api";
import { COURSE_STATUS_LABEL, type BackendCourseStatus, type CourseDto } from "@/lib/types/course";
import KebabMenu from "@/components/ui/KebabMenu";
import { useCourseActions } from "../../components/useCourseActions";
import { getIntlLocale, translate, useI18n } from "@/lib/i18n";

type CourseFilter = "current" | BackendCourseStatus;

const STATUS_LABEL = COURSE_STATUS_LABEL;
const PAGE_SIZE = 12;

export default function TeacherCoursesPage() {
  const { t, locale } = useI18n();
  const [topSearch, setTopSearch] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<CourseFilter>("current");
  const [sort, setSort] = useState<"name" | "newest" | "updated">("updated");
  const [view, setView] = useState<"grid" | "list">("grid");

  const [courses, setCourses] = useState<CourseDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [archivedCount, setArchivedCount] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);

  const [toast, setToast] = useState<{ message: string; id: number } | null>(null);
  const toastMessage = toast?.message ?? "";
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const showToast = (message: string) => setToast((prev) => ({ message, id: (prev?.id ?? 0) + 1 }));

  const rawSearch = (query || topSearch).trim();
  const [search, setSearch] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(rawSearch);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(timer);
  }, [rawSearch]);

  useEffect(() => {
    let isActive = true;
    void Promise.resolve().then(() => {
      if (!isActive) return;
      setLoading(true);
      setLoadError("");
    });
    Promise.all([
      fetchTeacherCourses({
        status: statusFilter === "current" ? undefined : statusFilter,
        search: search || undefined,
        page,
        limit: PAGE_SIZE,
      }),
      fetchTeacherCourses({ status: "ARCHIVED", limit: 1 }),
    ])
      .then(([res, archived]) => {
        if (!isActive) return;
        setCourses(res?.items ?? []);
        setTotal(res?.meta?.total ?? 0);
        setTotalPages(Math.max(1, res?.meta?.totalPages ?? 1));
        setArchivedCount(archived?.meta?.total ?? 0);
      })
      .catch((err) => {
        if (!isActive) return;
        setCourses([]);
        setLoadError((err as Error)?.message || translate("courseList.loadFailedFallback"));
      })
      .finally(() => {
        if (isActive) setLoading(false);
      });
    return () => {
      isActive = false;
    };
  }, [statusFilter, search, page, reloadKey]);

  const refreshData = async () => setReloadKey((k) => k + 1);

  const courseActions = useCourseActions({ notify: showToast, onChanged: refreshData });

  const filtered = useMemo(() => {
    const list = [...courses];
    if (sort === "name") {
      list.sort((a, b) => a.name.localeCompare(b.name, getIntlLocale(locale)));
    } else if (sort === "newest") {
      list.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    }
    return list;
  }, [courses, sort, locale]);

  const viewingArchived = statusFilter === "ARCHIVED";

  return (
    <TeacherShell
      activeId="content"
      activeHref="/teacher/content/courses"
      searchPlaceholder={t("courseList.searchCoursesPlaceholder")}
      searchValue={topSearch}
      onSearchChange={setTopSearch}
    >
      <div className="mx-auto w-full">
        {toastMessage && (
          <div className="fixed bottom-6 right-6 z-[100] flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-[13.5px] font-medium text-white shadow-2xl">
            <span>{toastMessage}</span>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-[26px] font-black tracking-tight text-slate-900">
              {t("courseList.teacherTitle")}
            </h1>
            <p className="mt-0.5 text-[14px] text-slate-500">
              {t("courseList.teacherSubtitle")}
            </p>
          </div>
          <button
            onClick={courseActions.openCreate}
            className="inline-flex items-center gap-1.5 rounded-xl bg-brand px-5 py-2.5 text-[14px] font-bold text-white shadow-md shadow-blue-600/20 transition hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" /> {t("courseList.createCourseBtn")}
          </button>
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200/90 bg-white p-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-[16px] font-bold text-slate-800">
              {t("courseList.overviewHeading")}
            </h2>
            <div className="text-[12px] font-semibold text-slate-600">
              {t("courseList.foundCount", { count: total })}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center gap-3">
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as CourseFilter);
                setPage(1);
              }}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-[13px] font-semibold text-slate-700 outline-none focus:border-blue-500"
            >
              <option value="current">{t("courseList.filterCurrent")}</option>
              <option value="ACTIVE">{STATUS_LABEL.ACTIVE}</option>
              <option value="CLOSED">{STATUS_LABEL.CLOSED}</option>
              <option value="ARCHIVED">
                {STATUS_LABEL.ARCHIVED} ({archivedCount})
              </option>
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
              onChange={(e) => setSort(e.target.value as "name" | "newest" | "updated")}
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-[13px] text-slate-700 outline-none focus:border-blue-500"
            >
              <option value="name">{t("courseList.sortName")}</option>
              <option value="newest">{t("courseList.sortNewest")}</option>
              <option value="updated">{t("courseList.sortUpdated")}</option>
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

        {viewingArchived && !loading && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100 px-4 py-3">
            <p className="flex items-center gap-2.5 text-[13.5px] text-slate-700">
              <Archive className="h-5 w-5 shrink-0 text-slate-500" />
              <span>
                <strong className="text-slate-900">{t("courseList.archivedBannerStrong")}</strong>{" "}
                {t("courseList.archivedBannerBody")}{" "}
                <strong>{t("courseList.archivedBannerMenuHint")}</strong>{" "}
                {t("courseList.archivedBannerSuffix")}
              </span>
            </p>
            <button
              onClick={() => setStatusFilter("current")}
              className="flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
            >
              <ArrowLeft className="h-4 w-4" /> {t("courseList.backToCourses")}
            </button>
          </div>
        )}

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
              onClick={() => setReloadKey((k) => k + 1)}
              className="mt-4 rounded-xl bg-brand px-5 py-2 text-sm font-semibold text-white hover:bg-brand-hover"
            >
              {t("courseList.retryBtn")}
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-8 flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-white py-16 text-center">
            <div className="grid h-16 w-16 place-items-center rounded-2xl bg-blue-50 text-3xl">
              📚
            </div>
            <h3 className="mt-4 text-lg font-bold text-slate-800">
              {viewingArchived ? t("courseList.emptyArchivedTitle") : t("courseList.emptyTitle")}
            </h3>
            <p className="mt-1 max-w-sm text-sm text-slate-500">
              {viewingArchived
                ? t("courseList.emptyArchivedBody")
                : search
                  ? t("courseList.emptyFilteredBody")
                  : statusFilter !== "current"
                    ? t("courseList.emptyStatusBody")
                    : t("courseList.emptyTeacherInitialBody")}
            </p>
            <button
              hidden={viewingArchived}
              onClick={courseActions.openCreate}
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-blue-500/20 hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" /> {t("courseList.createCourseBtn")}
            </button>
          </div>
        ) : view === "grid" ? (
          <div className="mt-6 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((course) => {
              const href = `/teacher/content/courses/${course.id}`;
              return (
                <CourseCoverCard
                  key={course.id}
                  href={href}
                  code={course.courseCode}
                  name={course.name}
                  subtitle={course.description || STATUS_LABEL[course.status]}
                  muted={course.status === "ARCHIVED"}
                  badges={
                    course.status !== "ACTIVE" && (
                      <span
                        className={`rounded-md px-2.5 py-1 text-[11px] font-bold backdrop-blur-md ${
                          course.status === "ARCHIVED" ? "bg-slate-200/90 text-slate-700" : "bg-slate-700/80 text-white"
                        }`}
                      >
                        {STATUS_LABEL[course.status]}
                      </span>
                    )
                  }
                  topRight={
                    <KebabMenu
                      label={t("courseCard.actionsFor", { name: course.name })}
                      items={courseActions.actionsFor(course)}
                      triggerClassName="grid h-8 w-8 place-items-center rounded-lg bg-black/20 text-white backdrop-blur-md transition hover:bg-black/40"
                    />
                  }
                  bannerNote={`${t("courseList.topicsCount", { count: course._count?.modules ?? 0 })}${course.status === "ACTIVE" && course.joinEnabled === false ? t("courseList.joinPausedSuffix") : ""}`}
                >
                  <CourseAccessFooter href={href} studentCount={course._count?.enrollments ?? 0} />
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
                    className={`h-12 w-16 shrink-0 rounded-lg bg-cover bg-center border border-slate-200 shadow-2xs ${
                      course.status === "ARCHIVED" ? "grayscale opacity-70" : ""
                    }`}
                    style={{ backgroundImage: `url('/images/course-default-avatar.jpg')` }}
                  />
                  <div>
                    <Link
                      href={`/teacher/content/courses/${course.id}`}
                      className="text-[15px] font-bold text-slate-900 hover:text-blue-600"
                    >
                      {course.name}
                    </Link>
                    <p className="text-[12.5px] text-slate-500">
                      {course.courseCode} · {STATUS_LABEL[course.status]}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <Link
                    href={`/teacher/content/courses/${course.id}`}
                    className="rounded-lg bg-blue-50 px-3.5 py-1.5 text-[13px] font-semibold text-blue-600 hover:bg-blue-100"
                  >
                    {t("courseList.openCourseBtn")}
                  </Link>
                  <KebabMenu label={t("courseCard.actionsFor", { name: course.name })} items={courseActions.actionsFor(course).slice(1)} />
                </div>
              </div>
            ))}
          </div>
        )}

        {!loading && !loadError && totalPages > 1 && (
          <nav className="mt-6 flex items-center justify-center gap-3 text-[13px]" aria-label={t("courseList.paginationAria")}>
            <button
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              disabled={page <= 1}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              {t("courseList.prevPage")}
            </button>
            <span className="font-medium text-slate-600">
              {t("courseList.pageIndicator", { page, totalPages })}
            </span>
            <button
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              disabled={page >= totalPages}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
            >
              {t("courseList.nextPage")}
            </button>
          </nav>
        )}

        {courseActions.modal}
      </div>
    </TeacherShell>
  );
}
