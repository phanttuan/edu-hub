"use client";

import AppShell, { type AppShellProps } from "@/app/components/common/AppShell";

/**
 * Khung cho mọi trang /teacher/* — dùng chung AppShell với khu học viên (CS-57).
 * Ô tìm kiếm chỉ hiện khi trang truyền `onSearchChange` (CS-54).
 */
export default function TeacherShell(props: AppShellProps) {
  return <AppShell area="teacher" {...props} />;
}

/** Toast kiểu cũ — chuyển sang cơ chế thông báo nổi chung (xem AppShell) */
export { Toast } from "@/app/components/common/LegacyToast";
