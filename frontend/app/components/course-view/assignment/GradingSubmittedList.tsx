"use client";

import Link from "next/link";
import { AlertTriangle, Users } from "lucide-react";
import { formatScore } from "@/lib/assignment-utils";
import { Pagination, cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { Card } from "./assignment-ui";
import type { GradingNavigation } from "./use-grading-navigation";

/** Cột phải trang chấm: danh sách học viên đã nộp (phân trang ở máy chủ — NC-A2) */
export default function GradingSubmittedList({
  sidebar,
  submissionId,
  gradeHref,
  onOpen,
}: {
  sidebar: GradingNavigation["sidebar"];
  submissionId: string;
  gradeHref: (id: string) => string;
  onOpen: (href: string) => void;
}) {
  const { t } = useI18n();
  return (
    <Card title={t("gradingView.submittedStudentsCard")} icon={Users}>
      <ul className={cn("max-h-[40vh] divide-y divide-slate-100 overflow-y-auto", sidebar.isFetching && "opacity-70")}>
        {sidebar.items.map((s, i) => {
          const active = s.id === submissionId;
          return (
            <li key={s.id}>
              <Link
                href={gradeHref(s.id)}
                aria-current={active ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  sidebar.rememberPage();
                  onOpen(gradeHref(s.id));
                }}
                className={cn(
                  "flex items-center gap-2.5 px-4 py-2 text-[13px] transition",
                  active ? "bg-brand-soft font-semibold text-brand" : "text-slate-700 hover:bg-slate-50",
                )}
              >
                <span className="w-6 shrink-0 text-right text-[11.5px] text-slate-500">{sidebar.offset + i + 1}</span>
                <span className="min-w-0 flex-1 truncate">{s.student.fullName}</span>
                {s.isLate && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-warning" role="img" aria-label={t("gradingView.lateBadge")} />}
                {s.status === "GRADED" ? (
                  <span className="shrink-0 rounded-md bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold text-sky-700">{formatScore(s.score)}</span>
                ) : (
                  <span className="shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-muted">{t("gradingView.ungradedLabel")}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {sidebar.data && sidebar.data.meta.totalPages > 1 && (
        <Pagination
          meta={sidebar.data.meta}
          onPageChange={sidebar.setPage}
          disabled={sidebar.isFetching}
          showRange={false}
          className="border-t border-slate-100 px-3 py-2"
        />
      )}
    </Card>
  );
}
