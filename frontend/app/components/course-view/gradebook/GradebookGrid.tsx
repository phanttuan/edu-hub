"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useVirtualizer } from "@tanstack/react-virtual";
import { AlertCircle, ArrowUpDown, CheckSquare, ClipboardList, History, Loader2 } from "lucide-react";
import { cn } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { GradebookItemDto, GradebookMatrixResponse, GradebookStudentRowDto } from "@/lib/types/gradebook";
import { cellKey, finalBadgeClass, groupWeight, scoreToneClass, visibleGradeColumns } from "./gradebook-logic";
import type { useQuickEntry } from "./useQuickEntry";

/** Chiều cao ước lượng một dòng học viên (ảnh đại diện 32px + đệm) — đo lại thật khi vẽ */
const ROW_ESTIMATE = 57;
const HEADER_ROWS = 2;

type QuickEntry = ReturnType<typeof useQuickEntry>;

interface GradebookGridProps {
  data: GradebookMatrixResponse;
  rows: GradebookStudentRowDto[];
  columns: ReturnType<typeof visibleGradeColumns>;
  canEdit: boolean;
  coursePath: string;
  searchActive: boolean;
  onToggleSort: () => void;
  fillingItemId: string | null;
  onFillMissing: (item: GradebookItemDto) => void;
  onOpenDetails: (item: GradebookItemDto, row: GradebookStudentRowDto) => void;
  quick: QuickEntry;
  /** Nhận hàm cuộn tới dòng (lưới ảo) để `useQuickEntry` đưa ô đang chọn vào vùng nhìn thấy */
  registerReveal: (fn: (row: number) => void) => void;
  instructionsId: string;
}

/**
 * Lưới Sổ điểm ảo hóa (NC-A2): chỉ vẽ các dòng học viên đang nằm trong vùng cuộn (+ vài dòng đệm), giữ dòng tiêu đề
 * và cột tên cố định. Theo mẫu WAI-ARIA grid: `role="grid"`, ô điểm là `gridcell` có roving tabindex,
 * `aria-rowcount` / `aria-rowindex` để trình đọc màn hình biết vị trí thật khi phần lớn dòng chưa được vẽ.
 */
export function GradebookGrid({
  data,
  rows,
  columns,
  canEdit,
  coursePath,
  searchActive,
  onToggleSort,
  fillingItemId,
  onFillMissing,
  onOpenDetails,
  quick,
  registerReveal,
  instructionsId,
}: GradebookGridProps) {
  const { t } = useI18n();
  const scrollRef = useRef<HTMLDivElement>(null);
  const theadRef = useRef<HTMLTableSectionElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const { assignments, quizzes, showAssignments, showQuizzes, hasBoth, navigable } = columns;

  useLayoutEffect(() => {
    const el = theadRef.current;
    if (!el) return;
    const update = () => setHeaderHeight(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // eslint-disable-next-line react-hooks/incompatible-library -- useVirtualizer trả hàm không ghi nhớ được; lưới không dùng React Compiler memo
  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_ESTIMATE,
    overscan: 8,
    scrollMargin: headerHeight,
    getItemKey: (index) => rows[index]?.student.id ?? index,
  });

  useEffect(() => {
    registerReveal((row) => virtualizer.scrollToIndex(row, { align: "auto" }));
  }, [registerReveal, virtualizer]);

  // Sau mỗi lần vẽ: ô vừa được chọn bằng phím có thể chỉ vừa xuất hiện (sau khi cuộn) → đặt tiêu điểm
  useEffect(() => {
    quick.flushFocus(scrollRef.current);
  });

  const virtualRows = virtualizer.getVirtualItems();
  const padTop = virtualRows.length ? virtualRows[0].start - headerHeight : 0;
  const padBottom = virtualRows.length ? virtualizer.getTotalSize() - (virtualRows[virtualRows.length - 1].end - headerHeight) : 0;
  const colCount = 2 + (showAssignments ? assignments.length + 1 : 0) + (showQuizzes ? quizzes.length + 1 : 0);
  const navIndex = new Map(navigable.map((item, i) => [item.id, i]));

  const renderItemHeader = (item: GradebookItemDto) => {
    const href = item.category === "ASSIGNMENT" ? `${coursePath}/assignments/${item.sourceId}` : `${coursePath}/quizzes/${item.sourceId}`;
    return (
      <th key={item.id} scope="col" className="min-w-[140px] border-r border-line bg-slate-50 px-3 py-2.5 text-center">
        <Link href={href} className="line-clamp-2 text-balance font-semibold text-brand hover:underline" title={item.title}>
          {item.title}
        </Link>
        {item.gradesHidden && (
          <span className="mt-0.5 inline-block rounded bg-warning-soft px-1.5 py-0.5 text-[10.5px] font-semibold text-amber-800" title={t("gradebook.hiddenTitle")}>
            {t("gradebook.hiddenBadge")}
          </span>
        )}
        {canEdit && data.rows.some((r) => r.missingItemIds?.includes(item.id) && !r.grades[item.id]) && (
          <button
            type="button"
            onClick={() => onFillMissing(item)}
            disabled={fillingItemId !== null}
            className="mt-0.5 block w-full text-center text-[11px] font-semibold text-danger hover:underline disabled:opacity-60"
            title={t("gradebook.fillZeroColTitle")}
          >
            {fillingItemId === item.id ? t("gradebook.fillingZero") : t("gradebook.fillZeroBtn")}
          </button>
        )}
        <span className="mt-0.5 block text-[11px] font-normal text-slate-600">{t("gradebook.maxScale", { max: Number(item.maxScore) })}</span>
      </th>
    );
  };

  const renderGradeCell = (item: GradebookItemDto, row: GradebookStudentRowDto, rowIdx: number) => {
    const col = navIndex.get(item.id) ?? 0;
    const pos = { row: rowIdx, col };
    const key = cellKey(item.id, row.student.id);
    const cell = row.grades[item.id];
    const overridden = item.category === "QUIZ" && cell?.gradingMethod === "MANUAL";
    const pending = !cell && row.pendingItemIds?.includes(item.id);
    const missing = !cell && !pending && row.missingItemIds?.includes(item.id);
    const st = quick.status[key];
    const isEditing = quick.editing?.studentId === row.student.id && quick.editing.itemId === item.id;
    const isActive = quick.activeKey === key;
    const max = Number(item.maxScore);
    // Tên ô = việc + giá trị hiện có (aria-label thay toàn bộ nội dung ô nên phải kèm điểm)
    const valueText = cell
      ? `${cell.score}/${max}`
      : pending
        ? t("gradebook.pendingCell")
        : missing
          ? t("gradebook.missingCell")
          : t("gradebook.noScoreYet");
    const label = `${t(cell ? "gradebook.cellAriaEdit" : "gradebook.cellAriaEnter", { item: item.title, student: row.student.fullName })}: ${valueText}`;

    let content: ReactNode;
    if (cell) {
      content = (
        <span className="inline-flex items-center gap-1">
          {overridden && <span title={t("gradebook.overriddenDotTitle")} className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />}
          <span className={cn("font-semibold", scoreToneClass(cell.scoreOn10))}>{cell.score}</span>
          <span className="text-[11px] text-slate-600">/ {max}</span>
        </span>
      );
    } else if (pending) {
      content = (
        <span className="text-[12px] font-semibold text-amber-700" title={t("gradebook.pendingCellTitle")}>
          {t("gradebook.pendingCell")}
        </span>
      );
    } else if (missing) {
      content = (
        <span className="text-[12px] font-semibold text-danger" title={data.config.missingAsZero ? t("gradebook.missingZeroTitle") : t("gradebook.missingTitle")}>
          {t("gradebook.missingCell")}
          {data.config.missingAsZero ? " (0)" : ""}
        </span>
      );
    } else {
      content = canEdit ? <span className="text-[12px] font-medium text-slate-500">{t("gradebook.enterScoreLabel")}</span> : <span className="text-slate-500">-</span>;
    }

    return (
      <td
        key={item.id}
        role="gridcell"
        aria-label={label}
        aria-readonly={!canEdit || undefined}
        aria-invalid={st?.state === "error" || undefined}
        aria-busy={st?.state === "saving" || undefined}
        aria-selected={isActive}
        tabIndex={isEditing ? -1 : isActive ? 0 : -1}
        data-focus-key={isEditing ? undefined : key}
        title={st?.state === "error" ? t("gradebook.cellSaveError", { message: st.message }) : undefined}
        onFocus={() => quick.onCellFocus(pos)}
        onKeyDown={isEditing ? undefined : (e) => quick.onKeyDown(e, pos)}
        onClick={() => quick.onCellClick(pos)}
        className={cn(
          "group/cell border-r border-slate-100 px-2 py-2 text-center tabular-nums outline-none",
          canEdit && "cursor-text",
          "focus-visible:bg-brand-soft focus-visible:shadow-[inset_0_0_0_2px_var(--color-brand)]",
          st?.state === "error" && "bg-danger-soft shadow-[inset_0_0_0_2px_var(--color-danger)]",
        )}
      >
        {isEditing && quick.editing ? (
          <input
            type="text"
            inputMode="decimal"
            data-focus-key={key}
            value={quick.editing.draft}
            aria-label={t("gradebook.cellInputAria", { item: item.title, student: row.student.fullName, max })}
            aria-describedby={instructionsId}
            aria-invalid={st?.state === "error" || undefined}
            onChange={(e) => quick.onDraftChange(e.target.value)}
            onKeyDown={(e) => quick.onKeyDown(e, pos)}
            onBlur={() => quick.onInputBlur({ studentId: row.student.id, itemId: item.id })}
            onFocus={(e) => {
              const el = e.currentTarget;
              if (quick.editing?.selectAll) el.select();
              else el.setSelectionRange(el.value.length, el.value.length);
            }}
            className="h-9 w-full min-w-[96px] rounded-lg border border-brand bg-white px-2.5 text-center text-[13.5px] font-semibold text-slate-900 shadow-[0_0_0_3px_var(--color-brand-soft)] outline-none"
          />
        ) : (
          <span
            className={cn(
              "inline-flex min-w-[112px] items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5",
              canEdit && (cell ? "border border-line bg-white group-hover/cell:border-brand" : "border border-dashed border-slate-300 bg-slate-50/60 group-hover/cell:border-brand"),
            )}
          >
            {st?.state === "saving" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-brand" aria-label={t("gradebook.quickSaving")} />
            ) : st?.state === "error" ? (
              <AlertCircle className="h-3.5 w-3.5 text-danger" aria-hidden />
            ) : null}
            {content}
            {canEdit && (
              <button
                type="button"
                tabIndex={-1}
                onClick={(e) => {
                  e.stopPropagation();
                  quick.cancelEdit();
                  onOpenDetails(item, row);
                }}
                aria-label={t("gradebook.openDetailsAria", { item: item.title, student: row.student.fullName })}
                title={t("gradebook.openDetailsAria", { item: item.title, student: row.student.fullName })}
                className="-mr-1 grid h-6 w-6 shrink-0 place-items-center rounded-md text-slate-400 transition hover:bg-brand-soft hover:text-brand"
              >
                <History className="h-3.5 w-3.5" aria-hidden />
              </button>
            )}
          </span>
        )}
      </td>
    );
  };

  const avgCell = (value: string | null, cls: string) => (
    <td className={cn("border-r border-line px-3 py-3 text-center font-bold tabular-nums", cls)}>
      {value ? <span className={scoreToneClass(value)}>{value}</span> : <span className="font-normal text-slate-500">-</span>}
    </td>
  );

  const stickyRight = "z-10 sm:sticky sm:right-0 border-l border-line shadow-[-6px_0_8px_-6px_rgba(15,23,42,0.12)]";

  return (
    <div ref={scrollRef} className="mt-4 max-h-[75vh] overflow-auto rounded-xl border border-line">
      <table
        role="grid"
        aria-label={t("gradebook.gridLabel")}
        aria-describedby={instructionsId}
        aria-rowcount={rows.length + HEADER_ROWS + 1}
        aria-colcount={colCount}
        aria-readonly={!canEdit || undefined}
        className="w-full min-w-[860px] border-separate border-spacing-0 text-left text-[13px] [&_td]:border-b [&_td]:border-line [&_tfoot_td]:border-b-0 [&_tfoot_td]:border-t [&_th]:border-b [&_th]:border-line"
      >
        <thead ref={theadRef} className="sticky top-0 z-20">
          <tr aria-rowindex={1} className="bg-slate-100 text-[12px] font-bold text-slate-700">
            <th scope="col" className="sticky left-0 z-10 border-r border-line bg-slate-100 px-4 py-2.5 text-slate-600">
              {t("gradebook.colStudentsCount", { count: rows.length })}
            </th>
            {showAssignments && (
              <th scope="colgroup" colSpan={assignments.length + 1} className="border-r border-line bg-pink-50 px-3 py-2.5 text-pink-800">
                <span className="flex items-center gap-1.5">
                  <ClipboardList className="h-3.5 w-3.5 text-pink-600" aria-hidden />
                  {t("gradebook.groupAssignments")} · {groupWeight(data.config, "ASSIGNMENT", hasBoth)}%
                </span>
              </th>
            )}
            {showQuizzes && (
              <th scope="colgroup" colSpan={quizzes.length + 1} className="border-r border-line bg-violet-50 px-3 py-2.5 text-violet-800">
                <span className="flex items-center gap-1.5">
                  <CheckSquare className="h-3.5 w-3.5 text-violet-600" aria-hidden />
                  {t("gradebook.groupQuizzes")} · {groupWeight(data.config, "QUIZ", hasBoth)}%
                </span>
              </th>
            )}
            <th scope="col" className={cn(stickyRight, "bg-brand-soft px-4 py-2.5 text-center text-brand")}>
              {t("gradebook.colFinal")}
            </th>
          </tr>
          <tr aria-rowindex={2} className="bg-slate-50 text-[12px] font-semibold text-slate-600">
            <th scope="col" className="sticky left-0 z-10 min-w-[160px] border-r border-line bg-slate-50 px-4 py-3 sm:min-w-[240px]">
              <button type="button" onClick={onToggleSort} className="inline-flex items-center gap-1 font-bold text-slate-700 hover:text-brand">
                {t("gradebook.colNameEmail")}
                <ArrowUpDown className="h-3.5 w-3.5 text-brand" aria-hidden />
              </button>
            </th>
            {showAssignments && (
              <>
                {assignments.map(renderItemHeader)}
                <th scope="col" className="min-w-[130px] border-r border-line bg-pink-50/60 px-3 py-2.5 text-center font-bold text-pink-800">
                  <span className="block">{t("gradebook.avgAssignments")}</span>
                  <span className="mt-0.5 block text-[11px] font-normal text-pink-700">
                    {t("gradebook.scale10Weight", { weight: groupWeight(data.config, "ASSIGNMENT", hasBoth) })}
                  </span>
                </th>
              </>
            )}
            {showQuizzes && (
              <>
                {quizzes.map(renderItemHeader)}
                <th scope="col" className="min-w-[130px] border-r border-line bg-violet-50/60 px-3 py-2.5 text-center font-bold text-violet-800">
                  <span className="block">{t("gradebook.avgQuizzes")}</span>
                  <span className="mt-0.5 block text-[11px] font-normal text-violet-700">
                    {t("gradebook.scale10Weight", { weight: groupWeight(data.config, "QUIZ", hasBoth) })}
                  </span>
                </th>
              </>
            )}
            <th scope="col" className={cn(stickyRight, "min-w-[130px] bg-brand-soft px-4 py-2.5 text-center font-bold text-brand sm:min-w-[155px]")}>
              <span className="block">{t("gradebook.finalScoreHeader")}</span>
              <span className="mt-0.5 block text-[11px] font-normal text-slate-600">
                {data.config.missingAsZero ? t("gradebook.officialScale10") : t("gradebook.scale10")}
              </span>
            </th>
          </tr>
        </thead>

        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={colCount} className="px-4 py-10 text-center text-sm text-slate-500">
                {searchActive ? t("gradebook.noSearchMatch") : t("gradebook.noEnrolledStudents")}
              </td>
            </tr>
          ) : (
            <>
              {padTop > 0 && (
                <tr aria-hidden>
                  <td colSpan={colCount} style={{ height: padTop, padding: 0, border: 0 }} />
                </tr>
              )}
              {virtualRows.map((v) => {
                const row = rows[v.index];
                if (!row) return null;
                return (
                  <tr
                    key={v.key}
                    data-index={v.index}
                    ref={virtualizer.measureElement}
                    aria-rowindex={v.index + HEADER_ROWS + 1}
                    className="transition hover:bg-slate-50/90"
                  >
                    <th scope="row" className="sticky left-0 z-10 border-b border-r border-line bg-white px-4 py-3 text-left font-normal">
                      <span className="flex items-center gap-2.5">
                        <span className="grid h-8 w-8 shrink-0 place-items-center overflow-hidden rounded-full bg-slate-200 text-xs font-bold text-slate-700">
                          {row.student.avatarUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={row.student.avatarUrl} alt="" className="h-full w-full object-cover" />
                          ) : (
                            <span aria-hidden>{row.student.fullName.slice(0, 2).toUpperCase()}</span>
                          )}
                        </span>
                        <span className="min-w-0">
                          <span className="block truncate font-semibold text-brand">{row.student.fullName}</span>
                          <span className="hidden truncate text-[11.5px] text-slate-500 sm:block">{row.student.email}</span>
                        </span>
                      </span>
                    </th>
                    {showAssignments && (
                      <>
                        {assignments.map((item) => renderGradeCell(item, row, v.index))}
                        {avgCell(row.assignmentAvg, "bg-pink-50/20")}
                      </>
                    )}
                    {showQuizzes && (
                      <>
                        {quizzes.map((item) => renderGradeCell(item, row, v.index))}
                        {avgCell(row.quizAvg, "bg-violet-50/20")}
                      </>
                    )}
                    <td className={cn(stickyRight, "bg-white px-4 py-3 text-center tabular-nums")}>
                      {row.finalScore ? (
                        <span className="inline-flex flex-col items-end">
                          <span className={cn("rounded-md px-2 py-0.5 text-[13px] font-bold", finalBadgeClass(row.finalScore))}>{row.finalScore}</span>
                          {data.config.missingAsZero && row.provisional?.finalScore && row.provisional.finalScore !== row.finalScore && (
                            <span className="mt-0.5 text-[10.5px] font-medium text-slate-500" title={t("gradebook.provisionalTitle")}>
                              {t("gradebook.provisionalShort", { score: row.provisional.finalScore })}
                            </span>
                          )}
                          {row.weightNormalized && hasBoth && (
                            <span title={t("gradebook.normalizedTitle")} className="mt-0.5 text-[10.5px] font-medium text-amber-700">
                              {t("gradebook.normalizedBadge")}
                            </span>
                          )}
                        </span>
                      ) : (
                        <span className="text-slate-500">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {padBottom > 0 && (
                <tr aria-hidden>
                  <td colSpan={colCount} style={{ height: padBottom, padding: 0, border: 0 }} />
                </tr>
              )}
            </>
          )}
        </tbody>

        <tfoot className="sticky bottom-0 z-20">
          <tr aria-rowindex={rows.length + HEADER_ROWS + 1} className="bg-slate-50 font-bold text-slate-800">
            <th scope="row" className="sticky left-0 z-10 whitespace-nowrap border-r border-t border-line bg-slate-50 px-4 py-3 text-left text-[13px]">
              {t("gradebook.classAverageRow")}
            </th>
            {showAssignments && (
              <>
                {assignments.map((item) => (
                  <td key={item.id} className="border-r border-line bg-slate-50 px-3 py-3 text-center tabular-nums">
                    {data.averages.items[item.id] ?? "-"}
                  </td>
                ))}
                <td className="border-r border-line bg-pink-50 px-3 py-3 text-center tabular-nums text-pink-800">{data.averages.assignmentAvg ?? "-"}</td>
              </>
            )}
            {showQuizzes && (
              <>
                {quizzes.map((item) => (
                  <td key={item.id} className="border-r border-line bg-slate-50 px-3 py-3 text-center tabular-nums">
                    {data.averages.items[item.id] ?? "-"}
                  </td>
                ))}
                <td className="border-r border-line bg-violet-50 px-3 py-3 text-center tabular-nums text-violet-800">{data.averages.quizAvg ?? "-"}</td>
              </>
            )}
            <td className={cn(stickyRight, "bg-brand-soft px-4 py-3 text-center tabular-nums text-brand")}>{data.averages.finalScore ?? "-"}</td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
}
