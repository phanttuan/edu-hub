"use client";

import { useEffect, useRef, type HTMLAttributes, type RefObject } from "react";
import { GripVertical, Plus, Trash2 } from "lucide-react";
import { useKeyboardReorder } from "@/lib/use-keyboard-reorder";
import type { TeachingPlanDto, TeachingPlanItem, TeachingPlanModule } from "@/lib/types/teaching-plan";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/components/ui";
import { MAX_ITEMS_PER_MODULE } from "./plan-model";
import PlanItemRow, { type PlanDragSource } from "./PlanItemRow";
import { RequiredMark, planButton, planControl, planKinds } from "./plan-ui";

const KIND_ORDER: TeachingPlanItem["kind"][] = ["LESSON", "ASSIGNMENT", "QUIZ"];

/** Một chủ đề của bản đề xuất (sửa được) hoặc của kế hoạch đã áp dụng (chỉ xem) */
export default function PlanModuleCard({
  module: m,
  index: mi,
  moduleCount,
  plan,
  courseHref,
  locked,
  addDisabled,
  dragRef,
  handleProps,
  onMove,
  onRename,
  onDelete,
  onAddItem,
  onEditItem,
  onDeleteItem,
}: {
  module: TeachingPlanModule;
  index: number;
  moduleCount: number;
  plan: TeachingPlanDto | null | undefined;
  courseHref: string;
  locked: boolean;
  /** Đã đủ 200 mục toàn khóa */
  addDisabled: boolean;
  dragRef: RefObject<PlanDragSource>;
  /** Thuộc tính sắp xếp chủ đề bằng bàn phím (gắn lên nút "Kéo chủ đề") */
  handleProps: HTMLAttributes<HTMLButtonElement> & { "data-module-handle"?: number };
  onMove: (from: number, item: number | undefined, to: number, index?: number) => void;
  onRename: (title: string) => void;
  onDelete: () => void;
  onAddItem: (kind: TeachingPlanItem["kind"]) => void;
  onEditItem: (clientKey: string) => void;
  onDeleteItem: (item: TeachingPlanItem) => void;
}) {
  const { t } = useI18n();
  const kinds = planKinds(t);
  const applied = !!plan;

  // NC-C8: đổi thứ tự mục trong chủ đề bằng bàn phím (bổ sung cho kéo thả bằng chuột)
  const reorder = useKeyboardReorder({
    items: m.items,
    getId: (item) => item.clientKey,
    getLabel: (item) => item.title.trim() || t("teachingPlan.untitledItem"),
    onReorder: (from, to) => onMove(mi, from, mi, to),
    disabled: applied || locked,
  });

  // Thả một chủ đề / mục vào thẻ chủ đề này. Gắn bằng addEventListener: thẻ là vùng thả, không phải phần tử tương tác
  const zone = useRef<HTMLFieldSetElement>(null);
  const dropRef = useRef<() => void>(() => {});
  useEffect(() => {
    dropRef.current = () => {
      const from = dragRef.current;
      dragRef.current = null;
      if (!applied && from) onMove(from.module, from.item, mi);
    };
  });
  useEffect(() => {
    const el = zone.current;
    if (!el) return;
    const over = (e: DragEvent) => e.preventDefault();
    const drop = (e: DragEvent) => {
      e.preventDefault();
      dropRef.current();
    };
    el.addEventListener("dragover", over);
    el.addEventListener("drop", drop);
    return () => {
      el.removeEventListener("dragover", over);
      el.removeEventListener("drop", drop);
    };
  }, []);

  const appliedModule = plan?.mappings.find((v) => v.kind === "MODULE" && v.moduleIndex === mi + 1);

  return (
    <fieldset
      ref={zone}
      disabled={!applied && locked}
      className="min-w-0 space-y-4 rounded-2xl border border-line bg-white p-5 shadow-sm data-[lifted=true]:ring-2 data-[lifted=true]:ring-brand/40"
      data-lifted={handleProps["aria-pressed"] === true ? "true" : undefined}
    >
      <legend className="rounded-xl border border-brand/15 bg-brand-soft px-3 py-1.5 text-sm font-bold text-brand">
        {t("teachingPlan.defaultModuleTitle", { index: mi + 1 })}
      </legend>
      {applied ? (
        <h3 className="font-bold">
          {m.title}
          {appliedModule?.exists === false ? t("teachingPlan.deletedSuffix") : ""}
        </h3>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className={cn(planButton, "cursor-grab")}
              draggable={!locked}
              onDragStart={() => {
                dragRef.current = { module: mi };
              }}
              {...handleProps}
            >
              <GripVertical className="h-4 w-4" aria-hidden />
              {t("teachingPlan.dragModuleBtn")}
            </button>
            <button type="button" className={planButton} disabled={mi === 0 || locked} onClick={() => onMove(mi, undefined, mi - 1)}>
              {t("teachingPlan.moveUpBtn")}
            </button>
            <button
              type="button"
              className={planButton}
              disabled={mi === moduleCount - 1 || locked}
              onClick={() => onMove(mi, undefined, mi + 1)}
            >
              {t("teachingPlan.moveDownBtn")}
            </button>
            <button type="button" className={planButton} disabled={moduleCount <= 1 || locked} onClick={onDelete}>
              <Trash2 className="h-4 w-4" aria-hidden />
              {t("teachingPlan.deleteModuleBtn")}
            </button>
          </div>
          <label className="block text-sm font-medium">
            {t("teachingPlan.moduleTitleField")}
            <RequiredMark />
            <input
              className={planControl}
              required
              maxLength={255}
              value={m.title}
              onChange={(e) => onRename(e.target.value)}
            />
          </label>
          <p id={reorder.instructionsId} className="sr-only">
            {reorder.instructions}
          </p>
          <div aria-live="assertive" className="sr-only">
            {reorder.announcement}
          </div>
        </>
      )}
      <div className="overflow-x-auto rounded-xl border border-slate-100">
        <table className="w-full text-left text-sm max-md:block md:min-w-[680px]">
          <thead className="bg-slate-50 text-xs uppercase text-muted max-md:hidden">
            <tr>
              <th className="p-3 text-center">{t("teachingPlan.colKind")}</th>
              <th className="p-3">{t("teachingPlan.colContent")}</th>
              <th className="p-3 text-center">{t("teachingPlan.colStatusSchedule")}</th>
              {!applied && <th className="p-3 text-center">{t("teachingPlan.colActions")}</th>}
            </tr>
          </thead>
          <tbody className="max-md:block">
            {reorder.preview(m.items).map((item, ii, list) => (
              <PlanItemRow
                key={item.clientKey}
                item={item}
                moduleIndex={mi}
                itemIndex={ii}
                itemCount={list.length}
                moduleCount={moduleCount}
                applied={applied}
                mapping={plan?.mappings.find((v) => v.clientKey === item.clientKey && v.kind === item.kind)}
                courseHref={courseHref}
                locked={locked}
                dragRef={dragRef}
                handleProps={applied ? {} : reorder.itemProps(item, ii)}
                onMove={onMove}
                onEdit={() => onEditItem(item.clientKey)}
                onDelete={() => onDeleteItem(item)}
              />
            ))}
          </tbody>
        </table>
      </div>
      {!applied && (
        <div className="flex flex-wrap gap-2">
          {KIND_ORDER.map((kind) => (
            <button
              key={kind}
              type="button"
              className={planButton}
              disabled={m.items.length >= MAX_ITEMS_PER_MODULE || addDisabled}
              onClick={() => onAddItem(kind)}
            >
              <Plus className="h-4 w-4" aria-hidden />
              {kinds[kind]}
            </button>
          ))}
        </div>
      )}
    </fieldset>
  );
}
