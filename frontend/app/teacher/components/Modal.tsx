"use client";

import type { ReactNode } from "react";
import { Dialog, type DialogProps } from "@/components/ui";

type DialogSize = NonNullable<DialogProps["size"]>;

/** Quy `max-w-[Npx]` cũ về cỡ chuẩn gần nhất của Dialog (sm 420 · md 560 · lg 760 · xl 1040) */
function sizeOf(widthClass: string): DialogSize {
  const px = Number(/max-w-\[(\d+)px\]/.exec(widthClass)?.[1] ?? 520);
  if (px <= 440) return "sm";
  if (px <= 600) return "md";
  if (px <= 800) return "lg";
  return "xl";
}

/**
 * Hộp thoại cũ của khu giáo viên — nay chỉ là lớp bọc mỏng quanh `Dialog` dùng chung (NC-C2), giữ nguyên chữ ký
 * để các nơi đang dùng (bài tập, đề kiểm tra, ngân hàng câu hỏi…) không phải sửa. Mã mới dùng thẳng `Dialog`.
 * `Dialog` lo phần trợ năng: giữ tiêu điểm, Esc / nền mờ để đóng, trả tiêu điểm về nút đã mở, portal.
 */
export default function Modal({
  open,
  onClose,
  title,
  children,
  widthClass = "max-w-[520px]",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  widthClass?: string;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title} size={sizeOf(widthClass)}>
      {children}
    </Dialog>
  );
}
