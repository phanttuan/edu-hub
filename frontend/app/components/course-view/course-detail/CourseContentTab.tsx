"use client";

import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import type { CourseContentDto, ModuleDto } from "@/lib/types/learning-content";
import { useKeyboardReorder } from "@/lib/use-keyboard-reorder";
import { useI18n } from "@/lib/i18n";
import CourseAnnouncementsSection from "../CourseAnnouncementsSection";
import type { ModuleItem } from "./module-items";
import type { RowContext } from "./ModuleItemRows";
import ModuleSection, { ReorderAnnouncer } from "./ModuleSection";
import { ReorderHandle } from "./RowShell";
import type { CourseReorder } from "./useCourseReorder";

interface CourseContentTabProps {
  ctx: RowContext;
  course: CourseContentDto;
  modules: ModuleDto[];
  moduleItems: (m: ModuleDto) => ModuleItem[];
  searchQuery: string;
  currentUserId?: string;
  canManageAnnouncements: boolean;
  isReadOnly: boolean;
  isExpanded: (moduleId: string) => boolean;
  onToggleModule: (moduleId: string) => void;
  allExpanded: boolean;
  onToggleAll: () => void;
  onAddTopic: () => void;
  onRenameTopic: (m: ModuleDto) => void;
  reorder: CourseReorder;
  loadErrors: { assignments: string; quizzes: string };
  onRetryLoad: () => void;
  onObjectivesSaved: () => Promise<unknown>;
}

/** Tab "Nội dung khóa học": thông báo lớp + danh sách chủ đề và các mục bên trong */
export default function CourseContentTab({
  ctx,
  course,
  modules,
  moduleItems,
  searchQuery,
  currentUserId,
  canManageAnnouncements,
  isReadOnly,
  isExpanded,
  onToggleModule,
  allExpanded,
  onToggleAll,
  onAddTopic,
  onRenameTopic,
  reorder,
  loadErrors,
  onRetryLoad,
  onObjectivesSaved,
}: CourseContentTabProps) {
  const { t } = useI18n();
  const { role, editMode } = ctx;
  const isSearching = searchQuery.trim().length > 0;
  const teacherEditing = role === "TEACHER" && editMode;
  const canReorder = teacherEditing && !isSearching;
  const courseClosed = course.status === "CLOSED";

  // Sắp xếp chủ đề bằng bàn phím (NC-C8) — chỉ số theo danh sách đầy đủ `course.modules` (không tìm kiếm)
  const moduleKeyboard = useKeyboardReorder({
    items: modules,
    getId: (m) => m.id,
    getLabel: (m) => m.title,
    onReorder: (from, to) => void reorder.moveModuleTo(from, to),
    disabled: !canReorder,
  });

  return (
    <div>
      <CourseAnnouncementsSection
        key={course.id}
        courseId={course.id}
        currentUserId={currentUserId}
        canManage={canManageAnnouncements}
        searchQuery={searchQuery}
      />
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          {teacherEditing && (
            <span className="hidden rounded-lg border border-amber-200 bg-warning-soft px-2.5 py-1 text-xs font-semibold text-amber-800 sm:inline-block">
              {t("courseDetail.dragHint")}
            </span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-3">
          {teacherEditing && !courseClosed && (
            <button
              type="button"
              onClick={onAddTopic}
              className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-brand px-3.5 py-1.5 text-[13px] font-bold text-white shadow-xs transition hover:bg-brand-hover"
            >
              <Plus className="h-4 w-4" aria-hidden /> {t("courseDetail.addTopicBtn")}
            </button>
          )}
          <button type="button" onClick={onToggleAll} className="whitespace-nowrap text-[13px] font-medium text-brand hover:underline">
            {allExpanded ? t("courseDetail.collapseAll") : t("courseDetail.expandAll")}
          </button>
        </div>
      </div>

      {(loadErrors.assignments || loadErrors.quizzes) && (
        <div
          role="alert"
          className="mb-3 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-danger-soft px-4 py-3 text-[13.5px] text-red-800"
        >
          <span>
            {loadErrors.assignments && t("courseDetail.errAssignmentsBanner", { error: loadErrors.assignments })}
            {loadErrors.quizzes && t("courseDetail.errQuizzesBanner", { error: loadErrors.quizzes })}
          </span>
          <button
            type="button"
            onClick={onRetryLoad}
            className="rounded-lg bg-white px-3 py-1.5 text-[13px] font-semibold text-red-700 ring-1 ring-red-200 hover:bg-red-100"
          >
            {t("courseDetail.retry")}
          </button>
        </div>
      )}

      {canReorder && modules.length > 1 && (
        <ReorderAnnouncer
          id={moduleKeyboard.instructionsId}
          instructions={moduleKeyboard.instructions}
          announcement={moduleKeyboard.announcement}
        />
      )}
      <div className="space-y-4">
        {modules.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-600">
            <p>{isSearching ? t("courseDetail.noSearchMatch", { query: searchQuery }) : t("courseDetail.noTopicsYet")}</p>
          </div>
        )}
        {moduleKeyboard.preview(modules).map((m, mIdx) => (
          <ModuleSection
            key={m.id}
            ctx={ctx}
            module={m}
            index={mIdx}
            items={moduleItems(m)}
            expanded={isExpanded(m.id)}
            onToggle={() => onToggleModule(m.id)}
            canReorder={canReorder}
            isSearching={isSearching}
            courseClosed={courseClosed}
            isReadOnly={isReadOnly}
            reorder={reorder}
            moduleLifted={moduleKeyboard.liftedId === m.id}
            moduleHandle={
              <ReorderHandle
                large
                label={t("courseDetail.reorderTopicAria", { title: m.title })}
                title={t("courseDetail.dragTopicTitle")}
                handleProps={moduleKeyboard.itemProps(m, mIdx)}
              />
            }
            moduleMoveItems={[
              {
                label: t("courseDetail.moveTopicUp"),
                icon: ArrowUp,
                onClick: () => void reorder.moveModule(mIdx, -1),
                hidden: isSearching || mIdx === 0 || !!modules[mIdx - 1]?.isDefault,
              },
              {
                label: t("courseDetail.moveTopicDown"),
                icon: ArrowDown,
                onClick: () => void reorder.moveModule(mIdx, 1),
                hidden: isSearching || mIdx >= modules.length - 1,
              },
            ]}
            onRename={() => onRenameTopic(m)}
            onSaved={onObjectivesSaved}
          />
        ))}
      </div>
    </div>
  );
}
