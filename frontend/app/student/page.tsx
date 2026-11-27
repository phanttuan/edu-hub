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
import type { CourseDto } from "@/lib/types/course";
import type { CourseProgressSummaryDto } from "@/lib/types/learning-content";
import { useDisplayName } from "@/lib/use-display-name";

/** Số khóa học hiển thị trên trang tổng quan (đầy đủ ở trang "Khóa học") */
const COURSE_PREVIEW = 3;

/** Huy hiệu bên phải một việc cần làm: đang làm dở / chưa mở / quá hạn / còn bao lâu */
function TodoBadge({ item, now }: { item: StudentTodoItem; now: Date }) {
  if (item.inProgress) return <Badge tone="amber">Đang làm dở</Badge>;
  if (item.opensAt) return <Badge>Chưa mở</Badge>;
  if (item.overdue)
    return (
      <Badge tone="rose">{item.lateUntil ? `Quá hạn · nộp trễ tới ${dateLabel(item.lateUntil)}` : "Quá hạn · còn nộp trễ"}</Badge>
    );
  const due = dueBadge(item.dueAt, now);
  return <Badge tone={due.urgent ? "rose" : "slate"}>{due.label}</Badge>;
}

/**
 * Trang tổng quan của học viên (FR-117–126): việc cần làm là trọng tâm — bài tập chưa nộp, đề kiểm tra
 * chưa làm theo hạn gần nhất — kèm điểm mới có, lịch sắp tới và thông báo. Toàn bộ là dữ liệu thật.
 */
export default function StudentDashboardPage() {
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
    // Cùng nguồn dữ liệu với trang "Khóa học": mỗi khóa kèm tiến độ học tập
    fetchMyCourseProgress()
      .then((list) => {
        if (!active) return;
        setCourses(list);
        setCoursesError("");
      })
      .catch((err) => {
        // Lỗi tải ≠ "chưa có khóa học nào": báo lỗi và cho thử lại thay vì mời tham gia khóa học
        if (active) setCoursesError((err as Error)?.message || "Không tải được danh sách khóa học.");
      })
      .finally(() => {
        if (active) setCoursesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [coursesAttempt]);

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

  // Tiến độ chung: số bài học đã hoàn thành trên tổng số bài học của mọi khóa đang tham gia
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
      searchPlaceholder="Tìm kiếm khóa học của bạn..."
      searchValue={search}
      onSearchChange={setSearch}
    >
      <GreetingHeader name={name} subtitle="Đây là những việc bạn cần làm và kết quả học tập mới nhất." dateLabel={today} />

      <StatGrid>
        <StatTile
          icon={BookOpen}
          tone="blue"
          value={coursesLoading || coursesError ? (stats?.courses ?? 0) : courses.length}
          label="Khóa học đang tham gia"
          href="/student/content"
          loading={coursesLoading && loading}
        />
        <StatTile
          icon={TrendingUp}
          tone="emerald"
          value={coursesLoading || coursesError ? "—" : `${lessonProgress.percent}%`}
          label="Tiến độ học tập"
          hint={
            coursesLoading || coursesError
              ? undefined
              : lessonProgress.total > 0
                ? `${lessonProgress.done}/${lessonProgress.total} bài học đã hoàn thành`
                : "Chưa có bài học nào"
          }
          href="/student/content"
          loading={coursesLoading}
        />
        <StatTile
          icon={CheckCircle2}
          tone="violet"
          value={stats ? `${stats.completedActivities}/${stats.totalActivities}` : "—"}
          label="Bài tập & kiểm tra đã làm"
          hint={
            stats
              ? stats.totalActivities === 0
                ? "Chưa có bài nào được giao"
                : stats.todo > 0
                  ? `Còn ${stats.todo} việc cần làm`
                  : "Không còn việc tồn đọng"
              : undefined
          }
          loading={loading}
        />
        <StatTile
          icon={CalendarDays}
          tone="amber"
          value={stats?.upcomingEvents ?? 0}
          label="Sự kiện trong 7 ngày tới"
          href="/student/schedule"
          loading={loading}
        />
      </StatGrid>

      {/* Hàng 1: việc cần làm | điểm mới — hai cột bằng nhau, cùng chiều cao */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
          <DashboardCard title="Việc cần làm" count={stats?.todo} actionHref="/student/todo">
            <PanelState
              loading={loading}
              error={error}
              empty={(data?.todo.length ?? 0) === 0}
              emptyTitle="Bạn đã hoàn thành mọi việc"
              emptyHint="Bài tập và đề kiểm tra mới sẽ xuất hiện ở đây khi giáo viên công bố."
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
                          {item.opensAt ? `Mở lúc ${dateTimeLabel(item.opensAt)}` : `Hạn ${dateTimeLabel(item.dueAt)}`}
                        </>
                      }
                      trailing={<TodoBadge item={item} now={now} />}
                    />
                  ))}
                </ul>
                {data.stats.todo > data.todo.length && (
                  <p className="mt-2 border-t border-slate-100 pt-3 text-center text-[12.5px] text-slate-500">
                    Còn {data.stats.todo - data.todo.length} việc khác —{" "}
                    <Link href="/student/todo" className="font-semibold text-blue-600 hover:underline">
                      xem tất cả
                    </Link>
                  </p>
                )}
              </>
            )}
          </DashboardCard>

          {/* CS-35: TB = trung bình điểm tổng kết của từng khóa, tính đúng công thức sổ điểm */}
          <DashboardCard
            title={stats?.averageScore != null ? `Điểm mới có · TB tổng kết ${scoreLabel(stats.averageScore)}/10` : "Điểm mới có"}
            actionHref="/student/grades"
            actionLabel="Điểm số"
          >
            <PanelState
              loading={loading}
              error={error}
              empty={(data?.recentGrades.length ?? 0) === 0}
              emptyTitle="Chưa có điểm nào"
              emptyHint="Điểm sẽ hiện ở đây ngay khi giáo viên chấm bài."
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

      {/* CS-35: bài đã quá hạn / đã đóng mà chưa nộp — không để biến mất khỏi trang tổng quan */}
      {!loading && !error && data && data.missing.length > 0 && (
        <div className="mt-5">
          <DashboardCard title="Thiếu bài" count={stats?.missing} actionHref="/student/todo#thieu-bai">
            <ul>
              {data.missing.map((item) => (
                <RowLink
                  key={`${item.kind}-${item.id}`}
                  href={activityHref("student", item)}
                  leading={<ActivityIcon kind={item.kind} />}
                  title={item.title}
                  subtitle={
                    <>
                      {activityKindLabel(item.kind)} · {item.course.name} · Hạn {dateTimeLabel(item.dueAt)}
                    </>
                  }
                  trailing={<Badge tone="rose">{item.reason === "CLOSED" ? "Đã đóng" : "Quá hạn"}</Badge>}
                />
              ))}
            </ul>
          </DashboardCard>
        </div>
      )}

      {/* Hàng 2: khóa học — thẻ giống hệt trang "Khóa học" */}
      <section className="mt-7">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-extrabold tracking-tight text-slate-900">Khóa học của tôi</h2>
          <Link href="/student/content" className="shrink-0 text-[13px] font-semibold text-blue-600 hover:text-blue-700">
            Xem tất cả <span aria-hidden>→</span>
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
            <p className="mt-2 text-[14px] font-semibold text-slate-700">Bạn chưa tham gia khóa học nào</p>
            <p className="mt-0.5 text-[12.5px] text-slate-500">Nhập mã khóa học giáo viên gửi để bắt đầu học.</p>
            <button
              type="button"
              onClick={() => setJoinOpen(true)}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden /> Tham gia khóa học
            </button>
          </div>
        )}
        {!coursesLoading && !coursesError && courses.length > 0 && visibleCourses.length === 0 && (
          <p className="rounded-2xl border border-slate-200/70 bg-white py-8 text-center text-[13px] text-slate-500">
            Không có khóa học nào khớp “{search.trim()}”.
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
                  subtitle={c.owner?.fullName || "Giáo viên"}
                  topRight={
                    <span className="flex shrink-0 items-center gap-1.5">
                      <CourseProgressChip percent={percent} />
                      <StudentCourseMenu courseId={c.id} courseName={c.name} />
                    </span>
                  }
                  bannerNote={`${c.completedLessons || 0}/${c.totalLessons || 0} bài học`}
                >
                  <CourseProgressFooter href={href} percent={percent} />
                </CourseCoverCard>
              );
            })}
          </div>
        )}
      </section>

      {/* Hàng 3: lịch | thông báo */}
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
          // Tải lại để khóa vừa tham gia hiện kèm tiến độ
          setCoursesAttempt((n) => n + 1);
          reload();
        }}
      />
    </StudentShell>
  );
}
