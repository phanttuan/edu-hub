"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, CalendarDays, CheckCircle2, Plus, TrendingUp } from "lucide-react";
import GreetingHeader from "../components/common/GreetingHeader";
import StudentShell, { Toast } from "./components/StudentShell";
import JoinCourseModal from "./components/JoinCourseModal";
import StudentCourseMenu from "./components/StudentCourseMenu";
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
import CourseCoverCard, { CourseProgressChip, CourseProgressFooter } from "../components/course/CourseCoverCard";
import { fetchMyCourseProgress } from "@/lib/api/learning-content-api";
import type { StudentDashboard, StudentTodoItem } from "@/lib/api/dashboard-api";
import { dateLabel, dateTimeLabel, dueBadge, scoreLabel, useDashboard, useTodayLabel } from "@/lib/dashboard/use-dashboard";
import { useI18n } from "@/lib/i18n";
import type { CourseDto } from "@/lib/types/course";
import type { CourseProgressSummaryDto } from "@/lib/types/learning-content";
import { useDisplayName } from "@/lib/use-display-name";
import { usePageTitle } from "@/lib/use-page-title";

const COURSE_PREVIEW = 3;

function TodoBadge({ item, now }: { item: StudentTodoItem; now: Date }) {
  const { t } = useI18n();
  if (item.inProgress) return <Badge tone="amber">{t("dashboard.todoBadgeInProgress")}</Badge>;
  if (item.opensAt) return <Badge>{t("dashboard.todoBadgeNotOpen")}</Badge>;
  if (item.overdue)
    return (
      <Badge tone="rose">
        {item.lateUntil
          ? t("dashboard.todoBadgeOverdueUntil", { date: dateLabel(item.lateUntil) })
          : t("dashboard.todoBadgeOverdueLate")}
      </Badge>
    );
  const due = dueBadge(item.dueAt, now);
  return <Badge tone={due.urgent ? "rose" : "slate"}>{due.label}</Badge>;
}

export default function StudentDashboardPage() {
  const { t } = useI18n();
  usePageTitle(t("dashboard.student.pageTitle"));
  const [search, setSearch] = useState("");
  const [toast, setToast] = useState("");
  const [joinOpen, setJoinOpen] = useState(false);
  const name = useDisplayName();
  const today = useTodayLabel();
  const { data, loading, error, reload } = useDashboard<StudentDashboard>();

  const [courses, setCourses] = useState<CourseProgressSummaryDto[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [coursesError, setCoursesError] = useState("");
  const [coursesAttempt, setCoursesAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    fetchMyCourseProgress()
      .then((list) => {
        if (!active) return;
        setCourses(list);
        setCoursesError("");
      })
      .catch((err) => {
        if (active) setCoursesError((err as Error)?.message || t("dashboard.coursesLoadFailed"));
      })
      .finally(() => {
        if (active) setCoursesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [coursesAttempt, t]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 2500);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const visibleCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return courses.slice(0, COURSE_PREVIEW);
    return courses.filter((c) => `${c.name} ${c.courseCode ?? ""}`.toLowerCase().includes(q));
  }, [search, courses]);

  const lessonProgress = useMemo(() => {
    const total = courses.reduce((sum, c) => sum + (c.totalLessons || 0), 0);
    const done = courses.reduce((sum, c) => sum + (c.completedLessons || 0), 0);
    return { total, done, percent: total > 0 ? Math.round((done / total) * 100) : 0 };
  }, [courses]);

  const now = new Date();
  const stats = data?.stats;

  return (
    <StudentShell
      activeId="home"
      searchPlaceholder={t("dashboard.student.searchPlaceholder")}
      searchValue={search}
      onSearchChange={setSearch}
    >
      <GreetingHeader name={name} subtitle={t("dashboard.student.subtitle")} dateLabel={today} />

      <StatGrid>
        <StatTile
          icon={BookOpen}
          tone="blue"
          value={coursesLoading || coursesError ? (stats?.courses ?? 0) : courses.length}
          label={t("dashboard.student.statCourses")}
          href="/student/content"
          loading={coursesLoading && loading}
        />
        <StatTile
          icon={TrendingUp}
          tone="emerald"
          value={coursesLoading || coursesError ? "—" : `${lessonProgress.percent}%`}
          label={t("dashboard.student.statProgress")}
          hint={
            coursesLoading || coursesError
              ? undefined
              : lessonProgress.total > 0
                ? t("dashboard.student.lessonsCompletedHint", { done: lessonProgress.done, total: lessonProgress.total })
                : t("dashboard.student.noLessonsHint")
          }
          href="/student/content"
          loading={coursesLoading}
        />
        <StatTile
          icon={CheckCircle2}
          tone="violet"
          value={stats ? `${stats.completedActivities}/${stats.totalActivities}` : "—"}
          label={t("dashboard.student.statActivities")}
          hint={
            stats
              ? stats.totalActivities === 0
                ? t("dashboard.student.noActivitiesHint")
                : stats.todo > 0
                  ? t("dashboard.student.todoRemainingHint", { count: stats.todo })
                  : t("dashboard.student.allCaughtUpHint")
              : undefined
          }
          loading={loading}
        />
        <StatTile
          icon={CalendarDays}
          tone="amber"
          value={stats?.upcomingEvents ?? 0}
          label={t("dashboard.student.statUpcomingEvents")}
          href="/student/schedule"
          loading={loading}
        />
      </StatGrid>

      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <DashboardCard title={t("dashboard.student.todoTitle")} count={stats?.todo} actionHref="/student/todo">
          <PanelState
            loading={loading}
            error={error}
            empty={(data?.todo.length ?? 0) === 0}
            emptyTitle={t("dashboard.student.emptyTodoTitle")}
            emptyHint={t("dashboard.student.emptyTodoHint")}
            onRetry={reload}
          />
          {!loading && !error && data && data.todo.length > 0 && (
            <>
              <ul>
                {data.todo.map((item) => (
                  <RowLink
                    key={`${item.kind}-${item.id}`}
                    href={activityHref("student", item)}
                    leading={<ActivityIcon kind={item.kind} />}
                    title={item.title}
                    subtitle={
                      <>
                        {activityKindLabel(item.kind)} · {item.course.name} ·{" "}
                        {item.opensAt
                          ? t("dashboard.opensAtPrefix", { time: dateTimeLabel(item.opensAt) })
                          : t("dashboard.dueAtPrefix", { time: dateTimeLabel(item.dueAt) })}
                      </>
                    }
                    trailing={<TodoBadge item={item} now={now} />}
                  />
                ))}
              </ul>
              {data.stats.todo > data.todo.length && (
                <p className="mt-2 border-t border-slate-100 pt-3 text-center text-[12.5px] text-slate-500">
                  {t("dashboard.student.moreTodoPrefix", { count: data.stats.todo - data.todo.length })}
                  <Link href="/student/todo" className="font-semibold text-blue-600 hover:underline">
                    {t("dashboard.student.moreTodoLink")}
                  </Link>
                </p>
              )}
            </>
          )}
        </DashboardCard>

        <DashboardCard
          title={
            stats?.averageScore != null
              ? t("dashboard.student.recentGradesWithAvg", { avg: scoreLabel(stats.averageScore) })
              : t("dashboard.student.recentGradesTitle")
          }
          actionHref="/student/grades"
          actionLabel={t("nav.grades")}
        >
          <PanelState
            loading={loading}
            error={error}
            empty={(data?.recentGrades.length ?? 0) === 0}
            emptyTitle={t("dashboard.student.emptyGradesTitle")}
            emptyHint={t("dashboard.student.emptyGradesHint")}
            onRetry={reload}
          />
          {!loading && !error && data && data.recentGrades.length > 0 && (
            <ul>
              {data.recentGrades.map((g) => (
                <RowLink
                  key={g.id}
                  href={`/student/content/courses/${g.course.id}?tab=grades`}
                  leading={<ActivityIcon kind={g.kind} />}
                  title={g.title}
                  subtitle={
                    <>
                      {g.course.name} · {dateLabel(g.gradedAt)}
                    </>
                  }
                  trailing={
                    <span className="text-[15px] font-extrabold tabular-nums text-emerald-600">
                      {scoreLabel(g.score)}
                      <span className="text-[12.5px] font-medium text-slate-600"> / {scoreLabel(g.maxScore)}</span>
                    </span>
                  }
                />
              ))}
            </ul>
          )}
        </DashboardCard>
      </div>

      {!loading && !error && data && data.missing.length > 0 && (
        <div className="mt-5">
          <DashboardCard title={t("dashboard.student.missingTitle")} count={stats?.missing} actionHref="/student/todo#thieu-bai">
            <ul>
              {data.missing.map((item) => (
                <RowLink
                  key={`${item.kind}-${item.id}`}
                  href={activityHref("student", item)}
                  leading={<ActivityIcon kind={item.kind} />}
                  title={item.title}
                  subtitle={
                    <>
                      {activityKindLabel(item.kind)} · {item.course.name} · {t("dashboard.dueAtPrefix", { time: dateTimeLabel(item.dueAt) })}
                    </>
                  }
                  trailing={<Badge tone="rose">{item.reason === "CLOSED" ? t("dashboard.closedBadge") : t("dashboard.overdue")}</Badge>}
                />
              ))}
            </ul>
          </DashboardCard>
        </div>
      )}

      <section className="mt-7">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-extrabold tracking-tight text-slate-900">{t("dashboard.myCourses")}</h2>
          <Link href="/student/content" className="shrink-0 text-[13px] font-semibold text-blue-600 hover:text-blue-700">
            {t("dashboard.viewAll")} <span aria-hidden>→</span>
          </Link>
        </div>
        {(coursesLoading || coursesError) && (
          <div className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5">
            <PanelState
              loading={coursesLoading}
              error={coursesError}
              empty={false}
              emptyTitle=""
              onRetry={() => {
                setCoursesLoading(true);
                setCoursesAttempt((n) => n + 1);
              }}
            />
          </div>
        )}
        {!coursesLoading && !coursesError && courses.length === 0 && (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-white py-10 text-center">
            <BookOpen className="mx-auto h-9 w-9 text-slate-300" aria-hidden />
            <p className="mt-2 text-[14px] font-semibold text-slate-700">{t("dashboard.student.noCoursesTitle")}</p>
            <p className="mt-0.5 text-[12.5px] text-slate-500">{t("dashboard.student.noCoursesHint")}</p>
            <button
              type="button"
              onClick={() => setJoinOpen(true)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden /> {t("dashboard.student.joinCourseBtn")}
            </button>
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
              const href = `/student/content/courses/${c.id}`;
              const percent = c.progressPercent || 0;
              return (
                <CourseCoverCard
                  key={c.id}
                  href={href}
                  code={c.courseCode ?? ""}
                  name={c.name}
                  subtitle={c.owner?.fullName || t("roles.TEACHER")}
                  topRight={
                    <span className="flex shrink-0 items-center gap-1.5">
                      <CourseProgressChip percent={percent} />
                      <StudentCourseMenu courseId={c.id} courseName={c.name} />
                    </span>
                  }
                  bannerNote={t("dashboard.lessonsRatio", { done: c.completedLessons || 0, total: c.totalLessons || 0 })}
                >
                  <CourseProgressFooter href={href} percent={percent} />
                </CourseCoverCard>
              );
            })}
          </div>
        )}
      </section>

      <div className="mt-7 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <EventsCard audience="student" events={data?.events ?? []} loading={loading} error={error} onRetry={reload} />
        <RecentNotificationsCard audience="student" />
      </div>

      <Toast message={toast} />
      <JoinCourseModal
        open={joinOpen}
        onClose={() => setJoinOpen(false)}
        onSuccess={(_joined: CourseDto, message: string) => {
          setJoinOpen(false);
          setToast(message);
          setCoursesAttempt((n) => n + 1);
          reload();
        }}
      />
    </StudentShell>
  );
}
