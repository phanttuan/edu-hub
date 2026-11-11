import { AlertCircle } from "lucide-react";

/**
 * Lỗi của một ô nhập, đặt cùng hàng với nhãn (bên phải) thay vì chèn thêm một dòng dưới ô:
 * lỗi hiện / ẩn không làm form đổi chiều cao, và các ô vẫn giữ nguyên khoảng cách thoáng.
 * Câu lỗi nên ngắn; dài quá thì cắt bằng "…" (rê chuột để xem đủ).
 */
export default function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <span
      role="alert"
      title={message}
      className="flex min-w-0 items-center gap-1 text-xs font-medium text-rose-600 animate-fadeIn"
    >
      <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-500" aria-hidden />
      <span className="truncate">{message}</span>
    </span>
  );
}
