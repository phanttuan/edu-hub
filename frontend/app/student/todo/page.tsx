"use client";

import { useMemo, useState } from "react";
import StudentShell from "../components/StudentShell";
import AccessDenied from "@/app/components/common/AccessDenied";
import {
  ActivityIcon,
  activityHref,
  activityKindLabel,
  Badge,
  DashboardCard,
  PanelState,
  RowLink,
} from "@/app/components/dashboard/dashboard-ui";
import { fetchStudentTodo, type StudentMissingItem, type StudentTodoItem } from "@/lib/api/dashboard-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { dateLabel, dateTimeLabel, dueBadge, usePageData } from "@/lib/dashboard/use-dashboard";
import { usePageTitle } from "@/lib/use-page-title";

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

const matches = (item: { title: string; course: { name: string } }, q: string) =>
  !q || `${item.title} ${item.course.name}`.toLowerCase().includes(q);

/**
 * CS-55: "Việc cần làm" tổng hợp mọi khóa học đang học — bài tập chưa nộp, đề kiểm tra chưa làm (theo hạn riêng
 * của học viên, kể cả gia hạn) và mục "Thiếu bài" cho bài đã quá hạn / đã đóng mà chưa nộp (CS-35).
 */
export default function StudentTodoPage() {
  usePageTitle(["Việc cần làm"]);
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("ALL");
  const { data, loading, error, reload } = usePageData(fetchStudentTodo);
  const [now] = useState(() => new Date());

  const courses = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of [...(data?.todo ?? []), ...(data?.missing ?? [])]) {
      map.set(item.course.id, item.course.name);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "vi"));
  }, [data]);

  const q = search.trim().toLowerCase();
  const inCourse = (c: { id: string }) => courseFilter === "ALL" || c.id === courseFilter;
  const todo = (data?.todo ?? []).filter((i) => inCourse(i.course) && matches(i, q));
  const missing = (data?.missing ?? []).filter((i) => inCourse(i.course) && matches(i, q));

  const errorMessage = error ? (error as Error).message || "Không tải được việc cần làm." : "";

  return (
    <StudentShell
      activeId="todo"
      searchPlaceholder="Lọc theo tên bài, khóa học…"
      searchValue={search}
      onSearchChange={setSearch}
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-slate-900">Việc cần làm</h1>
          <p className="mt-1 text-[13.5px] text-slate-500">
            Bài tập chưa nộp và đề kiểm tra chưa làm của mọi khóa học bạn đang tham gia, theo hạn gần nhất.
          </p>
        </div>
        {courses.length > 1 && (
          <label className="flex items-center gap-2 text-[13px] text-slate-600">
            Khóa học
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px]"
            >
              <option value="ALL">Tất cả khóa học</option>
              {courses.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {isForbiddenError(error) ? (
        <AccessDenied variant="inline" message={errorMessage} backHref="/student" backLabel="Về trang tổng quan" />
      ) : (
        <div className="space-y-5">
          <DashboardCard title="Cần làm" count={todo.length}>
            <PanelState
              loading={loading}
              error={errorMessage}
              empty={todo.length === 0}
              emptyTitle={q || courseFilter !== "ALL" ? "Không có việc nào khớp bộ lọc" : "Bạn đã hoàn thành mọi việc"}
              emptyHint="Bài tập và đề kiểm tra mới sẽ xuất hiện ở đây khi giáo viên công bố."
              onRetry={reload}
            />
            {!loading && !error && todo.length > 0 && (
              <ul>
                {todo.map((item) => (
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
            )}
          </DashboardCard>

          <section id="thieu-bai" className="scroll-mt-24">
            <DashboardCard title="Thiếu bài" count={missing.length}>
              <PanelState
                loading={loading}
                error={errorMessage}
                empty={missing.length === 0}
                emptyTitle="Không thiếu bài nào"
                emptyHint="Bài đã quá hạn hoặc đã đóng mà bạn chưa nộp sẽ hiện ở đây."
                onRetry={reload}
              />
              {!loading && !error && missing.length > 0 && (
                <>
                  <p className="mb-2 text-[12.5px] text-slate-500">
                    Các bài này không còn nhận bài nộp. Hãy liên hệ giáo viên nếu bạn cần được gia hạn.
                  </p>
                  <ul>
                    {missing.map((item: StudentMissingItem) => (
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
                </>
              )}
            </DashboardCard>
          </section>
        </div>
      )}
    </StudentShell>
  );
}
