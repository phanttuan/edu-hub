"use client";

import type { HTMLAttributes, RefObject } from "react";
import Link from "next/link";
import { Clock3, GripVertical } from "lucide-react";
import { LESSON_TYPE_META } from "@/lib/lesson-types";
import { localPlanTime, planItemIssue } from "@/lib/teaching-plan-utils";
import type { TeachingPlanItem, TeachingPlanMapping } from "@/lib/types/teaching-plan";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/components/ui";
import { planItemHref } from "./plan-model";
import { planButton, planControl, planKinds } from "./plan-ui";

/** Vị trí đang kéo bằng chuột: chủ đề, và mục (nếu kéo một mục) */
export type PlanDragSource = { module: number; item?: number } | null;

const KIND_TONE: Record<TeachingPlanItem["kind"], string> = {
  LESSON: "bg-sky-50 text-sky-700",
  ASSIGNMENT: "bg-pink-50 text-pink-700",
  QUIZ: "bg-violet-50 text-violet-700",
};

/** Một dòng (mục) trong bảng của một chủ đề */
export default function PlanItemRow({
  item,
  moduleIndex,
  itemIndex,
  itemCount,
  moduleCount,
  applied,
  mapping,
  courseHref,
  locked,
  dragRef,
  handleProps,
  onMove,
  onEdit,
  onDelete,
}: {
  item: TeachingPlanItem;
  moduleIndex: number;
  itemIndex: number;
  itemCount: number;
  moduleCount: number;
  applied: boolean;
  mapping?: TeachingPlanMapping;
  courseHref: string;
  locked: boolean;
  dragRef: RefObject<PlanDragSource>;
  /** Thuộc tính sắp xếp bằng bàn phím (NC-C8) gắn lên nút kéo */
  handleProps: HTMLAttributes<HTMLButtonElement>;
  onMove: (from: number, item: number | undefined, to: number, index?: number) => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { t } = useI18n();
  const kinds = planKinds(t);
  const mi = moduleIndex;
  const ii = itemIndex;
  const issue = applied ? "" : planItemIssue(item);
  const openTime = localPlanTime(item.openAt).replace("T", " ");
  const dueTime = localPlanTime(item.dueAt).replace("T", " ");
  const published = item.status === "PUBLISHED";

  return (
    <tr
      className="border-t border-slate-100 align-top max-md:block max-md:space-y-2 max-md:p-3 max-md:first:border-t-0 data-[lifted=true]:bg-brand-soft"
      data-lifted={handleProps["aria-pressed"] === true ? "true" : undefined}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (dragRef.current?.item === undefined) return;
        e.preventDefault();
        e.stopPropagation();
        const from = dragRef.current;
        dragRef.current = null;
        if (!applied && from) onMove(from.module, from.item, mi, ii);
      }}
    >
      <td className="p-3 max-md:block max-md:p-0 md:text-center">
        <span className={cn("inline-flex rounded-lg px-2 py-1 text-xs font-semibold", KIND_TONE[item.kind])}>
          {item.kind === "LESSON" ? LESSON_TYPE_META[item.lessonType ?? "PAGE"].label : kinds[item.kind]}
        </span>
      </td>
      <td className="max-w-md space-y-2 p-3 max-md:block max-md:max-w-none max-md:p-0">
        <p className={item.title.trim() ? "font-semibold" : "font-medium text-amber-800"}>
          {item.title || t("teachingPlan.untitledItem")}
        </p>
        {issue && !!item.title.trim() && (
          <p className="flex w-fit items-center gap-1.5 rounded-lg bg-warning-soft px-2.5 py-1 text-xs font-medium text-amber-900">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-warning" />
            {issue}
          </p>
        )}
        <p className="whitespace-pre-wrap text-muted">{item.summary}</p>
        {applied ? (
          mapping?.exists === false ? (
            <p className="text-amber-700">{t("teachingPlan.contentDeleted")}</p>
          ) : (
            mapping && (
              <Link className="text-brand underline" href={planItemHref(courseHref, item.kind, mapping.id)}>
                {t("teachingPlan.openCurrentItem")}
              </Link>
            )
          )
        ) : (
          <button type="button" className={planButton} onClick={onEdit}>
            {t("teachingPlan.editBtn")}
          </button>
        )}
      </td>
      <td className="space-y-2 p-3 max-md:block max-md:p-0 md:text-center">
        <span
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold",
            published ? "bg-success-soft text-emerald-800" : "bg-slate-100 text-slate-700",
          )}
        >
          <span aria-hidden="true" className={cn("size-1.5 rounded-full", published ? "bg-success" : "bg-slate-400")} />
          {published
            ? applied
              ? t("teachingPlan.statusPublished")
              : t("teachingPlan.statusWillPublish")
            : t("teachingPlan.statusDraft")}
        </span>
        {item.kind !== "LESSON" &&
          (!openTime && !dueTime ? (
            <p
              className={cn(
                "flex w-fit items-start gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium md:mx-auto",
                applied ? "bg-slate-50 text-slate-600" : "bg-warning-soft text-amber-900",
              )}
            >
              <Clock3 aria-hidden="true" className="size-3.5 shrink-0" />
              {t("teachingPlan.unscheduled")}
            </p>
          ) : (
            <dl className="grid w-fit grid-cols-[auto_1fr] gap-x-2 gap-y-1 rounded-lg bg-slate-50 px-2.5 py-1.5 text-left text-xs tabular-nums md:mx-auto">
              <dt className="text-slate-600">{t("teachingPlan.openShort")}</dt>
              <dd className={openTime || applied ? "text-slate-700" : "font-medium text-amber-800"}>
                {openTime || t("teachingPlan.unsetShort")}
              </dd>
              <dt className="text-slate-600">{t("teachingPlan.dueShort")}</dt>
              <dd className={dueTime || applied ? "text-slate-700" : "font-medium text-amber-800"}>
                {dueTime || t("teachingPlan.unsetShort")}
              </dd>
            </dl>
          ))}
      </td>
      {!applied && (
        <td className="space-y-2 p-3 max-md:block max-md:p-0 md:text-center">
          <div className="flex gap-1 md:justify-center">
            <button
              type="button"
              aria-label={t("teachingPlan.moveItemUpAria", { title: item.title })}
              className={planButton}
              disabled={ii === 0 || locked}
              onClick={() => onMove(mi, ii, mi, ii - 1)}
            >
              <span aria-hidden>↑</span>
            </button>
            <button
              type="button"
              aria-label={t("teachingPlan.moveItemDownAria", { title: item.title })}
              className={planButton}
              disabled={ii === itemCount - 1 || locked}
              onClick={() => onMove(mi, ii, mi, ii + 1)}
            >
              <span aria-hidden>↓</span>
            </button>
            <button
              type="button"
              aria-label={t("teachingPlan.dragItemAria", { title: item.title || t("teachingPlan.untitledItem") })}
              className={cn(planButton, "cursor-grab")}
              draggable={!locked}
              onDragStart={(e) => {
                e.stopPropagation();
                dragRef.current = { module: mi, item: ii };
              }}
              {...handleProps}
            >
              <GripVertical className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <label className="block text-left text-xs">
            {t("teachingPlan.moveModuleLabel")}
            <select className={planControl} value={mi} onChange={(e) => onMove(mi, ii, Number(e.target.value))}>
              {Array.from({ length: moduleCount }, (_, i) => (
                <option key={i} value={i}>
                  {t("teachingPlan.defaultModuleTitle", { index: i + 1 })}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className={planButton} disabled={locked} onClick={onDelete}>
            {t("teachingPlan.deleteItemBtn")}
          </button>
        </td>
      )}
    </tr>
  );
}
