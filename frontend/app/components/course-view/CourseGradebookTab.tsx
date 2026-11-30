"use client";

import { useCallback, useId, useMemo, useRef, useState } from "react";
import { Info, Loader2, Pencil } from "lucide-react";
import { Button } from "@/components/ui";
import { toast } from "@/components/ui/Toast";
import { downloadCourseGradebook, fillMissingWithZero } from "@/lib/api/gradebook-api";
import { isForbiddenError } from "@/lib/api/http-client";
import type { GradebookExportFormat, GradebookItemDto, GradebookMatrixResponse, GradebookStudentRowDto } from "@/lib/types/gradebook";
import AccessDenied from "@/app/components/common/AccessDenied";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useI18n, type TranslateFn } from "@/lib/i18n";
import { filterGradebookRows, visibleGradeColumns, type CategoryFilter } from "./gradebook/gradebook-logic";
import { GradebookGrid } from "./gradebook/GradebookGrid";
import { GradebookToolbar } from "./gradebook/GradebookToolbar";
import { GradeConfigDialog } from "./gradebook/GradeConfigDialog";
import { GradeEditDialog } from "./gradebook/GradeEditDialog";
import { useGradebook } from "./gradebook/useGradebook";
import { useQuickEntry } from "./gradebook/useQuickEntry";

interface CourseGradebookTabProps {
  courseId: string;
  coursePath: string;
  isArchived: boolean;
  /**
   * @deprecated Sổ điểm tự báo bằng `toast.*` dùng chung (NC-C2) — tham số được giữ để nơi gọi cũ không lỗi kiểu,
   * không còn được dùng.
   */
  onToast?: (msg: string) => void;
}

function formulaText(config: GradebookMatrixResponse["config"], t: TranslateFn): string {
  const group = config.aggregation === "TOTAL_POINTS" ? t("gradebook.formulaTotalPoints") : t("gradebook.formulaMeanPercent");
  const missing = config.missingAsZero ? t("gradebook.formulaMissingZero") : t("gradebook.formulaGradedOnly");
  return `${group}; ${missing}.`;
}

/**
 * Sổ điểm của giáo viên chủ khóa học (tab "Điểm số"). NC-C3: phần hiển thị / hộp thoại / logic tách vào `./gradebook/`;
 * NC-A2: lưới ảo hóa; NC-B12: nhập điểm nhanh bằng bàn phím (xem `useQuickEntry`).
 */
export default function CourseGradebookTab({ courseId, coursePath, isArchived }: CourseGradebookTabProps) {
  const { t, locale } = useI18n();
  const confirm = useConfirm();
  const instructionsId = useId();
  const { data, isPending, error, refetch, refresh, scheduleRefresh, patchCell } = useGradebook(courseId);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>("ALL");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [sortAsc, setSortAsc] = useState(true);
  const [exporting, setExporting] = useState<GradebookExportFormat | null>(null);
  const [fillingItemId, setFillingItemId] = useState<string | null>(null);
  const [configOpen, setConfigOpen] = useState(false);
  const [detail, setDetail] = useState<{ item: GradebookItemDto; row: GradebookStudentRowDto } | null>(null);

  const canEdit = !isArchived && data?.course.status !== "ARCHIVED";
  const columns = useMemo(() => visibleGradeColumns(data?.items ?? [], categoryFilter), [data, categoryFilter]);
  const rows = useMemo(
    () => filterGradebookRows(data?.rows ?? [], { search, pendingOnly, sortAsc, locale }),
    [data, search, pendingOnly, sortAsc, locale],
  );

  // Lưới ảo đăng ký hàm cuộn tới dòng; hook nhập nhanh gọi qua ref (lưới dựng sau hook)
  const revealRef = useRef<(row: number) => void>(() => {});
  const registerReveal = useCallback((fn: (row: number) => void) => {
    revealRef.current = fn;
  }, []);

  const quick = useQuickEntry({
    courseId,
    rows,
    columns: columns.navigable,
    canEdit,
    onSaved: (saved) => {
      patchCell(saved);
      scheduleRefresh();
    },
    reveal: (row) => revealRef.current(row),
    openDetails: (item, row) => setDetail({ item, row }),
  });

  const handleFillMissing = async (item: GradebookItemDto) => {
    const missingCount = (data?.rows ?? []).filter((r) => r.missingItemIds?.includes(item.id) && !r.pendingItemIds?.includes(item.id)).length;
    const ok = await confirm({
      tone: "warning",
      title: t("gradebook.fillZeroTitle"),
      message: t("gradebook.fillZeroBody", { count: missingCount, title: item.title }),
      confirmText: t("gradebook.fillZeroConfirm"),
    });
    if (!ok) return;
    setFillingItemId(item.id);
    try {
      const res = await fillMissingWithZero(courseId, item.id);
      if (res.created > 0) toast.success(t("gradebook.filledZeroToast", { count: res.created }));
      else toast.info(t("gradebook.fillZeroNoneToast"));
      await refresh();
    } catch (err) {
      toast.fromError(err, t("gradebook.fillZeroFailed"));
    } finally {
      setFillingItemId(null);
    }
  };

  const handleExport = async (format: GradebookExportFormat) => {
    if (exporting) return;
    setExporting(format);
    try {
      const fileName = await downloadCourseGradebook(courseId, format);
      toast.success(t("gradebook.downloadedToast", { fileName }));
    } catch (err) {
      toast.fromError(err, t("gradebook.exportFailed"));
    } finally {
      setExporting(null);
    }
  };

  if (isPending) {
    return (
      <div className="rounded-xl border border-line bg-white p-12 text-center shadow-xs" role="status">
        <Loader2 className="mx-auto mb-3 h-7 w-7 animate-spin text-brand" aria-hidden />
        <p className="text-sm font-medium text-slate-600">{t("gradebook.loadingGradebook")}</p>
      </div>
    );
  }
  const errorMessage = error ? error.message || t("gradebook.loadFailed") : "";
  if (error && isForbiddenError(error)) {
    return <AccessDenied variant="inline" message={errorMessage} onRetry={() => void refetch()} />;
  }
  if (error || !data) {
    return (
      <div className="rounded-xl border border-line bg-white p-8 text-center shadow-xs">
        <p role="alert" className="font-semibold text-danger">
          {errorMessage || t("gradebook.cannotDisplay")}
        </p>
        <Button size="sm" className="mt-3" onClick={() => void refetch()}>
          {t("common.retry")}
        </Button>
      </div>
    );
  }

  const pendingCount = data.rows.filter((r) => (r.pendingItemIds?.length ?? 0) > 0).length;
  const hasManualQuiz = data.rows.some((r) => columns.quizzes.some((q) => r.grades[q.id]?.gradingMethod === "MANUAL"));

  return (
    <div className="rounded-xl border border-line bg-white p-5 shadow-xs sm:p-6">
      <GradebookToolbar
        search={search}
        onSearch={setSearch}
        categoryFilter={categoryFilter}
        onCategoryFilter={setCategoryFilter}
        showCategoryFilter={columns.hasBoth}
        assignmentCount={columns.assignments.length}
        quizCount={columns.quizzes.length}
        pendingOnly={pendingOnly}
        onPendingOnly={setPendingOnly}
        pendingCount={pendingCount}
        canEdit={canEdit}
        onOpenConfig={() => setConfigOpen(true)}
        exporting={exporting}
        onExport={(f) => void handleExport(f)}
      />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3.5 py-2 text-[12.5px] text-slate-600">
        <span className="flex items-center gap-1.5">
          {canEdit ? <Pencil className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden /> : <Info className="h-3.5 w-3.5 shrink-0 text-brand" aria-hidden />}
          <span>
            {canEdit && data.items.length > 0 && t("gradebook.quickEntryHint")}
            {formulaText(data.config, t)}
          </span>
        </span>
        <span className="font-medium text-slate-500">
          {t("gradebook.enrollmentCount")} <strong className="text-slate-800">{data.summary.studentCount}</strong>
        </span>
      </div>
      <p id={instructionsId} className="sr-only">
        {t("gradebook.gridInstructions")}
      </p>
      <p className="sr-only" role="status" aria-live="polite">
        {quick.announcement}
      </p>

      {data.items.length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-300 px-6 py-10 text-center">
          <p className="text-[14px] font-semibold text-slate-700">{t("gradebook.emptyTitle")}</p>
          <p className="mt-1 text-[13px] text-slate-500">{t("gradebook.emptySub")}</p>
        </div>
      ) : (
        <GradebookGrid
          data={data}
          rows={rows}
          columns={columns}
          canEdit={canEdit}
          coursePath={coursePath}
          searchActive={search.trim() !== ""}
          onToggleSort={() => setSortAsc((v) => !v)}
          fillingItemId={fillingItemId}
          onFillMissing={(item) => void handleFillMissing(item)}
          onOpenDetails={(item, row) => setDetail({ item, row })}
          quick={quick}
          registerReveal={registerReveal}
          instructionsId={instructionsId}
        />
      )}

      {hasManualQuiz && (
        <p className="mt-2 flex items-center gap-1.5 text-[11.5px] text-slate-500">
          <span className="inline-block h-1.5 w-1.5 rounded-full bg-warning" aria-hidden />
          {t("gradebook.manualQuizLegend")}
        </p>
      )}

      {detail && canEdit && (
        <GradeEditDialog
          key={`${detail.item.id}:${detail.row.student.id}`}
          courseId={courseId}
          item={detail.item}
          row={data.rows.find((r) => r.student.id === detail.row.student.id) ?? detail.row}
          onClose={() => setDetail(null)}
          onChanged={() => void refresh()}
        />
      )}

      {configOpen && (
        <GradeConfigDialog courseId={courseId} config={data.config} onClose={() => setConfigOpen(false)} onSaved={() => void refresh()} />
      )}
    </div>
  );
}
