"use client";

import AppShell, { type AppShellProps } from "@/app/components/common/AppShell";

/**
 * @deprecated NC-C1 / NC-C6: khung khu giáo viên nằm ở `app/teacher/layout.tsx` (RoleShellLayout).
 * Trang mới dùng `useShellPage({...})`; lớp bọc này chỉ khai báo cấu hình, không vẽ khung lần hai.
 */
export default function TeacherShell(props: AppShellProps) {
  return <AppShell area="teacher" {...props} />;
}

/** Toast kiểu cũ — lớp bọc mỏng gọi `toast` dùng chung (components/ui/Toast) */
export { Toast } from "@/app/components/common/LegacyToast";
