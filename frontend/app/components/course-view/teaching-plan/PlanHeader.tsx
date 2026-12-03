"use client";

import { ArrowLeft, Route } from "lucide-react";
import CourseHero, { HeroButton } from "../CourseHero";
import type { TeachingPlanResponse } from "@/lib/types/teaching-plan";
import { useI18n } from "@/lib/i18n";
import { planButton } from "./plan-ui";

/** Đầu trang kế hoạch giảng dạy + các thông báo trạng thái chung (đang tải, lỗi, khóa học không hoạt động) */
export default function PlanHeader({
  courseName,
  courseHref,
  context,
  moduleCount,
  hasPreview,
  error,
  loadFailed,
  processing,
  onReload,
}: {
  courseName?: string;
  courseHref: string;
  context: TeachingPlanResponse | null;
  /** Số chủ đề đang nhập (NaN khi ô trống) */
  moduleCount: number;
  hasPreview: boolean;
  /** Lỗi hiển thị ở đầu trang (khi chưa có bản xem trước, hoặc kế hoạch đã áp dụng) */
  error: string;
  loadFailed: boolean;
  processing: boolean;
  onReload: () => void;
}) {
  const { t } = useI18n();
  const plan = context?.plan;
  return (
    <>
      <CourseHero
        eyebrow={{
          icon: Route,
          primary: courseName ?? context?.course.name ?? t("teachingPlan.fallbackCourse"),
          primaryHref: courseHref,
          secondary: t("teachingPlan.eyebrowStructure"),
        }}
        title={plan ? t("teachingPlan.titleApplied") : t("teachingPlan.titlePropose")}
        brandTag={t("teachingPlan.brandPlan")}
        stats={[
          {
            dot: "sky",
            label: t("teachingPlan.statModules", {
              count: plan?.moduleCount ?? (Number.isFinite(moduleCount) ? moduleCount : "—"),
            }),
          },
          {
            dot: plan ? "emerald" : "amber",
            label: plan ? t("teachingPlan.statApplied") : hasPreview ? t("teachingPlan.statPreview") : t("teachingPlan.statNoPreview"),
          },
        ]}
        actions={
          <HeroButton href={courseHref}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t("teachingPlan.backToCourse")}
          </HeroButton>
        }
      />
      <p className="text-sm text-muted">{plan ? t("teachingPlan.leadApplied") : t("teachingPlan.leadPropose")}</p>
      {error && (!hasPreview || !!plan) && (
        <p role="alert" className="rounded-xl border border-red-200 bg-danger-soft p-4 text-sm text-red-700">
          {error}
        </p>
      )}
      {!context && !loadFailed && (
        <p role="status" className="text-sm text-muted">
          {t("teachingPlan.loading")}
        </p>
      )}
      {!context && loadFailed && (
        <button type="button" className={planButton} onClick={onReload}>
          {t("teachingPlan.reloadBtn")}
        </button>
      )}
      {processing && !hasPreview && (
        <p role="status" className="text-sm text-brand">
          {t("teachingPlan.processing")}
        </p>
      )}
      {context && !plan && context.course.status !== "ACTIVE" && (
        <p className="rounded-xl border border-amber-200 bg-warning-soft p-4 text-sm text-amber-800">
          {t("teachingPlan.inactiveCourseNotice")}
        </p>
      )}
    </>
  );
}
