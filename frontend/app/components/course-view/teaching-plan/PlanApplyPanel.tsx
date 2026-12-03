"use client";

import { CheckCircle2, Plus } from "lucide-react";
import { Button } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { MAX_PLAN_MODULES, type PlanItemIssueRef } from "./plan-model";
import { planButton } from "./plan-ui";

const SHOWN_ISSUES = 5;

/** Cuối bản đề xuất: thêm chủ đề, danh sách mục còn thiếu, nút áp dụng vào khóa học */
export default function PlanApplyPanel({
  moduleCount,
  issues,
  validation,
  error,
  processing,
  locked,
  onAddModule,
  onOpenIssue,
  onApply,
}: {
  moduleCount: number;
  issues: PlanItemIssueRef[];
  validation: string;
  error: string;
  /** Đang xử lý thao tác không phải AI (áp dụng, tải tệp…) */
  processing: boolean;
  locked: boolean;
  onAddModule: () => void;
  onOpenIssue: (clientKey: string) => void;
  onApply: () => void;
}) {
  const { t } = useI18n();
  return (
    <section className="space-y-4 rounded-2xl border border-line bg-white p-6 shadow-sm">
      <button type="button" className={planButton} disabled={locked || moduleCount >= MAX_PLAN_MODULES} onClick={onAddModule}>
        <Plus className="h-4 w-4" aria-hidden />
        {t("teachingPlan.addModuleBtn")}
      </button>
      {issues.length > 0 ? (
        <div role="status" className="rounded-xl border border-amber-200 bg-warning-soft p-4">
          <p className="text-sm font-semibold text-amber-900">{t("teachingPlan.issuesHeading", { count: issues.length })}</p>
          <ul className="mt-2 space-y-1">
            {issues.slice(0, SHOWN_ISSUES).map((it) => (
              <li key={it.key} className="flex flex-wrap items-center gap-x-2 text-sm text-amber-900">
                <button
                  type="button"
                  className="font-semibold text-brand underline-offset-2 hover:underline"
                  onClick={() => onOpenIssue(it.key)}
                >
                  {it.title || t("teachingPlan.untitledRef")}
                </button>
                <span className="text-amber-800">
                  {t("teachingPlan.defaultModuleTitle", { index: it.module })} · {it.issue}
                </span>
              </li>
            ))}
          </ul>
          {issues.length > SHOWN_ISSUES && (
            <p className="mt-1 text-xs text-amber-800">{t("teachingPlan.moreIssues", { count: issues.length - SHOWN_ISSUES })}</p>
          )}
        </div>
      ) : (
        validation && (
          <p role="status" className="text-sm text-amber-700">
            {validation}
          </p>
        )
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      {processing && (
        <p role="status" className="text-sm text-brand">
          {t("teachingPlan.processing")}
        </p>
      )}
      <Button size="lg" icon={CheckCircle2} disabled={locked || !!validation} onClick={onApply}>
        {t("teachingPlan.applyToCourseBtn")}
      </Button>
    </section>
  );
}
