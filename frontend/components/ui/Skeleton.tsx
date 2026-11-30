import { cn } from "./cn";

/**
 * Khối xương chờ tải (class `.skeleton` trong globals.css — tự tắt hiệu ứng khi người dùng chọn giảm chuyển động).
 * Chỉ để trang trí: vùng chứa nên có `role="status"` + nhãn "Đang tải…" (xem `SkeletonList`).
 */
export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden className={cn("skeleton", className)} />;
}

/** Danh sách các dòng xương kèm nhãn cho trình đọc màn hình */
export function SkeletonList({ rows = 4, label, rowClassName = "h-14" }: { rows?: number; label: string; rowClassName?: string }) {
  return (
    <div role="status" aria-label={label} className="space-y-3">
      {Array.from({ length: rows }).map((_, i) => (
        <Skeleton key={i} className={cn("w-full rounded-xl", rowClassName)} />
      ))}
      <span className="sr-only">{label}</span>
    </div>
  );
}
