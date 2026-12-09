"use client";

import { useMemo, useState } from "react";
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
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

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

const matches = (item: { title: string; course: { name: string } }, q: string) =>
  !q || `${item.title} ${item.course.name}`.toLowerCase().includes(q);

export default function StudentTodoPage() {
  const { t, locale } = useI18n();
  usePageTitle([t("studentTodo.pageTitle")]);
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("ALL");
  const { data, loading, error, reload } = usePageData(fetchStudentTodo);
  const [now] = useState(() => new Date());

  const courses = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of [...(data?.todo ?? []), ...(data?.missing ?? [])]) {
      map.set(item.course.id, item.course.name);
    }
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], locale));
  }, [data, locale]);

  const q = search.trim().toLowerCase();
  const inCourse = (c: { id: string }) => courseFilter === "ALL" || c.id === courseFilter;
  const todo = (data?.todo ?? []).filter((i) => inCourse(i.course) && matches(i, q));
  const missing = (data?.missing ?? []).filter((i) => inCourse(i.course) && matches(i, q));

  const errorMessage = error ? (error as Error).message || t("studentTodo.loadFailed") : "";

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({
    activeId: "todo",
    searchPlaceholder: t("studentTodo.searchPlaceholder"),
    searchValue: search,
    onSearchChange: setSearch,
  });

  return (
    <>
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-slate-900">{t("studentTodo.pageTitle")}</h1>
          <p className="mt-1 text-[13.5px] text-slate-500">
            {t("studentTodo.subtitle")}
          </p>
        </div>
        {courses.length > 1 && (
          <label className="flex items-center gap-2 text-[13px] text-slate-600">
            {t("dashboard.courseFilterLabel")}
            <select
              value={courseFilter}
              onChange={(e) => setCourseFilter(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[13px]"
            >
              <option value="ALL">{t("dashboard.allCoursesOption")}</option>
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
        <AccessDenied variant="inline" message={errorMessage} backHref="/student" backLabel={t("common.backToOverview")} />
      ) : (
        <div className="space-y-5">
          <DashboardCard title={t("studentTodo.todoCardTitle")} count={todo.length}>
            <PanelState
              loading={loading}
              error={errorMessage}
              empty={todo.length === 0}
              emptyTitle={q || courseFilter !== "ALL" ? t("studentTodo.emptyFiltered") : t("studentTodo.emptyAll")}
              emptyHint={t("studentTodo.emptyTodoHint")}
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
                        {item.opensAt
                          ? t("dashboard.opensAtPrefix", { time: dateTimeLabel(item.opensAt) })
                          : t("dashboard.dueAtPrefix", { time: dateTimeLabel(item.dueAt) })}
                      </>
                    }
                    trailing={<TodoBadge item={item} now={now} />}
                  />
                ))}
              </ul>
            )}
          </DashboardCard>

          <section id="thieu-bai" className="scroll-mt-24">
            <DashboardCard title={t("studentTodo.missingCardTitle")} count={missing.length}>
              <PanelState
                loading={loading}
                error={errorMessage}
                empty={missing.length === 0}
                emptyTitle={t("studentTodo.emptyMissingTitle")}
                emptyHint={t("studentTodo.emptyMissingHint")}
                onRetry={reload}
              />
              {!loading && !error && missing.length > 0 && (
                <>
                  <p className="mb-2 text-[12.5px] text-slate-500">
                    {t("studentTodo.missingNotice")}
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
                            {activityKindLabel(item.kind)} · {item.course.name} · {t("dashboard.dueAtPrefix", { time: dateTimeLabel(item.dueAt) })}
                          </>
                        }
                        trailing={<Badge tone="rose">{item.reason === "CLOSED" ? t("dashboard.closedBadge") : t("dashboard.overdue")}</Badge>}
                      />
                    ))}
                  </ul>
                </>
              )}
            </DashboardCard>
          </section>
        </div>
      )}
    </>
  );
}
