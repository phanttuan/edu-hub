"use client";

import type { ReactNode } from "react";
import { Archive, Check, Eye, KeyRound, LogOut, Pencil, RotateCcw } from "lucide-react";
import type { CourseContentDto } from "@/lib/types/learning-content";
import { COURSE_STATUS_LABEL } from "@/lib/types/course";
import { cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import CourseHero, { type HeroStatusTone } from "../CourseHero";
import { TeachingPlanLink } from "../TeachingPlanView";
import { planButton } from "../teaching-plan/plan-ui";
import type { CourseRole } from "../CourseShell";
import type { ContentActions } from "./useContentActions";

/** Nút thao tác dưới ảnh bìa: cùng kích thước / kiểu với lối tắt "Đề xuất cấu trúc khóa học" */
const headerActionClass = planButton;

/** Công tắc "Chế độ chỉnh sửa" trên thanh trên cùng (giáo viên) */
export function EditModeSwitch({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  const label = on ? t("courseDetail.turnOffEdit") : t("courseDetail.turnOnEdit");
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onToggle}
      aria-label={label}
      title={label}
      className={cn(
        "group flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-1.5 py-1.5 text-[13px] font-semibold transition-all duration-200 sm:gap-2.5 sm:px-3.5",
        on
          ? "border border-brand/40 bg-brand-soft text-brand shadow-xs hover:bg-brand-soft/80"
          : "border border-slate-200 bg-white text-slate-700 hover:border-slate-300 hover:bg-slate-50",
      )}
    >
      {/* Màn hẹp chỉ giữ công tắc (thanh trên cùng đã chật) — tên truy cập vẫn nằm ở aria-label */}
      <Pencil className={cn("hidden h-3.5 w-3.5 sm:block", on ? "text-brand" : "text-slate-500")} aria-hidden />
      <span className="hidden select-none sm:inline">{on ? t("courseDetail.editingOnLabel") : t("courseDetail.editingOffLabel")}</span>
      <span
        aria-hidden
        className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-200",
          on ? "bg-brand" : "bg-slate-300 group-hover:bg-slate-400/80",
        )}
      >
        <span
          className={cn(
            "inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-sm transition-transform duration-200",
            on ? "translate-x-[18px]" : "translate-x-1",
          )}
        />
      </span>
    </button>
  );
}

function Banner({ tone, icon: Icon, children }: { tone: "amber" | "brand" | "slate"; icon: typeof Archive; children: ReactNode }) {
  const box = {
    amber: "border-amber-200 bg-warning-soft",
    brand: "border-brand/25 bg-brand-soft",
    slate: "border-slate-300 bg-slate-100",
  }[tone];
  const iconColor = { amber: "text-amber-600", brand: "text-brand", slate: "text-slate-500" }[tone];
  return (
    <div className={cn("mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3", box)}>
      <p className="flex items-center gap-2.5 text-[13.5px] text-slate-700">
        <Icon className={cn("h-5 w-5 shrink-0", iconColor)} aria-hidden />
        <span>{children}</span>
      </p>
    </div>
  );
}

/** Phần đầu trang chi tiết khóa học: thẻ giới thiệu, nút nhanh, các dải thông báo trạng thái khóa */
export default function CourseHeader({
  course,
  role,
  isCourseOwner,
  isAdminViewer,
  stats,
  actions,
}: {
  course: CourseContentDto;
  role: CourseRole;
  isCourseOwner: boolean;
  isAdminViewer: boolean;
  stats: { totalLessons: number; completed: number; trackable: number; percent: number };
  actions: ContentActions;
}) {
  const { t } = useI18n();
  const isArchived = course.status === "ARCHIVED";
  const statusTone: Record<string, HeroStatusTone> = { ACTIVE: "emerald", CLOSED: "amber", ARCHIVED: "slate" };
  const strongText = (text: string) => <strong className="text-slate-900">{text}</strong>;

  return (
    <>
      <CourseHero
        eyebrow={{
          primary: course.owner?.fullName || t("courseDetail.courseUpper"),
          secondary:
            role === "TEACHER" && course.courseCode
              ? `${t("courseDetail.courseCodeSecondary", { code: course.courseCode })}${course.joinEnabled === false ? t("courseDetail.courseCodePausedSuffix") : ""}`
              : undefined,
          secondaryMono: true,
        }}
        title={course.name}
        stats={[
          { dot: "sky", label: t("courseDetail.topicsStat", { count: course.modules.length }) },
          { dot: "amber", label: t("courseDetail.itemsStat", { count: stats.totalLessons }) },
          ...(role === "STUDENT"
            ? [
                {
                  icon: Check,
                  highlight: true,
                  label: t("courseDetail.completedStat", { done: stats.completed, total: stats.trackable, percent: stats.percent }),
                },
              ]
            : []),
        ]}
        brandTag={t("courseDetail.courseBrandTag")}
        status={{
          caption: t("courseDetail.statusCaption"),
          label: COURSE_STATUS_LABEL[course.status],
          tone: statusTone[course.status] ?? "slate",
        }}
      />
      {/* Một hàng thao tác dưới ảnh bìa: lối tắt kế hoạch giảng dạy bên trái, thao tác khóa học bên phải */}
      {isCourseOwner || (role === "STUDENT" && !isArchived) ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {isCourseOwner && <TeachingPlanLink courseId={course.id} />}
          {/* Màn hẹp: nút xuống dòng thì canh trái cùng nút kế hoạch, không lệch sang phải so le */}
          <div className="flex flex-wrap items-center gap-2 sm:ml-auto">
            {isCourseOwner && course.status === "ACTIVE" && (
              <button
                type="button"
                onClick={actions.regenerateCode}
                className={headerActionClass}
              >
                <KeyRound className="h-4 w-4" aria-hidden /> {t("courseDetail.changeCourseCodeBtn")}
              </button>
            )}
            {role === "STUDENT" && !isArchived && (
              <button
                type="button"
                onClick={actions.leave}
                className={cn(headerActionClass, "hover:border-red-200 hover:bg-danger-soft hover:text-red-700")}
              >
                <LogOut className="h-4 w-4" aria-hidden /> {t("courseDetail.leaveCourseBtn")}
              </button>
            )}
          </div>
        </div>
      ) : null}

      {course.status === "CLOSED" && (
        <Banner tone="amber" icon={Archive}>
          {strongText(t("courseDetail.closedBannerStrong"))}{" "}
          {role === "TEACHER" ? t("courseDetail.closedBannerTeacher") : t("courseDetail.closedBannerStudent")}
        </Banner>
      )}

      {isAdminViewer && !isArchived && (
        <Banner tone="brand" icon={Eye}>
          {strongText(t("courseDetail.adminViewerStrong"))} {t("courseDetail.adminViewerBody")}
        </Banner>
      )}

      {isArchived && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-300 bg-slate-100 px-4 py-3">
          <p className="flex items-center gap-2.5 text-[13.5px] text-slate-700">
            <Archive className="h-5 w-5 shrink-0 text-slate-500" aria-hidden />
            <span>
              {role === "TEACHER" ? (
                <>
                  {strongText(t("courseDetail.archivedTeacherStrong"))} {t("courseDetail.archivedTeacherBody")}
                </>
              ) : (
                <>
                  {strongText(t("courseDetail.archivedStudentStrong"))} {t("courseDetail.archivedStudentBody")}
                </>
              )}
            </span>
          </p>
          {isCourseOwner && (
            <button
              type="button"
              onClick={actions.restoreCourse}
              disabled={actions.restoring}
              className="flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-1.5 text-[13px] font-semibold text-white hover:bg-brand-hover disabled:opacity-60"
            >
              <RotateCcw className={cn("h-4 w-4", actions.restoring && "animate-spin")} aria-hidden /> {t("courseDetail.restoreCourseBtn")}
            </button>
          )}
        </div>
      )}
    </>
  );
}
