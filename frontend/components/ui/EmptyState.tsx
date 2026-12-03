import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Inbox } from "lucide-react";
import { cn } from "./cn";

/**
 * Trạng thái trống dùng chung (NC-C2): biểu tượng + tiêu đề + mô tả + nút hành động (tùy chọn).
 *
 *   <EmptyState title="Chưa có bài nộp" description="Học viên chưa nộp bài nào." action={<Button>…</Button>} />
 */
export function EmptyState({
  title,
  description,
  icon: Icon = Inbox,
  action,
  compact = false,
  className,
}: {
  title: ReactNode;
  description?: ReactNode;
  icon?: LucideIcon;
  action?: ReactNode;
  /** Bản gọn để đặt trong thẻ / bảng nhỏ */
  compact?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center text-center", compact ? "px-4 py-8" : "px-6 py-14", className)}>
      <span className={cn("grid place-items-center rounded-full bg-slate-100 text-slate-500", compact ? "h-10 w-10" : "h-14 w-14")}>
        <Icon className={compact ? "h-5 w-5" : "h-7 w-7"} aria-hidden />
      </span>
      <p className={cn("mt-3 font-bold text-slate-800", compact ? "text-[14px]" : "text-[16px]")}>{title}</p>
      {description && <p className="mt-1 max-w-[420px] text-balance text-[13.5px] leading-relaxed text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}
