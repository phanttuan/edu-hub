"use client";

import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, ClipboardList, FileText, FolderOpen, RotateCcw, Trash2, type LucideIcon } from "lucide-react";
import type { TrashItemDto, TrashItemType } from "@/lib/types/course";
import { fetchCourseTrash, purgeTrashItem, restoreTrashItem } from "@/lib/api/course-api";
import { Button, ConfirmDialog, EmptyState, Spinner, Table, Td, Th, Tr } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { queryKeys } from "@/lib/query/keys";
import { formatDateAndTime, formatDate } from "@/lib/format-date";
import { useI18n } from "@/lib/i18n";

const TYPE_ICON: Record<TrashItemType, { icon: LucideIcon; className: string }> = {
  module: { icon: FolderOpen, className: "bg-brand-soft text-brand" },
  lesson: { icon: FileText, className: "bg-sky-50 text-sky-700" },
  assignment: { icon: ClipboardList, className: "bg-pink-50 text-pink-700" },
  quiz: { icon: CheckSquare, className: "bg-violet-50 text-violet-700" },
};

const keyOf = (item: Pick<TrashItemDto, "type" | "id">) => `${item.type}-${item.id}`;

/**
 * Thùng rác của khóa học (NC-A5) — chỉ chủ khóa học: các chủ đề, học liệu, bài tập, đề kiểm tra đã xóa còn trong
 * thời hạn lưu giữ. Khôi phục đưa mục về đúng chủ đề cũ; xóa vĩnh viễn bị máy chủ từ chối (409) khi mục còn dữ liệu
 * học tập (bài nộp, lượt làm, điểm) — thông báo của máy chủ được hiện nguyên văn.
 */
export default function TrashTab({ courseId, readOnly }: { courseId: string; readOnly: boolean }) {
  const { t } = useI18n();
  const queryClient = useQueryClient();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [purging, setPurging] = useState<TrashItemDto | null>(null);

  const { data, error, isPending, refetch } = useQuery({
    queryKey: queryKeys.course.trash(courseId),
    queryFn: ({ signal }) => fetchCourseTrash(courseId, signal),
  });

  const typeLabel = (type: TrashItemType) => t(`courseDetail.trash.type.${type}`);

  const restore = async (item: TrashItemDto) => {
    setBusyKey(keyOf(item));
    try {
      await restoreTrashItem(courseId, item.type, item.id);
      toast.success(t("courseDetail.trash.restoredTitle"), t("courseDetail.trash.restoredMsg", { title: item.title }));
      // Mục quay lại cây nội dung (cùng bài tập / đề của khóa — khóa con của content.course)
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.content.course(courseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.course.trash(courseId) }),
      ]);
    } catch (err) {
      // 409: chủ đề chứa mục vẫn còn trong thùng rác → hiện nguyên thông báo của máy chủ
      toast.error(t("courseDetail.trash.errRestoreTitle"), (err as Error)?.message || t("courseDetail.trash.errRestore"));
    } finally {
      setBusyKey(null);
    }
  };

  const purge = async () => {
    if (!purging) return;
    const item = purging;
    setBusyKey(keyOf(item));
    try {
      await purgeTrashItem(courseId, item.type, item.id);
      toast.success(t("courseDetail.trash.purgedTitle"), t("courseDetail.trash.purgedMsg", { title: item.title }));
      setPurging(null);
      await queryClient.invalidateQueries({ queryKey: queryKeys.course.trash(courseId) });
    } catch (err) {
      // 409: mục còn bài nộp / lượt làm / điểm → không xóa hẳn được, giữ trong thùng rác
      toast.error(t("courseDetail.trash.errPurgeTitle"), (err as Error)?.message || t("courseDetail.trash.errPurge"));
      setPurging(null);
    } finally {
      setBusyKey(null);
    }
  };

  const items = data?.items ?? [];
  const retentionDays = data?.retentionDays ?? 30;

  return (
    <div className="rounded-xl border border-slate-200/90 bg-white p-6 shadow-xs">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Trash2 className="h-4.5 w-4.5 text-slate-500" aria-hidden />
            {t("courseDetail.trash.heading")}
          </h3>
          <p className="mt-1 text-xs text-slate-600">{t("courseDetail.trash.description", { days: retentionDays })}</p>
        </div>
        {data && items.length > 0 && (
          <span className="text-xs font-semibold text-slate-600">{t("courseDetail.trash.count", { count: items.length })}</span>
        )}
      </div>

      <div className="mt-4">
        {isPending ? (
          <div className="grid place-items-center py-10">
            <Spinner label={t("courseDetail.trash.loading")} />
          </div>
        ) : error && !data ? (
          <div className="rounded-xl border border-red-200 bg-danger-soft px-4 py-4 text-center text-sm">
            <p className="text-red-700">{(error as Error).message || t("courseDetail.trash.errLoad")}</p>
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => void refetch()}>
              {t("courseDetail.retry")}
            </Button>
          </div>
        ) : items.length === 0 ? (
          <EmptyState icon={Trash2} title={t("courseDetail.trash.emptyTitle")} description={t("courseDetail.trash.emptyDesc", { days: retentionDays })} />
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200">
            <Table caption={t("courseDetail.trash.heading")}>
              <thead>
                <tr>
                  <Th>{t("courseDetail.trash.colItem")}</Th>
                  <Th>{t("courseDetail.trash.colModule")}</Th>
                  <Th align="center">{t("courseDetail.trash.colDeleted")}</Th>
                  <Th align="center">{t("courseDetail.trash.colPurge")}</Th>
                  {!readOnly && <Th align="center">{t("courseDetail.colAction")}</Th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item) => {
                  const meta = TYPE_ICON[item.type];
                  const Icon = meta.icon;
                  const busy = busyKey === keyOf(item);
                  return (
                    <Tr key={keyOf(item)}>
                      <Td>
                        <div className="flex items-start gap-3">
                          <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${meta.className}`}>
                            <Icon className="h-4.5 w-4.5" aria-hidden />
                          </span>
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-600">{typeLabel(item.type)}</p>
                            <p className="font-semibold text-slate-900">{item.title}</p>
                            {item.contents && (
                              <p className="mt-0.5 text-xs text-slate-600">
                                {t("courseDetail.trash.moduleContents", {
                                  lessons: item.contents.lessons,
                                  assignments: item.contents.assignments,
                                  quizzes: item.contents.quizzes,
                                })}
                              </p>
                            )}
                          </div>
                        </div>
                      </Td>
                      <Td className="text-[13px] text-slate-700">
                        {item.type === "module" ? (
                          <span className="text-slate-500">—</span>
                        ) : (
                          <>
                            {item.moduleTitle ?? "—"}
                            {item.moduleTrashed && (
                              <span className="mt-0.5 block text-xs text-amber-700">{t("courseDetail.trash.moduleTrashedNote")}</span>
                            )}
                          </>
                        )}
                      </Td>
                      <Td align="center" className="text-xs text-slate-600">
                        <span className="block text-slate-800">{formatDateAndTime(item.deletedAt)}</span>
                        {item.deletedBy && <span className="block">{t("courseDetail.trash.deletedBy", { name: item.deletedBy.fullName })}</span>}
                      </Td>
                      <Td align="center" className="text-xs text-slate-600">{t("courseDetail.trash.purgeOn", { date: formatDate(item.purgeAt) })}</Td>
                      {!readOnly && (
                        <Td align="center">
                          <div className="flex justify-center gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              icon={RotateCcw}
                              loading={busy && !purging}
                              disabled={busyKey !== null && !busy}
                              onClick={() => void restore(item)}
                              title={item.moduleTrashed ? t("courseDetail.trash.restoreModuleFirst") : undefined}
                            >
                              {t("courseDetail.trash.restoreBtn")}
                            </Button>
                            <Button
                              size="sm"
                              variant="ghost"
                              icon={Trash2}
                              className="text-danger hover:bg-danger-soft"
                              disabled={busyKey !== null}
                              onClick={() => setPurging(item)}
                            >
                              {t("courseDetail.trash.purgeBtn")}
                            </Button>
                          </div>
                        </Td>
                      )}
                    </Tr>
                  );
                })}
              </tbody>
            </Table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!purging}
        tone="danger"
        loading={!!purging && busyKey === keyOf(purging)}
        title={t("courseDetail.trash.purgeConfirmTitle")}
        message={
          purging && (
            <>
              <strong className="text-slate-900">{purging.title}</strong> {t("courseDetail.trash.purgeConfirmBody")}
            </>
          )
        }
        confirmText={t("courseDetail.trash.purgeBtn")}
        onConfirm={() => void purge()}
        onCancel={() => setPurging(null)}
      />
    </div>
  );
}
