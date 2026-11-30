"use client";

import { useEffect } from "react";
import { toast } from "./Toast";

const ERROR_HINT = /lỗi|không thể|không được|thất bại|chưa|vui lòng|error|failed|cannot|could not|invalid|unable|please/i;

/**
 * Toast kiểu cũ `<Toast message={…} />` — giữ để các trang hiện có không phải sửa ngay, nhưng KHÔNG còn tự vẽ:
 * chuyển sang cơ chế thông báo nổi chung của ứng dụng (`toast` trong common/Toast, CS-57 "một cơ chế toast").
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
