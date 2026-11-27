"use client";

import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  Filter,
  LoaderCircle,
  RotateCcw,
  ScrollText,
} from "lucide-react";
import AdminShell from "../components/AdminShell";
import AdminSelect from "../components/AdminSelect";
import AdminDrawer from "../components/AdminDrawer";
import {
  AdminPageHeader,
  adminButtonClass,
  adminInputClass,
  courseStatusLabels,
  userStatusLabels,
} from "../components/admin-shared";
import { fetchAuditLogs } from "@/lib/api/admin-api";
import type { AdminAuditLog, AdminPage } from "@/lib/types/admin";

/** Nhãn các mã hành động — khớp AuditAction ở backend (common/audit/audit-log.service.ts) (CS-47) */
const actionLabels: Record<string, string> = {
  LOGIN_SUCCEEDED: "Đăng nhập thành công",
  LOGIN_FAILED: "Đăng nhập thất bại",
  LOGIN_LOCKED_OUT: "Tạm khóa đăng nhập (sai nhiều lần)",
  LOGOUT: "Đăng xuất",
  LOGOUT_ALL: "Đăng xuất mọi thiết bị",
  PASSWORD_CHANGED: "Đổi mật khẩu",
  PASSWORD_RESET: "Đặt lại mật khẩu (quên mật khẩu)",
  REFRESH_TOKEN_REUSED: "Phát hiện phiên bị dùng lại",
  USER_STATUS_CHANGED: "Đổi trạng thái tài khoản",
  USER_ROLE_CHANGED: "Đổi vai trò",
  USER_INVITED: "Mời / tạo người dùng",
  USER_FORCE_LOGOUT: "Buộc đăng xuất",
  USER_FORCE_PASSWORD_RESET: "Buộc đặt lại mật khẩu",
  COURSE_STATUS_CHANGED: "Đổi trạng thái khóa học",
  COURSE_DELETED: "Xóa khóa học",
  COURSE_CODE_REGENERATED: "Đổi mã khóa học",
  ENROLLMENT_REMOVED: "Gỡ học viên khỏi khóa học",
  ENROLLMENT_RESTORED: "Khôi phục học viên",
  ENROLLMENT_LEFT: "Học viên rời khóa học",
  MODULE_DELETED: "Xóa chủ đề",
  CONTENT_VISIBILITY_CHANGED: "Đổi trạng thái hiển thị nội dung",
  LESSON_DELETED: "Xóa học liệu",
  ASSIGNMENT_DELETED: "Xóa bài tập",
  ASSIGNMENT_REOPENED: "Mở lại bài tập",
  QUIZ_DELETED: "Xóa đề kiểm tra",
  QUIZ_UNPUBLISHED: "Gỡ công bố đề kiểm tra",
  QUIZ_REGRADED: "Chấm lại đề kiểm tra",
  QUIZ_ATTEMPT_DELETED: "Xóa lượt làm bài",
  OVERRIDE_CHANGED: "Đổi ngoại lệ học viên",
  GRADE_DELETED: "Xóa điểm",
  GRADES_RELEASED: "Công bố điểm",
  GRADE_RESCALED: "Quy đổi thang điểm",
  ANNOUNCEMENT_CANCELLED: "Hủy thông báo",
};
const entityLabels: Record<string, string> = {
  User: "Tài khoản",
  Course: "Khóa học",
  Enrollment: "Ghi danh",
  Module: "Chủ đề",
  Lesson: "Học liệu",
  Assignment: "Bài tập",
  Quiz: "Đề kiểm tra",
  QuizAttempt: "Lượt làm bài",
  Grade: "Điểm",
  GradeItem: "Cột điểm",
  Announcement: "Thông báo",
};
const roleLabels: Record<string, string> = {
  ADMIN: "Quản trị viên",
  TEACHER: "Giáo viên",
  STUDENT: "Học viên",
};
type Filters = {
  search: string;
  action: string;
  entityType: string;
  entityId: string;
  actorId: string;
  from: string;
  to: string;
  limit: number;
};
const emptyFilters: Filters = {
  search: "",
  action: "",
  entityType: "",
  entityId: "",
  actorId: "",
  from: "",
  to: "",
  limit: 20,
};

/** Tên trình duyệt / hệ điều hành ngắn gọn từ User-Agent */
function describeUserAgent(ua: string | null): string {
  if (!ua) return "—";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Firefox\//.test(ua)
          ? "Firefox"
          : /Safari\//.test(ua)
            ? "Safari"
            : "Khác";
  const os = /Windows/.test(ua)
    ? "Windows"
    : /Android/.test(ua)
      ? "Android"
      : /iPhone|iPad/.test(ua)
        ? "iOS"
        : /Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${browser} · ${os}` : browser;
}
function textField(data: unknown, key: string) {
  if (!data || typeof data !== "object" || Array.isArray(data)) return null;
  const value = (data as Record<string, unknown>)[key];
  return typeof value === "string" ? value : null;
}
function statusLabel(entry: AdminAuditLog, data: unknown) {
  const status = textField(data, "status");
  if (!status) return "—";
  const labels: Record<string, string> =
    entry.entityType === "User"
      ? userStatusLabels
      : entry.entityType === "Course"
        ? courseStatusLabels
        : {};
  return labels[status] ?? status;
}
function dateBound(date: string, end: boolean) {
  return date
    ? new Date(`${date}T${end ? "23:59:59.999" : "00:00:00.000"}`).toISOString()
    : undefined;
}
function AuditDetails({ entry }: { entry: AdminAuditLog }) {
  const hasStatus = textField(entry.beforeData, "status") || textField(entry.afterData, "status");
  const fromRole = textField(entry.beforeData, "role");
  const toRole = textField(entry.afterData, "role");
  const reason = textField(entry.afterData, "reason");
  const email = textField(entry.afterData, "email");
  const method = textField(entry.afterData, "method");
  return (
    <>
      {hasStatus && (
        <p className="font-medium text-slate-700">
          Trạng thái: {statusLabel(entry, entry.beforeData)}{" "}
          <span className="mx-1 text-indigo-400">→</span>{" "}
          {statusLabel(entry, entry.afterData)}
        </p>
      )}
      {toRole && (
        <p className="font-medium text-slate-700">
          Vai trò: {fromRole ? `${roleLabels[fromRole] ?? fromRole} → ` : ""}
          {roleLabels[toRole] ?? toRole}
        </p>
      )}
      {email && <p className="text-sm text-slate-600">Email: {email}</p>}
      {method && (
        <p className="text-sm text-slate-600">
          Cách đăng nhập: {method === "GOOGLE" ? "Google" : method === "PASSWORD" ? "Mật khẩu" : method}
        </p>
      )}
      {reason && (
        <p className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-500">Lý do: {reason}</p>
      )}
      {!hasStatus && !toRole && !email && !method && !reason && (
        <p className="text-sm text-slate-400">Không có chi tiết bổ sung</p>
      )}
    </>
  );
}
export default function AuditLogsPage() {
  return (
    <AdminShell activeId="audit-logs">
      <AuditLogs />
    </AdminShell>
  );
}
function AuditLogs() {
  const [draft, setDraft] = useState<Filters>(emptyFilters);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<AdminPage<AdminAuditLog> | null>(null);
  const [error, setError] = useState("");
  const [filterError, setFilterError] = useState("");
  const [selected, setSelected] = useState<AdminAuditLog | null>(null);
  useEffect(() => {
    let active = true;
    fetchAuditLogs({
      ...filters,
      search: filters.search.trim(),
      entityId: filters.entityId.trim(),
      actorId: filters.actorId.trim(),
      from: dateBound(filters.from, false),
      to: dateBound(filters.to, true),
      page,
    })
      .then((data) => {
        if (active) setResult(data);
      })
      .catch((e) => {
        if (active) {
          setSelected(null);
          setError(e instanceof Error ? e.message : "Không thể tải nhật ký");
        }
      });
    return () => {
      active = false;
    };
  }, [filters, page, version]);
  function reload() {
    setResult(null);
    setError("");
    setVersion((v) => v + 1);
  }
  return (
    <>
      <AdminPageHeader kind="audit-logs" total={result?.meta.total} />
      <form
        className="mb-5 flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200/70 bg-white/90 p-4 shadow-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.from && draft.to && draft.from > draft.to) {
            setFilterError("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
            return;
          }
          if ([draft.actorId, draft.entityId].some((v) => v.trim() && !/^\d+$/.test(v.trim()))) {
            setFilterError("ID người thực hiện / ID đối tượng chỉ gồm chữ số.");
            return;
          }
          setFilterError("");
          setResult(null);
          setError("");
          setPage(1);
          setFilters({ ...draft });
        }}
      >
        <label className="min-w-56 flex-[2] text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Tìm kiếm
          <input
            className={`${adminInputClass} mt-2 w-full font-normal normal-case tracking-normal`}
            maxLength={255}
            placeholder="Tên, email người thực hiện, IP hoặc mã yêu cầu"
            value={draft.search}
            onChange={(e) => setDraft({ ...draft, search: e.target.value })}
          />
        </label>
        <AdminSelect
          label="Hành động"
          value={draft.action}
          onChange={(action) => setDraft({ ...draft, action })}
          options={[
            { value: "", label: "Tất cả hành động" },
            ...Object.entries(actionLabels).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <AdminSelect
          label="Đối tượng"
          value={draft.entityType}
          onChange={(entityType) => setDraft({ ...draft, entityType })}
          options={[
            { value: "", label: "Tất cả đối tượng" },
            ...Object.entries(entityLabels).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <label className="min-w-36 flex-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          ID đối tượng
          <input
            className={`${adminInputClass} mt-2 w-full font-normal normal-case tracking-normal`}
            inputMode="numeric"
            pattern="[0-9]+"
            maxLength={19}
            placeholder="Ví dụ: 12"
            value={draft.entityId}
            onChange={(e) => setDraft({ ...draft, entityId: e.target.value })}
          />
        </label>
        <label className="min-w-36 flex-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          ID người thực hiện
          <input
            className={`${adminInputClass} mt-2 w-full font-normal normal-case tracking-normal`}
            inputMode="numeric"
            pattern="[0-9]+"
            maxLength={19}
            placeholder="Ví dụ: 1"
            value={draft.actorId}
            onChange={(e) => setDraft({ ...draft, actorId: e.target.value })}
          />
        </label>
        <label className="min-w-36 flex-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Từ ngày
          <input
            type="date"
            className={`${adminInputClass} mt-2 w-full font-normal tracking-normal`}
            value={draft.from}
            max={draft.to || undefined}
            onChange={(e) => setDraft({ ...draft, from: e.target.value })}
          />
        </label>
        <label className="min-w-36 flex-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
          Đến ngày
          <input
            type="date"
            className={`${adminInputClass} mt-2 w-full font-normal tracking-normal`}
            value={draft.to}
            min={draft.from || undefined}
            onChange={(e) => setDraft({ ...draft, to: e.target.value })}
          />
        </label>
        <AdminSelect
          label="Số dòng"
          value={String(draft.limit)}
          onChange={(limit) => setDraft({ ...draft, limit: Number(limit) })}
          options={[10, 20, 50].map((value) => ({
            value: String(value),
            label: `${value} dòng / trang`,
          }))}
        />
        <button
          type="submit"
          className="flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500"
        >
          <Filter className="h-4 w-4" />
          Lọc nhật ký
        </button>
        <button
          type="button"
          className={`${adminButtonClass} flex min-h-11 items-center gap-2`}
          onClick={() => {
            setDraft(emptyFilters);
            setFilters({ ...emptyFilters });
            setPage(1);
            setFilterError("");
            setResult(null);
            setError("");
          }}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          Xóa lọc
        </button>
        {filterError && (
          <p role="alert" className="w-full text-sm text-red-700">
            {filterError}
          </p>
        )}
      </form>
      <section
        className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm"
        aria-label="Nhật ký quản trị"
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <h2 className="flex items-center gap-2 text-sm font-bold text-slate-800">
            <ScrollText className="h-4 w-4 text-indigo-500" />
            Lịch sử thay đổi
          </h2>
          <span className="rounded-full bg-slate-100 px-3 py-1 text-xs text-slate-500">
            Chỉ đọc
          </span>
        </div>
        {error ? (
          <div role="alert" className="space-y-3 p-6 text-sm text-red-700">
            <p>{error}</p>
            <button className={adminButtonClass} onClick={reload}>
              Thử lại
            </button>
          </div>
        ) : !result ? (
          <div
            role="status"
            className="flex min-h-60 flex-col items-center justify-center gap-3 text-sm text-slate-500"
          >
            <LoaderCircle className="h-7 w-7 animate-spin text-indigo-500" />
            Đang tải nhật ký…
          </div>
        ) : (
          <>
            {!result.items.length ? (
              <div className="flex min-h-60 flex-col items-center justify-center gap-3 px-5 text-center">
                <ScrollText className="h-9 w-9 text-slate-300" />
                <p className="font-semibold text-slate-700">
                  Chưa có nhật ký phù hợp
                </p>
                <p className="text-sm text-slate-500">
                  Thử thay đổi bộ lọc hoặc khoảng ngày.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="admin-table w-full text-left text-sm">
                  <thead>
                    <tr>
                      <th>Thời gian</th>
                      <th>Người thực hiện</th>
                      <th>Hành động</th>
                      <th>Đối tượng</th>
                      <th>Chi tiết</th>
                      <th>Nguồn</th>
                      <th>
                        <span className="sr-only">Xem đầy đủ</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.items.map((entry) => (
                      <tr
                        key={entry.id}
                        className="border-b border-slate-100 transition hover:bg-indigo-50/40"
                      >
                        <td className="min-w-40 text-xs text-slate-500">
                          {new Date(entry.occurredAt).toLocaleString("vi-VN")}
                        </td>
                        <td>
                          <p className="whitespace-nowrap font-semibold">
                            {entry.actor?.fullName || "Hệ thống"}
                          </p>
                          {entry.actor && (
                            <p className="mt-1 text-xs text-slate-500">
                              {entry.actor.email}
                            </p>
                          )}
                        </td>
                        <td>
                          <span className="inline-block rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700">
                            {actionLabels[entry.action] ?? entry.action}
                          </span>
                        </td>
                        <td className="whitespace-nowrap text-xs">
                          {entityLabels[entry.entityType] ?? entry.entityType}
                          <p className="mt-1 font-mono text-slate-400">
                            #{entry.entityId}
                          </p>
                        </td>
                        <td className="min-w-60 max-w-sm">
                          <div className="line-clamp-3">
                            <AuditDetails entry={entry} />
                          </div>
                        </td>
                        <td className="whitespace-nowrap text-xs text-slate-500">
                          <p className="font-mono">{entry.ipAddress || "—"}</p>
                          <p className="mt-1">{describeUserAgent(entry.userAgent)}</p>
                        </td>
                        <td>
                          <button
                            className="flex items-center gap-1 whitespace-nowrap rounded-lg px-3 py-2 text-xs font-semibold text-indigo-600 hover:bg-indigo-50"
                            aria-label={`Xem nhật ký ${entry.id}`}
                            onClick={() => setSelected(entry)}
                          >
                            Xem <ArrowUpRight className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 px-5 py-4 text-xs text-slate-500">
              <span>
                {result.meta.total} bản ghi · Trang {page}/
                {Math.max(1, result.meta.totalPages)}
              </span>
              <div className="flex gap-2">
                <button
                  className={adminButtonClass}
                  disabled={page <= 1}
                  onClick={() => {
                    setResult(null);
                    setPage(page - 1);
                  }}
                >
                  Trước
                </button>
                <button
                  className={adminButtonClass}
                  disabled={page >= result.meta.totalPages}
                  onClick={() => {
                    setResult(null);
                    setPage(page + 1);
                  }}
                >
                  Sau
                </button>
              </div>
            </div>
          </>
        )}
      </section>
      {selected && (
        <AdminDrawer
          title="Chi tiết nhật ký"
          busy={false}
          onClose={() => setSelected(null)}
        >
          <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-5">
            <p className="mb-2 text-xs text-indigo-500">
              {new Date(selected.occurredAt).toLocaleString("vi-VN")}
            </p>
            <h3 className="text-lg font-bold">
              {actionLabels[selected.action] ?? selected.action}
            </h3>
            <p className="mt-2 text-sm text-slate-500">
              {entityLabels[selected.entityType] ?? selected.entityType} #
              {selected.entityId}
            </p>
          </div>
          <div className="space-y-1 rounded-xl border border-slate-200 p-4 text-sm">
            <p className="font-semibold">
              {selected.actor?.fullName || "Hệ thống"}
            </p>
            {selected.actor && (
              <>
                <p className="break-words text-slate-500">
                  {selected.actor.email}
                </p>
                <p className="text-xs text-slate-400">
                  ID: {selected.actor.id}
                </p>
              </>
            )}
          </div>
          <div className="rounded-xl bg-slate-50 p-4 text-sm">
            <AuditDetails entry={selected} />
          </div>
          <dl className="space-y-3 text-xs text-slate-500">
            <div>
              <dt>Mã nhật ký</dt>
              <dd className="mt-1 break-all font-mono text-slate-700">
                {selected.id}
              </dd>
            </div>
            <div>
              <dt>Mã yêu cầu</dt>
              <dd className="mt-1 break-all font-mono text-slate-700">
                {selected.requestId || "—"}
              </dd>
            </div>
            <div>
              <dt>Địa chỉ IP</dt>
              <dd className="mt-1 break-all font-mono text-slate-700">
                {selected.ipAddress || "—"}
              </dd>
            </div>
            <div>
              <dt>Trình duyệt</dt>
              <dd className="mt-1 break-words text-slate-700">
                {describeUserAgent(selected.userAgent)}
                {selected.userAgent && (
                  <span className="mt-1 block break-all font-mono text-[11px] text-slate-500">
                    {selected.userAgent}
                  </span>
                )}
              </dd>
            </div>
          </dl>
        </AdminDrawer>
      )}
    </>
  );
}
