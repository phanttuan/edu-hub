"use client";

import { useEffect, useRef, type RefObject } from "react";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useKeyboardReorder } from "@/lib/use-keyboard-reorder";
import type { TeachingPlanDto, TeachingPlanItem, TeachingPlanModule } from "@/lib/types/teaching-plan";
import { useI18n } from "@/lib/i18n";
import PlanModuleCard from "./PlanModuleCard";
import type { PlanDragSource } from "./PlanItemRow";
import { planItemHasWork } from "./plan-model";

/** Danh sách chủ đề — kéo thả bằng chuột hoặc sắp xếp bằng bàn phím (NC-C8) */
export default function PlanModuleList({
  modules,
  plan,
  courseHref,
  locked,
  addDisabled,
  dragRef,
  stagedCount,
  onMove,
  onRename,
  onDelete,
  onAddItem,
  onEditItem,
  onDeleteItem,
}: {
  modules: TeachingPlanModule[];
  plan: TeachingPlanDto | null | undefined;
  courseHref: string;
  locked: boolean;
  addDisabled: boolean;
  dragRef: RefObject<PlanDragSource>;
  /** Số tệp chờ của một mục (để hỏi lại trước khi xóa mục đã có tệp) */
  stagedCount: (clientKey: string) => number;
  onMove: (from: number, item: number | undefined, to: number, index?: number) => void;
  onRename: (moduleIndex: number, title: string) => void;
  /** Gọi sau khi người dùng đã xác nhận */
  onDelete: (moduleIndex: number) => void;
  onAddItem: (moduleIndex: number, kind: TeachingPlanItem["kind"]) => void;
  onEditItem: (clientKey: string) => void;
  /** Gọi sau khi người dùng đã xác nhận */
  onDeleteItem: (moduleIndex: number, item: TeachingPlanItem) => void;
}) {
  const { t } = useI18n();
  const confirm = useConfirm();
  const applied = !!plan;

  // Chủ đề không có mã ổn định → không xem trước khi nhấc (chỉ đọc vị trí qua aria-live);
  // sau khi thả, đưa tiêu điểm về nút kéo của chủ đề ở vị trí mới
  const focusModule = useRef<number | null>(null);
  const reorder = useKeyboardReorder({
    items: modules,
    getId: (m) => String(modules.indexOf(m)),
    getLabel: (m) => m.title.trim() || t("teachingPlan.defaultModuleTitle", { index: modules.indexOf(m) + 1 }),
    onReorder: (from, to) => {
      focusModule.current = to;
      onMove(from, undefined, to);
    },
    disabled: applied || locked,
  });
  useEffect(() => {
    const target = focusModule.current;
    if (target === null) return;
    focusModule.current = null;
    document.querySelector<HTMLElement>(`[data-module-handle="${target}"]`)?.focus();
  }, [modules]);

  async function deleteModule(mi: number) {
    const m = modules[mi];
    if (
      m.items.length &&
      !(await confirm({
        title: t("teachingPlan.deleteModuleTitle"),
        message: t("teachingPlan.deleteModuleMsg", {
          title: m.title || t("teachingPlan.defaultModuleTitle", { index: mi + 1 }),
          count: m.items.length,
        }),
        tone: "warning",
      }))
    )
      return;
    onDelete(mi);
  }

  async function deleteItem(mi: number, item: TeachingPlanItem) {
    if (
      planItemHasWork(item, stagedCount(item.clientKey)) &&
      !(await confirm({
        title: t("teachingPlan.deleteItemTitle"),
        message: t("teachingPlan.deleteItemMsg", { title: item.title || t("teachingPlan.untitledItem") }),
        tone: "warning",
      }))
    )
      return;
    onDeleteItem(mi, item);
  }

  return (
    <>
      {!applied && (
        <>
          <p id={reorder.instructionsId} className="sr-only">
            {reorder.instructions}
          </p>
          <div aria-live="assertive" className="sr-only">
            {reorder.announcement}
          </div>
        </>
      )}
      {modules.map((m, mi) => (
        <PlanModuleCard
          key={mi}
          module={m}
          index={mi}
          moduleCount={modules.length}
          plan={plan}
          courseHref={courseHref}
          locked={locked}
          addDisabled={addDisabled}
          dragRef={dragRef}
          handleProps={applied ? {} : { ...reorder.itemProps(m, mi), "data-module-handle": mi }}
          onMove={onMove}
          onRename={(title) => onRename(mi, title)}
          onDelete={() => void deleteModule(mi)}
          onAddItem={(kind) => onAddItem(mi, kind)}
          onEditItem={onEditItem}
          onDeleteItem={(item) => void deleteItem(mi, item)}
        />
      ))}
    </>
  );
}
