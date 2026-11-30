"use client";

import type { ReactNode } from "react";
import { History, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import { Button, Dialog, cn } from "@/components/ui";
import { formatDateAndTime } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";
import type { GradeHistoryEntryDto } from "@/lib/types/gradebook";
import { fixed2 } from "./student-grades-logic";

/**
 * Khung popup điểm dùng chung (tab Điểm số, trang bài tập / đề kiểm tra): biểu tượng + tiêu đề + phụ đề,
 * nút Đóng ở chân. Dựng trên `Dialog` (NC-C2) nên có sẵn giữ tiêu điểm, Esc, khóa cuộn.
 */
export function GradeModal({
  icon: Icon,
  iconCls,
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = "md",
}: {
  icon: LucideIcon;
  iconCls: string;
  title: string;
  subtitle?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open
      onClose={onClose}
      size={size}
      title={
        <span className="flex items-center gap-3">
          <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", iconCls)}>
            <Icon className="h-5 w-5" aria-hidden />
          </span>
          <span className="min-w-0">{title}</span>
        </span>
      }
      description={subtitle}
      footer={
        <>
          {footer}
          <Button type="button" variant="secondary" onClick={onClose} data-autofocus>
            {t("common.close")}
          </Button>
        </>
      }
    >
      {children}
    </Dialog>
  );
}

export function EmptyNote({ icon: Icon, text }: { icon: LucideIcon; text: string }) {
  return (
    <div className="flex flex-col items-center rounded-xl border border-dashed border-line px-4 py-8 text-center">
      <span className="grid h-10 w-10 place-items-center rounded-full bg-slate-100 text-slate-500">
        <Icon className="h-5 w-5" aria-hidden />
      </span>
      <p className="mt-2 text-[13px] text-slate-500">{text}</p>
    </div>
  );
}

/** Dòng thời gian thay đổi điểm (mới nhất ở trên) */
export function HistoryTimeline({ entries }: { entries: GradeHistoryEntryDto[] }) {
  const { t } = useI18n();
  if (entries.length === 0) return <EmptyNote icon={History} text={t("studentGradesView.noHistoryEntries")} />;
  return (
    <ol className="relative ml-2 space-y-3 border-l-2 border-slate-100 pl-5">
      {entries.map((h, idx) => {
        const removed = h.newScore === null;
        const first = h.oldScore === null;
        const delta = first || removed ? null : Number(h.newScore) - Number(h.oldScore);
        const feedbackChanged = (h.oldFeedback ?? "") !== (h.newFeedback ?? "");
        const isSystem = h.actorType === "SYSTEM";
        return (
          <li key={h.id} className="relative">
            <span
              aria-hidden
              className={cn(
                "absolute -left-[27px] top-3 h-3 w-3 rounded-full border-2 border-white ring-2",
                idx === 0 ? "bg-brand ring-brand-soft" : "bg-slate-300 ring-slate-100",
              )}
            />
            <div className="rounded-xl border border-line px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-[13.5px] font-bold tabular-nums text-slate-800">
                  {removed ? (
                    <>
                      <span className="text-slate-500 line-through decoration-slate-300">{h.oldScore}</span>
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">{t("studentGradesView.scoreRemoved")}</span>
                    </>
                  ) : first ? (
                    <>{t("studentGradesView.firstGraded", { score: h.newScore ?? "" })}</>
                  ) : (
                    <>
                      <span className="text-slate-500 line-through decoration-slate-300">{h.oldScore}</span>
                      <span className="text-slate-500" aria-hidden>
                        →
                      </span>
                      {h.newScore}
                    </>
                  )}
                  {delta !== null && delta !== 0 && (
                    <span
                      className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-bold", delta > 0 ? "bg-success-soft text-emerald-700" : "bg-danger-soft text-danger")}
                    >
                      {delta > 0 ? "+" : ""}
                      {fixed2(delta)}
                    </span>
                  )}
                  {idx === 0 && !removed && (
                    <span className="rounded-md bg-brand-soft px-1.5 py-0.5 text-[11px] font-semibold text-brand">{t("studentGradesView.currentBadge")}</span>
                  )}
                </span>
                <span className="text-[12px] tabular-nums text-slate-600">{formatDateAndTime(h.changedAt)}</span>
              </div>
              {h.actorName && (
                <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-slate-500">
                  <span
                    className={cn(
                      "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold",
                      isSystem ? "bg-violet-50 text-violet-700" : "bg-slate-100 text-slate-700",
                    )}
                  >
                    {isSystem ? <Sparkles className="h-3 w-3" aria-hidden /> : <UserRound className="h-3 w-3" aria-hidden />}
                    {h.actorName}
                  </span>
                  {h.reason && <span>{h.reason}</span>}
                  {feedbackChanged && !first && <span className="text-brand">{t("studentGradesView.feedbackUpdatedSuffix")}</span>}
                </p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
