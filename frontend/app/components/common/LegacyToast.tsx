"use client";

import { useEffect } from "react";
import { toast } from "@/components/ui/Toast";

const ERROR_HINT = /lỗi|không thể|không được|thất bại|chưa|vui lòng|error|failed|cannot|could not|invalid|unable|please/i;

/**
 * @deprecated Toast kiểu cũ `<Toast message={…} />` — lớp bọc mỏng gọi API thống nhất `toast` (components/ui/Toast, NC-C2).
 * Không tự vẽ gì; đoán loại thông báo theo nội dung. Mã mới gọi thẳng `toast.success(...)` / `toast.error(...)`.
 */
export function Toast({ message }: { message: string }) {
  useEffect(() => {
    const text = message?.trim();
    if (!text) return;
    if (ERROR_HINT.test(text)) toast.error(text);
    else toast.success(text);
  }, [message]);
  return null;
}
