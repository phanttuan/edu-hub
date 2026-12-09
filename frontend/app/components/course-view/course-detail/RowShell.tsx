"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Circle, EyeOff, GripVertical } from "lucide-react";
import type { SubmissionStateTone } from "@/lib/assignment-utils";
import { cn } from "@/components/ui";
import { SUBMISSION_BADGE } from "./module-items";
import { useNativeDrag, type NativeDragHandlers } from "./useNativeDrag";

/** Thuộc tính tay nắm sắp xếp bằng bàn phím (kết quả `useKeyboardReorder().itemProps`) */
export interface ReorderHandleProps {
  tabIndex?: number;
  "aria-roledescription"?: string;
  "aria-describedby"?: string;
  "aria-pressed"?: boolean;
  "data-lifted"?: string;
  onKeyDown: (e: KeyboardEvent<HTMLElement>) => void;
}

/**
 * Tay nắm kéo thả: kéo bằng chuột (khối cha `draggable`), hoặc Tab tới rồi Space nhấc → ↑ ↓ → Space / Enter thả (NC-C8).
 */
export function ReorderHandle({
  label,
  title,
  handleProps,
  large = false,
}: {
  label: string;
  title: string;
  handleProps: ReorderHandleProps;
  large?: boolean;
}) {
  const lifted = handleProps["data-lifted"] === "true";
  return (
    <button
      type="button"
      {...handleProps}
      aria-label={label}
      title={title}
      className={cn(
        "grid shrink-0 cursor-grab place-items-center rounded-md text-slate-400 transition hover:text-slate-600",
        "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand/20",
        large ? "mt-0.5 h-6 w-6" : "mt-2 h-5 w-5",
        lifted && "bg-brand-soft text-brand ring-2 ring-brand",
      )}
    >
      <GripVertical className={large ? "h-5 w-5" : "h-4 w-4"} aria-hidden />
    </button>
  );
}

/** Khung một dòng trong chủ đề (học liệu / bài tập / đề): nhận thả, kéo được khi bật chỉnh sửa */
export function RowShell({
  draggable,
  hidden,
  drag,
  lifted = false,
  children,
}: {
  draggable: boolean;
  hidden: boolean;
  drag: NativeDragHandlers;
  lifted?: boolean;
  children: ReactNode;
}) {
  const ref = useNativeDrag<HTMLDivElement>(drag);
  return (
    <div
      ref={ref}
      draggable={draggable}
      className={cn(
        "group flex items-start gap-2.5 rounded-lg px-3 py-3.5 transition hover:bg-slate-50/80 sm:gap-3 sm:px-4",
        // Mục ẩn / nháp: nền nhạt + viền nét đứt (outline, không đổi kích thước) thay cho làm mờ chữ — chữ giữ tương phản ≥ 4.5:1 (NC-C8)
        hidden && "bg-slate-50/60 outline-1 -outline-offset-1 outline-dashed outline-slate-300",
        lifted && "bg-brand-soft/60 ring-2 ring-brand/40",
      )}
    >
      {children}
    </div>
  );
}

/** Nhãn "Ẩn với học viên" / "Bản nháp" cho giáo viên */
export function HiddenPill({ label }: { label: string }) {
  return (
    // Điện thoại: chỉ hiện biểu tượng (chữ vẫn có cho trình đọc màn hình + tooltip) để tiêu đề bên cạnh không bị ép
    // thành cột hẹp mỗi dòng một chữ; từ sm trở lên hiện đủ chữ
    <span
      title={label}
      className="inline-flex shrink-0 select-none items-center gap-1.5 rounded-full border border-slate-200 bg-slate-100 p-1.5 text-[11.5px] font-semibold text-slate-600 sm:px-2.5 sm:py-1"
    >
      <EyeOff className="h-3.5 w-3.5" aria-hidden />
      <span className="sr-only sm:not-sr-only">{label}</span>
    </span>
  );
}

/** Trạng thái nộp bài / làm đề của học viên */
export function StatePill({ tone, label }: { tone: SubmissionStateTone; label: string }) {
  const Icon = tone === "success" ? CheckCircle2 : tone === "warning" || tone === "danger" ? AlertTriangle : Circle;
  return (
    <span className={`inline-flex select-none items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-semibold ${SUBMISSION_BADGE[tone]}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {label}
    </span>
  );
}

/**
 * Dòng thông tin phụ dưới tiêu đề (hạn nộp · điểm · số câu…): mỗi mục mang dấu "·" trong ô đệm bên trái,
 * ô đệm của mục đứng đầu mỗi dòng rơi vào vùng bị cắt → khi xuống dòng không còn dấu chấm trơ trọi ở cuối / đầu dòng.
 */
export function MetaLine({ children }: { children: ReactNode }) {
  return (
    <div className="mt-0.5 overflow-hidden">
      <div className="-ml-5 flex flex-wrap items-center gap-y-1 text-[12px] text-slate-600">{children}</div>
    </div>
  );
}

export function MetaItem({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center", className)}>
      <span aria-hidden className="w-5 shrink-0 text-center text-slate-400">
        ·
      </span>
      {children}
    </span>
  );
}

/** Nhãn nhỏ xám (Đã đóng, số bài nộp…) */
export function MetaChip({ children, title }: { children: ReactNode; title?: string }) {
  return (
    <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600" title={title}>
      {children}
    </span>
  );
}
