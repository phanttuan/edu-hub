"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { Route } from "lucide-react";
import { fetchTeachingPlan } from "@/lib/api/teaching-plan-api";
import { queryKeys } from "@/lib/query/keys";
import { useI18n } from "@/lib/i18n";
import { planButton } from "./plan-ui";

/** Kế hoạch giảng dạy của khóa học (NC-C4) — trang kế hoạch và nút ở trang khóa học dùng chung bộ đệm */
export function useTeachingPlanQuery(courseId: string) {
  return useQuery({
    queryKey: queryKeys.ai.teachingPlan(courseId),
    queryFn: ({ signal }) => fetchTeachingPlan(courseId, signal),
  });
}

/** Nút mở trang kế hoạch giảng dạy (đặt trong trang chi tiết khóa học của giáo viên) */
export function TeachingPlanLink({ courseId }: { courseId: string }) {
  const { t } = useI18n();
  const { data: context } = useTeachingPlanQuery(courseId);
  if (context && !context.plan && context.course.status !== "ACTIVE") return null;
  return (
    <Link className={`${planButton} mt-3`} href={`/teacher/content/courses/${courseId}/teaching-plan`}>
      <Route className="h-4 w-4" aria-hidden />
      {context?.plan ? t("teachingPlan.viewOriginalBtn") : t("teachingPlan.proposeStructureBtn")}
    </Link>
  );
}
