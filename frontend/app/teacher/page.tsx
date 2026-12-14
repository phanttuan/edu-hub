"use client";

import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { BookOpen, ClipboardList, FilePen, FileText, PenLine, Plus } from "lucide-react";
import GreetingHeader from "../components/common/GreetingHeader";
import { useCourseActions } from "./components/useCourseActions";
import KebabMenu from "@/components/ui/KebabMenu";
import { toast } from "@/components/ui/Toast";
import { queryKeys } from "@/lib/query/keys";
import RecentNotificationsCard from "../components/notifications/RecentNotificationsCard";
import {
  ActivityIcon,
  activityHref,
  activityKindLabel,
  Badge,
  DashboardCard,
  EventsCard,
  PanelState,
  RowLink,
  StatGrid,
  StatTile,
} from "../components/dashboard/dashboard-ui";
import CourseCoverCard, { CourseAccessFooter } from "../components/course/CourseCoverCard";
import { fetchTeacherCourses } from "@/lib/api/course-api";
import type { TeacherDashboard, TeacherDraftItem } from "@/lib/api/dashboard-api";
import { dateLabel, useDashboard, useTodayLabel } from "@/lib/dashboard/use-dashboard";
import { useI18n } from "@/lib/i18n";
import type { BackendCourseStatus, CourseDto } from "@/lib/types/course";
import { useDisplayName } from "@/lib/use-display-name";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";
import { htmlToPlainText } from "@/lib/rich-html";

const COURSE_PREVIEW = 3;

function draftHref(item: TeacherDraftItem): string {
  if (item.kind === "LESSON") return `/teacher/content/courses/${item.course.id}/lessons/${item.id}/edit`;
  return activityHref("teacher", { kind: item.kind, id: item.id, course: item.course });
}

export default function TeacherDashboardPage() {
  const { t } = useI18n();
  usePageTitle(t("dashboard.teacher.pageTitle"));
  const [search, setSearch] = useState("");
  const name = useDisplayName();
  const today = useTodayLabel();
  const { data, loading, error, reload } = useDashboard<TeacherDashboard>();

  const statusLabels: Record<BackendCourseStatus, string> = {
    ACTIVE: t("courseStatus.openShort"),
    CLOSED: t("courseStatus.CLOSED"),
    ARCHIVED: t("courseStatus.ARCHIVED"),
  };

  // NC-C4: khóa học của giáo viên qua TanStack Query
  const queryClient = useQueryClient();
  const coursesQuery = useQuery({
    queryKey: queryKeys.course.list({ view: "teacher-dashboard", limit: 50 }),
    queryFn: () => fetchTeacherCourses({ limit: 50 }),
    staleTime: 0,
  });
  const courses: CourseDto[] = useMemo(() => coursesQuery.data?.items ?? [], [coursesQuery.data]);
  const coursesLoading = coursesQuery.isPending;
  const coursesError =
    coursesQuery.isError && !coursesQuery.data
      ? (coursesQuery.error as Error)?.message || t("dashboard.coursesLoadFailed")
      : "";
  const reloadCourses = () => void coursesQuery.refetch();

  const courseActions = useCourseActions({
    notify: (message) => toast.info(message),
    onChanged: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.course.all });
      reload();
    },
  });

  const visibleCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return courses.slice(0, COURSE_PREVIEW);
    return courses.filter((c) => `${c.name} ${c.courseCode ?? ""}`.toLowerCase().includes(q));
  }, [search, courses]);

  const stats = data?.stats;

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({
    activeId: "home",
    searchPlaceholder: t("dashboard.teacher.searchPlaceholder"),
    searchValue: search,
    onSearchChange: setSearch,
  });

  return (
    <>
      <GreetingHeader name={name} subtitle={t("dashboard.teacher.subtitle")} dateLabel={today} />

      <StatGrid>
        <StatTile
          icon={BookOpen}
          tone="blue"
          value={stats?.courses ?? 0}
          label={t("dashboard.teacher.statCourses")}
          href="/teacher/content/courses"
          loading={loading}
        />
        <StatTile
          icon={FilePen}
          tone="amber"
          value={stats?.drafts ?? 0}
          label={t("dashboard.teacher.statDrafts")}
          hint={stats ? (stats.drafts > 0 ? t("dashboard.teacher.draftsHiddenHint") : t("dashboard.teacher.allPublishedHint")) : undefined}
          loading={loading}
        />
        <StatTile
          icon={PenLine}
          tone="rose"
          value={stats?.toGrade ?? 0}
          label={t("dashboard.teacher.statToGrade")}
          href="/teacher/grading"
          loading={loading}
        />
        <StatTile
          icon={ClipboardList}
          tone="violet"
          value={stats?.openActivities ?? 0}
          label={t("dashboard.teacher.statOpenActivities")}
          loading={loading}
        />
      </StatGrid>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <DashboardCard
          title={t("dashboard.teacher.toGradeTitle")}
          count={stats?.toGrade}
          actionHref="/teacher/grading"
          actionLabel={t("dashboard.teacher.toGradeAction")}
        >
          <PanelState
            loading={loading}
            error={error}
            empty={(data?.toGrade.length ?? 0) === 0}
            emptyTitle={t("dashboard.teacher.emptyToGradeTitle")}
            emptyHint={t("dashboard.teacher.emptyToGradeHint")}
            onRetry={reload}
          />
          {!loading && !error && data && data.toGrade.length > 0 && (
            <ul>
              {data.toGrade.map((item) => (
                <RowLink
                  key={item.id}
                  href={activityHref("teacher", { kind: "ASSIGNMENT", id: item.id, course: item.course })}
                  leading={<ActivityIcon kind="ASSIGNMENT" />}
                  title={item.title}
                  subtitle={
                    <>
                      {item.course.courseCode ?? item.course.name} · {t("dashboard.teacher.oldestSubmittedPrefix", { date: dateLabel(item.oldestSubmittedAt) })}
                    </>
                  }
                  trailing={<Badge tone="rose">{t("dashboard.teacher.pendingBadge", { count: item.pending })}</Badge>}
                />
              ))}
            </ul>
          )}
        </DashboardCard>

        <DashboardCard title={t("dashboard.teacher.draftsTitle")} count={stats?.drafts}>
          <PanelState
            loading={loading}
            error={error}
            empty={(data?.drafts.length ?? 0) === 0}
            emptyTitle={t("dashboard.teacher.emptyDraftsTitle")}
            emptyHint={t("dashboard.teacher.emptyDraftsHint")}
            onRetry={reload}
          />
          {!loading && !error && data && data.drafts.length > 0 && (
            <ul>
              {data.drafts.map((item) => (
                <RowLink
                  key={`${item.kind}-${item.id}`}
                  href={draftHref(item)}
                  leading={
                    item.kind === "LESSON" ? (
                      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-emerald-50 text-emerald-600">
                        <FileText className="h-[18px] w-[18px]" aria-hidden />
                      </span>
                    ) : (
                      <ActivityIcon kind={item.kind} />
                    )
                  }
                  title={item.title}
                  subtitle={
                    <>
                      {item.kind === "LESSON" ? t("dashboard.teacher.lessonKind") : activityKindLabel(item.kind)} · {item.course.courseCode ?? item.course.name} ·{" "}
                      {t("dashboard.teacher.lastEditedPrefix", { date: dateLabel(item.updatedAt) })}
                    </>
                  }
                  trailing={<Badge tone="amber">{t("dashboard.teacher.draftBadge")}</Badge>}
                />
              ))}
            </ul>
          )}
        </DashboardCard>
      </div>

      <section className="mt-7">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-extrabold tracking-tight text-slate-900">{t("dashboard.myCourses")}</h2>
          <Link href="/teacher/content/courses" className="shrink-0 text-[13px] font-semibold text-blue-600 hover:text-blue-700">
            {t("dashboard.manageCourses")} <span aria-hidden>→</span>
          </Link>
        </div>
        {(coursesLoading || coursesError) && (
          <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5">
            <PanelState
              loading={coursesLoading}
              error={coursesError}
              empty={false}
              emptyTitle=""
              onRetry={reloadCourses}
            />
          </div>
        )}
        {!coursesLoading && !coursesError && courses.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-10 text-center">
            <BookOpen className="mx-auto h-9 w-9 text-slate-300" aria-hidden />
            <p className="mt-2 text-[14px] font-semibold text-slate-700">{t("dashboard.teacher.noCoursesTitle")}</p>
            <p className="mt-0.5 text-[12.5px] text-slate-500">{t("dashboard.teacher.noCoursesHint")}</p>
            <Link
              href="/teacher/content/courses"
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden /> {t("dashboard.teacher.createCourseBtn")}
            </Link>
          </div>
        )}
        {!coursesLoading && !coursesError && courses.length > 0 && visibleCourses.length === 0 && (
          <p className="rounded-2xl border border-slate-200/70 bg-white py-8 text-center text-[13px] text-slate-500">
            {t("dashboard.noMatchSearch", { query: search.trim() })}
          </p>
        )}
        {!coursesLoading && !coursesError && visibleCourses.length > 0 && (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {visibleCourses.map((c) => {
              const href = `/teacher/content/courses/${c.id}`;
              return (
                <CourseCoverCard
                  key={c.id}
                  href={href}
                  code={c.courseCode ?? ""}
                  name={c.name}
                  subtitle={htmlToPlainText(c.description) || statusLabels[c.status]}
                  muted={c.status === "ARCHIVED"}
                  badges={
                    c.status !== "ACTIVE" && (
                      <span
                        className={`rounded-md px-2.5 py-1 text-[11px] font-bold backdrop-blur-md ${
                          c.status === "ARCHIVED" ? "bg-slate-200/90 text-slate-700" : "bg-amber-300/90 text-amber-900"
                        }`}
                      >
                        {statusLabels[c.status]}
                      </span>
                    )
                  }
                  topRight={
                    <KebabMenu
                      label={t("dashboard.courseActionsAria", { name: c.name })}
                      items={courseActions.actionsFor(c)}
                      triggerClassName="grid h-8 w-8 place-items-center rounded-lg bg-black/20 text-white backdrop-blur-md transition hover:bg-black/40"
                    />
                  }
                  bannerNote={t("dashboard.modulesCount", { count: c._count?.modules ?? 0 })}
                >
                  <CourseAccessFooter href={href} studentCount={c._count?.enrollments ?? 0} />
                </CourseCoverCard>
              );
            })}
          </div>
        )}
      </section>

      <div className="mt-7 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <EventsCard audience="teacher" events={data?.events ?? []} loading={loading} error={error} onRetry={reload} />
        <RecentNotificationsCard audience="teacher" />
      </div>
      {courseActions.modal}
    </>
  );
}
