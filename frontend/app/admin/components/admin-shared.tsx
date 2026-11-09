import type { AdminUser } from "@/lib/types/admin";
import type { BackendCourseStatus } from "@/lib/types/course";

export const roleLabels = {
  ADMIN: "Quản trị viên",
  TEACHER: "Giảng viên",
  STUDENT: "Sinh viên",
};
export const userStatusLabels = { ACTIVE: "Hoạt động", LOCKED: "Bị khóa" };
export const courseStatusLabels = {
  ACTIVE: "Đang hoạt động",
  CLOSED: "Đã đóng",
  ARCHIVED: "Đã lưu trữ",
};
export function RoleBadge({ role }: { role: AdminUser["role"] }) {
  return (
    <span className="rounded-md bg-blue-50 px-2.5 py-1 text-xs text-blue-700">
      {roleLabels[role]}
    </span>
  );
}
export function StatusBadge({ status }: { status: AdminUser["status"] }) {
  return (
    <span
      className={`rounded-md px-2.5 py-1 text-xs ${status === "ACTIVE" ? "bg-green-50 text-green-700" : "bg-red-50 text-red-700"}`}
    >
      {userStatusLabels[status]}
    </span>
  );
}
export function ClassStatusBadge({ status }: { status: BackendCourseStatus }) {
  return (
    <span
      className={`rounded-md px-2.5 py-1 text-xs ${status === "ACTIVE" ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-700"}`}
    >
      {courseStatusLabels[status]}
    </span>
  );
}
export const adminInputClass =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:opacity-50";
export const adminButtonClass =
  "rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm hover:bg-slate-50 disabled:opacity-50";
