"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import TeacherShell from "../components/TeacherShell";
import AccessDenied from "@/app/components/common/AccessDenied";
import { ActivityIcon, activityHref, Badge, PanelState } from "@/app/components/dashboard/dashboard-ui";
import { fetchTeacherGrading, type GradingQueueItem } from "@/lib/api/dashboard-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { dateLabel, dateTimeLabel, usePageData } from "@/lib/dashboard/use-dashboard";
import { usePageTitle } from "@/lib/use-page-title";

function GradingRow({ item }: { item: GradingQueueItem }) {
  const [open, setOpen] = useState(false);
  const assignmentHref = activityHref("teacher", { kind: "ASSIGNMENT", id: item.id, course: item.course });
  return (
    <li className="py-1">
      <div className="flex items-center gap-3 py-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          aria-label={open ? `Thu gọn bài nộp của ${item.title}` : `Xem bài nộp của ${item.title}`}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-slate-400 hover:bg-slate-100"
        >
          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
        </button>
        <ActivityIcon kind="ASSIGNMENT" />
        <Link href={assignmentHref} className="min-w-0 flex-1 hover:text-brand">
          <span className="block truncate text-[14px] font-semibold text-slate-800" title={item.title}>
            {item.title}
          </span>
          <span className="block truncate text-[12.5px] text-slate-500">
            {item.course.courseCode} · {item.course.name} · Hạn {dateTimeLabel(item.dueAt)} · Chờ lâu nhất từ{" "}
            {dateLabel(item.oldestSubmittedAt)}
          </span>
        </Link>
        <span className="flex shrink-0 flex-wrap justify-end gap-1.5">
          {item.late > 0 && <Badge tone="amber">{item.late} nộp trễ</Badge>}
          <Badge tone="rose">{item.pending} chờ chấm</Badge>
        </span>
      </div>
      {open && (
        <ul className="mb-2 ml-11 divide-y divide-slate-100 rounded-xl border border-slate-100">
          {item.submissions.map((s) => (
            <li key={s.id}>
              <Link
                href={`${assignmentHref}/submissions/${s.id}`}
                className="flex items-center justify-between gap-3 px-3 py-2 text-[13px] hover:bg-slate-50"
              >
                <span className="truncate font-medium text-slate-700">{s.student.fullName}</span>
                <span className="flex shrink-0 items-center gap-2 text-[12px] text-slate-500">
                  Nộp {dateTimeLabel(s.submittedAt)}
                  {s.isLate && <Badge tone="amber">Trễ</Badge>}
                  <span className="font-semibold text-brand">Chấm →</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * CS-55: "Cần chấm" tổng hợp mọi khóa học giáo viên phụ trách — bài nộp đang chờ chấm gộp theo bài tập,
 * bài chờ lâu nhất lên đầu; mở từng bài tập để vào thẳng bài nộp của học viên.
 */
export default function TeacherGradingPage() {
  usePageTitle(["Cần chấm"]);
  const [search, setSearch] = useState("");
  const [courseFilter, setCourseFilter] = useState("ALL");
  const { data, loading, error, reload } = usePageData(fetchTeacherGrading);

  const courses = useMemo(() => {
    const map = new Map<string, string>();
    for (const a of data?.assignments ?? []) map.set(a.course.id, `${a.course.courseCode} · ${a.course.name}`);
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1], "vi"));
  }, [data]);

  const q = search.trim().toLowerCase();
  const items = (data?.assignments ?? []).filter(
    (a) =>
      (courseFilter === "ALL" || a.course.id === courseFilter) &&
      (!q ||
        `${a.title} ${a.course.courseCode} ${a.course.name} ${a.submissions.map((s) => s.student.fullName).join(" ")}`
          .toLowerCase()
          .includes(q)),
  );
  const pending = items.reduce((s, a) => s + a.pending, 0);
  const errorMessage = error ? (error as Error).message || "Không tải được danh sách cần chấm." : "";

  return (
    <TeacherShell
      activeId="grading"
      searchPlaceholder="Lọc theo bài tập, khóa học, học viên…"
      searchValue={search}
      onSearchChange={setSearch}
    >
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-extrabold tracking-tight text-slate-900">Cần chấm</h1>
          <p className="mt-1 text-[13.5px] text-slate-500">
            Bài nộp đang chờ chấm của học viên trong các khóa học bạn phụ trách, bài chờ lâu nhất lên đầu.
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
        <AccessDenied variant="inline" message={errorMessage} backHref="/teacher" backLabel="Về trang tổng quan" />
      ) : (
        <section className="rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5">
          <h2 className="mb-2 flex items-center gap-2 text-[16px] font-extrabold tracking-tight text-slate-900">
            Bài nộp chờ chấm
            {pending > 0 && (
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[12px] font-bold tabular-nums text-slate-600">{pending}</span>
            )}
          </h2>
          <PanelState
            loading={loading}
            error={errorMessage}
            empty={items.length === 0}
            emptyTitle={q || courseFilter !== "ALL" ? "Không có bài nào khớp bộ lọc" : "Không còn bài nào chờ chấm"}
            emptyHint="Bài nộp mới của học viên sẽ xuất hiện ở đây."
            onRetry={reload}
          />
          {!loading && !error && items.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {items.map((item) => (
                <GradingRow key={item.id} item={item} />
              ))}
            </ul>
          )}
        </section>
      )}
    </TeacherShell>
  );
}
