"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { BookOpen, ClipboardList, FilePen, FileText, PenLine, Plus } from "lucide-react";
import GreetingHeader from "../components/common/GreetingHeader";
import TeacherShell from "./components/TeacherShell";
import { useCourseActions } from "./components/useCourseActions";
import KebabMenu from "@/components/ui/KebabMenu";
import { toast } from "@/app/components/common/Toast";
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
import type { BackendCourseStatus, CourseDto } from "@/lib/types/course";
import { useDisplayName } from "@/lib/use-display-name";

/** Số khóa học hiển thị trên trang tổng quan (quản lý đầy đủ ở trang "Khóa học") */
const COURSE_PREVIEW = 3;

const STATUS_LABEL: Record<BackendCourseStatus, string> = {
  ACTIVE: "Đang mở",
  CLOSED: "Đã kết thúc",
  ARCHIVED: "Đã lưu trữ",
};

/** Nơi soạn tiếp một bản nháp: bài học mở thẳng trình soạn; bài tập / đề kiểm tra mở trang của nó (có nút sửa, xuất bản) */
function draftHref(item: TeacherDraftItem): string {
  if (item.kind === "LESSON") return `/teacher/content/courses/${item.course.id}/lessons/${item.id}/edit`;
  return activityHref("teacher", { kind: item.kind, id: item.id, course: item.course });
}

/**
 * Trang tổng quan của giáo viên (FR-117–126): trọng tâm là việc của chính giáo viên — bài nộp đang chờ
 * chấm và nội dung đang soạn dở (bản nháp chưa xuất bản) — bên dưới là khóa học, lịch và thông báo. Tạo / sửa / lưu trữ khóa học nằm ở trang "Khóa học".
 */
export default function TeacherDashboardPage() {
  const [search, setSearch] = useState("");
  const name = useDisplayName();
  const today = useTodayLabel();
  const { data, loading, error, reload } = useDashboard<TeacherDashboard>();

  const [courses, setCourses] = useState<CourseDto[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(true);
  const [coursesError, setCoursesError] = useState("");
  const [coursesAttempt, setCoursesAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    fetchTeacherCourses({ limit: 50 })
      .then((res) => {
        if (!active) return;
        setCourses(res.items ?? []);
        setCoursesError("");
      })
      .catch((err) => {
        // Lỗi tải ≠ "chưa có khóa học nào": báo lỗi và cho thử lại
        if (active) setCoursesError((err as Error)?.message || "Không tải được danh sách khóa học.");
      })
      .finally(() => {
        if (active) setCoursesLoading(false);
      });
    return () => {
      active = false;
    };
  }, [coursesAttempt]);

  // Menu 3 chấm + hộp thoại sửa khóa học dùng chung với trang "Khóa học"; đổi xong thì tải lại danh sách và số liệu
  const courseActions = useCourseActions({
    notify: (message) => toast.info(message),
    onChanged: () => {
      setCoursesAttempt((n) => n + 1);
      reload();
    },
  });

  const visibleCourses = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return courses.slice(0, COURSE_PREVIEW);
    return courses.filter((c) => `${c.name} ${c.courseCode}`.toLowerCase().includes(q));
  }, [search, courses]);

  const stats = data?.stats;

  return (
    <TeacherShell
      activeId="home"
      searchPlaceholder="Tìm kiếm khóa học của bạn..."
      searchValue={search}
      onSearchChange={setSearch}
    >
      <GreetingHeader name={name} subtitle="Đây là những việc cần xử lý trong các khóa học bạn phụ trách." dateLabel={today} />

      <StatGrid>
        <StatTile
          icon={BookOpen}
          tone="blue"
          value={stats?.courses ?? 0}
          label="Khóa học đang phụ trách"
          href="/teacher/content/courses"
          loading={loading}
        />
        <StatTile
          icon={FilePen}
          tone="amber"
          value={stats?.drafts ?? 0}
          label="Bản nháp chưa xuất bản"
          hint={stats ? (stats.drafts > 0 ? "Học viên chưa nhìn thấy" : "Mọi nội dung đã xuất bản") : undefined}
          loading={loading}
        />
        <StatTile
          icon={PenLine}
          tone="rose"
          value={stats?.toGrade ?? 0}
          label="Bài nộp chờ chấm"
          href="/teacher/grading"
          loading={loading}
        />
        <StatTile
          icon={ClipboardList}
          tone="violet"
          value={stats?.openActivities ?? 0}
          label="Bài tập / đề kiểm tra đang mở"
          loading={loading}
        />
      </StatGrid>

      {/* Hàng 1: chờ chấm | hạn sắp tới — hai cột bằng nhau, cùng chiều cao */}
      <div className="mt-5 grid grid-cols-1 gap-5 lg:grid-cols-2">
          <DashboardCard title="Bài nộp chờ chấm" count={stats?.toGrade} actionHref="/teacher/grading" actionLabel="Cần chấm">
            <PanelState
              loading={loading}
              error={error}
              empty={(data?.toGrade.length ?? 0) === 0}
              emptyTitle="Không còn bài nào chờ chấm"
              emptyHint="Bài nộp mới của học viên sẽ xuất hiện ở đây."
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
                        {item.course.courseCode} · Bài chờ lâu nhất nộp ngày {dateLabel(item.oldestSubmittedAt)}
                      </>
                    }
                    trailing={<Badge tone="rose">{item.pending} bài chờ chấm</Badge>}
                  />
                ))}
              </ul>
            )}
          </DashboardCard>

          <DashboardCard title="Đang soạn dở" count={stats?.drafts}>
            <PanelState
              loading={loading}
              error={error}
              empty={(data?.drafts.length ?? 0) === 0}
              emptyTitle="Không có bản nháp nào"
              emptyHint="Bài học, bài tập và đề kiểm tra bạn lưu nháp sẽ hiện ở đây để soạn tiếp và xuất bản."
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
                        {item.kind === "LESSON" ? "Bài học" : activityKindLabel(item.kind)} · {item.course.courseCode} · Sửa lần
                        cuối {dateLabel(item.updatedAt)}
                      </>
                    }
                    trailing={<Badge tone="amber">Nháp</Badge>}
                  />
                ))}
              </ul>
            )}
          </DashboardCard>
      </div>

      {/* Hàng 2: khóa học — thẻ giống hệt trang "Khóa học" */}
      <section className="mt-7">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 className="text-[16px] font-extrabold tracking-tight text-slate-900">Khóa học của tôi</h2>
          <Link href="/teacher/content/courses" className="shrink-0 text-[13px] font-semibold text-blue-600 hover:text-blue-700">
            Quản lý khóa học <span aria-hidden>→</span>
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
            <p className="mt-2 text-[14px] font-semibold text-slate-700">Bạn chưa có khóa học nào</p>
            <p className="mt-0.5 text-[12.5px] text-slate-500">Tạo khóa học đầu tiên để bắt đầu soạn nội dung.</p>
            <Link
              href="/teacher/content/courses"
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-[13px] font-semibold text-white hover:bg-blue-700"
            >
              <Plus className="h-4 w-4" aria-hidden /> Tạo khóa học
            </Link>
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
              const href = `/teacher/content/courses/${c.id}`;
              return (
                <CourseCoverCard
                  key={c.id}
                  href={href}
                  code={c.courseCode ?? ""}
                  name={c.name}
                  subtitle={c.description || STATUS_LABEL[c.status]}
                  muted={c.status === "ARCHIVED"}
                  badges={
                    c.status !== "ACTIVE" && (
                      <span
                        className={`rounded-md px-2.5 py-1 text-[11px] font-bold backdrop-blur-md ${
                          c.status === "ARCHIVED" ? "bg-slate-200/90 text-slate-700" : "bg-amber-300/90 text-amber-900"
                        }`}
                      >
                        {STATUS_LABEL[c.status]}
                      </span>
                    )
                  }
                  topRight={
                    <KebabMenu
                      label={`Thao tác với ${c.name}`}
                      items={courseActions.actionsFor(c)}
                      triggerClassName="grid h-8 w-8 place-items-center rounded-lg bg-black/20 text-white backdrop-blur-md transition hover:bg-black/40"
                    />
                  }
                  bannerNote={`${c._count?.modules ?? 0} chủ đề`}
                >
                  <CourseAccessFooter href={href} studentCount={c._count?.enrollments ?? 0} />
                </CourseCoverCard>
              );
            })}
          </div>
        )}
      </section>

      {/* Hàng 3: lịch | thông báo */}
      <div className="mt-7 grid grid-cols-1 gap-5 lg:grid-cols-2">
        <EventsCard audience="teacher" events={data?.events ?? []} loading={loading} error={error} onRetry={reload} />
        <RecentNotificationsCard audience="teacher" />
      </div>
      {courseActions.modal}
    </TeacherShell>
  );
}
