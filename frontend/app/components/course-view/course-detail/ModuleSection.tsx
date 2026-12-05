"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Pencil, Plus, Trash2 } from "lucide-react";
import type { ModuleDto } from "@/lib/types/learning-content";
import { KebabMenu, type KebabMenuItem } from "@/components/ui";
import { useKeyboardReorder } from "@/lib/use-keyboard-reorder";
import { useI18n } from "@/lib/i18n";
import ModuleObjectives from "../ModuleObjectives";
import { moduleItemTitle, type ModuleItem } from "./module-items";
import { AssignmentRow, LessonRow, QuizRow, type RowContext } from "./ModuleItemRows";
import { ReorderHandle } from "./RowShell";
import type { CourseReorder } from "./useCourseReorder";
import { useNativeDrag } from "./useNativeDrag";

/** Vùng đọc cho trình đọc màn hình khi sắp xếp bằng bàn phím (NC-C8) */
export function ReorderAnnouncer({ id, instructions, announcement }: { id: string; instructions: string; announcement: string }) {
  return (
    <>
      <p id={id} className="sr-only">
        {instructions}
      </p>
      <div aria-live="assertive" aria-atomic="true" className="sr-only">
        {announcement}
      </div>
    </>
  );
}

interface ModuleSectionProps {
  ctx: RowContext;
  module: ModuleDto;
  /** Vị trí trong danh sách chủ đề đang hiển thị */
  index: number;
  items: ModuleItem[];
  expanded: boolean;
  onToggle: () => void;
  /** Kéo thả / sắp xếp được (giáo viên bật chỉnh sửa, không đang tìm kiếm) */
  canReorder: boolean;
  isSearching: boolean;
  courseClosed: boolean;
  isReadOnly: boolean;
  reorder: CourseReorder;
  /** Tay nắm kéo chủ đề (bàn phím) — null với chủ đề mặc định */
  moduleHandle: ReactNode;
  moduleLifted: boolean;
  /** Mục menu Lên / Xuống của chủ đề */
  moduleMoveItems: KebabMenuItem[];
  onRename: () => void;
  onSaved: () => Promise<unknown>;
}

export default function ModuleSection({
  ctx,
  module: m,
  index,
  items,
  expanded,
  onToggle,
  canReorder,
  isSearching,
  courseClosed,
  isReadOnly,
  reorder,
  moduleHandle,
  moduleLifted,
  moduleMoveItems,
  onRename,
  onSaved,
}: ModuleSectionProps) {
  const { t } = useI18n();
  const { role, editMode, actions } = ctx;
  const { drag } = reorder;
  const teacherEditing = role === "TEACHER" && editMode;
  const canDragModule = teacherEditing && !m.isDefault && !isSearching;

  const sectionRef = useNativeDrag<HTMLElement>({
    onDragStart: (e) => drag.onModuleDragStart(e, index),
    onDragOver: drag.allowDrop,
    onDrop: (e) => void drag.onModuleDrop(e, index),
  });
  const emptyRef = useNativeDrag<HTMLDivElement>({
    onDragOver: drag.allowDrop,
    onDrop: (e) => void drag.onItemDrop(e, m.id, 0),
  });

  const keyboard = useKeyboardReorder({
    items,
    getId: (item) => `${item.kind}-${item.id}`,
    getLabel: moduleItemTitle,
    onReorder: (from, to) => void reorder.reorderWithin(m, from, to),
    disabled: !canReorder,
  });

  const moveItems = (idx: number): KebabMenuItem[] => [
    { label: t("courseDetail.moveUp"), icon: ArrowUp, onClick: () => void reorder.reorderWithin(m, idx, idx - 1), hidden: idx === 0 || isSearching },
    {
      label: t("courseDetail.moveDown"),
      icon: ArrowDown,
      onClick: () => void reorder.reorderWithin(m, idx, idx + 1),
      hidden: idx >= items.length - 1 || isSearching,
    },
  ];

  return (
    <section
      ref={sectionRef}
      id={`module-section-${m.id}`}
      tabIndex={-1}
      draggable={canDragModule}
      aria-labelledby={`module-title-${m.id}`}
      className={`scroll-mt-20 rounded-xl border bg-white shadow-xs transition hover:shadow-sm ${
        moduleLifted ? "border-brand ring-2 ring-brand/30" : "border-slate-200/90"
      }`}
    >
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
        <div className="flex flex-1 items-start gap-3">
          {canDragModule && moduleHandle}
          {/* Chủ đề "Chung" không kéo được: chừa chỗ tay nắm để mũi tên / tên thẳng cột với các chủ đề khác khi đang chỉnh sửa */}
          {teacherEditing && m.isDefault && !isSearching && <span aria-hidden className="mt-0.5 h-6 w-6 shrink-0" />}
          <button
            type="button"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-label={expanded ? t("courseDetail.collapseTopicAria") : t("courseDetail.expandTopicAria")}
            className="mt-0.5 text-brand hover:text-brand-hover"
          >
            {expanded ? <ChevronDown className="h-5 w-5" aria-hidden /> : <ChevronRight className="h-5 w-5" aria-hidden />}
          </button>
          <button
            type="button"
            id={`module-title-${m.id}`}
            onClick={onToggle}
            aria-expanded={expanded}
            className="flex-1 text-left text-[16px] font-bold leading-snug text-slate-900 transition hover:text-brand"
          >
            {m.title}
            {m.hiddenFromCourse && <span className="ml-2 text-xs text-slate-600">{t("courseDetail.hiddenSuffix")}</span>}
          </button>
        </div>

        {teacherEditing && (
          <div className="flex items-center gap-1">
            {!courseClosed && (
              <Link
                href={`/teacher/content/courses/${ctx.courseId}/lessons/new?section=${m.id}`}
                className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[13px] font-semibold text-brand transition hover:bg-brand-soft"
              >
                <Plus className="h-4 w-4" aria-hidden />
                <span className="hidden sm:inline">{t("courseDetail.addActivityOrResource")}</span>
                <span className="sr-only sm:hidden">{t("courseDetail.addActivityOrResource")}</span>
              </Link>
            )}
            {m.isDefault ? (
              // Không có menu chủ đề: chừa đúng bề rộng nút ⋮ để "Thêm nội dung" thẳng cột với các chủ đề khác
              <span aria-hidden className="h-8 w-8 shrink-0" />
            ) : (
              <KebabMenu
                label={t("courseDetail.topicActionsAria")}
                items={[
                  { label: t("courseDetail.renameTopic"), icon: Pencil, onClick: onRename },
                  actions.visibilityAction("module", m),
                  ...moduleMoveItems,
                  { label: t("courseDetail.deleteTopicMenu"), icon: Trash2, tone: "danger", onClick: () => actions.deleteModuleToTrash(m) },
                ]}
              />
            )}
          </div>
        )}
      </div>

      {expanded && (
        <ModuleObjectives courseId={ctx.courseId} module={m} canEdit={teacherEditing && !isReadOnly} onSaved={onSaved} />
      )}
      {expanded && (
        <div className="divide-y divide-slate-100 px-2 py-1">
          {canReorder && items.length > 1 && (
            <ReorderAnnouncer id={keyboard.instructionsId} instructions={keyboard.instructions} announcement={keyboard.announcement} />
          )}
          {keyboard.preview(items).map((item, idx) => {
            const key = `${item.kind}-${item.id}`;
            const rowProps = {
              ctx,
              draggable: canReorder,
              lifted: keyboard.liftedId === key,
              drag: {
                onDragStart: (e: DragEvent) => drag.onItemDragStart(e, m.id, idx),
                onDragOver: drag.allowDrop,
                onDrop: (e: DragEvent) => void drag.onItemDrop(e, m.id, idx),
              },
              handle: canReorder ? (
                <ReorderHandle
                  label={t("courseDetail.reorderItemAria", { title: moduleItemTitle(item) })}
                  title={t("courseDetail.dragToReorder")}
                  handleProps={keyboard.itemProps(item, idx)}
                />
              ) : null,
              moveItems: moveItems(idx),
            };
            return item.kind === "lesson" ? (
              <LessonRow key={key} {...rowProps} lesson={item.lesson} />
            ) : item.kind === "assignment" ? (
              <AssignmentRow key={key} {...rowProps} assignment={item.assignment} />
            ) : (
              <QuizRow key={key} {...rowProps} quiz={item.quiz} />
            );
          })}
          {items.length === 0 && (
            <div ref={emptyRef} className="py-6 text-center text-xs text-slate-600">
              {t("courseDetail.emptyTopic")}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
