import { Loader2 } from "lucide-react";
import { cn } from "./cn";

const SIZE = { sm: "h-4 w-4", md: "h-5 w-5", lg: "h-7 w-7" } as const;

/**
 * Vòng quay chờ. Mặc định chỉ để trang trí (aria-hidden); truyền `label` khi vòng quay là thông tin duy nhất
 * cho biết đang tải (vd. giữa khung trống) → có role="status" cho trình đọc màn hình.
 */
export function Spinner({ size = "md", label, className }: { size?: keyof typeof SIZE; label?: string; className?: string }) {
  const icon = <Loader2 className={cn("animate-spin text-brand", SIZE[size], className)} aria-hidden />;
  if (!label) return icon;
  return (
    <span role="status" className="inline-flex items-center gap-2">
      {icon}
      <span className="sr-only">{label}</span>
    </span>
  );
}
