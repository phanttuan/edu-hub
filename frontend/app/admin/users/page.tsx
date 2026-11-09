"use client";
import { useEffect, useState } from "react";
import { ArrowUpRight, LoaderCircle, SearchX, ShieldCheck } from "lucide-react";
import AdminDrawer from "../components/AdminDrawer";
import AdminSelect from "../components/AdminSelect";
import { AdminPageHeader } from "../components/admin-shared";
import Image from "next/image";
import AdminShell, { Toast } from "../components/AdminShell";
import {
  RoleBadge,
  StatusBadge,
  roleLabels,
  userStatusLabels,
  adminInputClass,
  adminButtonClass,
} from "../components/admin-shared";
import {
  fetchAdminUsers,
  fetchAdminUser,
  changeAdminUserStatus,
} from "@/lib/api/admin-api";
import type { AdminPage, AdminUser } from "@/lib/types/admin";
import { useConfirm } from "@/components/ui/ConfirmDialog";

type Filters = { search: string; status: string; limit: number; role: string };
export default function Page() {
  const [filters, setFilters] = useState<Filters>({
    search: "",
    status: "",
    limit: 20,
    role: "",
  });
  return (
    <AdminShell
      activeId="users"
      searchPlaceholder="Tìm tên hoặc email…"
      searchValue={filters.search}
      onSearchChange={(search) => setFilters({ ...filters, search })}
    >
      <Content
        key={JSON.stringify(filters)}
        filters={filters}
        onFilterChange={(patch) => setFilters({ ...filters, ...patch })}
      />
    </AdminShell>
  );
}
function Content({
  filters,
  onFilterChange,
}: {
  filters: Filters;
  onFilterChange: (patch: Partial<Filters>) => void;
}) {
  const { search, status, limit, role } = filters;
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<AdminPage<AdminUser> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminUser | null>(null);
  const [detailError, setDetailError] = useState("");
  const [toast, setToast] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      setResult(null);
      fetchAdminUsers({ search, status, role, page, limit })
        .then((data) => {
          if (!active) return;
          if (!data.items.length && page > 1) {
            setPage(Math.max(1, data.meta.totalPages));
            return;
          }
          setResult(data);
        })
        .catch((e) => {
          if (active) {
            setError(
              e instanceof Error ? e.message : "Không thể tải danh sách",
            );
            setDetail(null);
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, status, role, page, limit, version]);
  useEffect(() => {
    let active = true;
    if (selectedId)
      fetchAdminUser(selectedId)
        .then((data) => {
          if (active) setDetail(data);
        })
        .catch((e) => {
          if (active)
            setDetailError(
              e instanceof Error ? e.message : "Không thể tải chi tiết",
            );
        });
    return () => {
      active = false;
    };
  }, [selectedId, version]);
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 3000);
    return () => clearTimeout(timer);
  }, [toast]);
  function reload() {
    setDetail(null);
    setDetailError("");
    setLoading(true);
    setVersion((v) => v + 1);
  }
  return (
    <>
      <AdminPageHeader kind="users" total={result?.meta.total} />
      <div className="mb-5 flex flex-wrap items-end gap-4 rounded-2xl border border-slate-200/70 bg-white/90 p-4 shadow-sm shadow-slate-200/30">
        <AdminSelect
          label="Vai trò"
          value={role}
          onChange={(value) => onFilterChange({ role: value })}
          options={[
            { value: "", label: "Tất cả vai trò" },
            ...Object.entries(roleLabels).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <AdminSelect
          label="Trạng thái"
          value={status}
          onChange={(value) => onFilterChange({ status: value })}
          options={[
            { value: "", label: "Tất cả trạng thái" },
            ...Object.entries(userStatusLabels).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <AdminSelect
          label="Số dòng"
          value={String(limit)}
          onChange={(value) => onFilterChange({ limit: Number(value) })}
          options={[10, 20, 50].map((n) => ({
            value: String(n),
            label: `${n} dòng / trang`,
          }))}
        />
      </div>
      <div role="alert" className="mb-3 text-red-700">
        {mutationError}
      </div>
      <div>
        <section
          className="admin-table-card min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm shadow-slate-200/30"
          aria-label="Danh sách"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
            <div className="flex items-center gap-2.5">
              <span className="h-2 w-2 rounded-full bg-indigo-500" />
              <h2 className="text-sm font-bold text-slate-800">
                Danh sách người dùng
              </h2>
            </div>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
              {result ? `${result.items.length} hiển thị` : "Đang cập nhật"}
            </span>
          </div>
          {loading ? (
            <div
              role="status"
              className="flex min-h-60 flex-col items-center justify-center gap-3 text-sm text-slate-500"
            >
              <LoaderCircle className="h-7 w-7 animate-spin text-indigo-500" />
              Đang tải dữ liệu…
            </div>
          ) : error ? (
            <div role="alert">
              {error}
              <button className={adminButtonClass} onClick={reload}>
                Thử lại
              </button>
            </div>
          ) : (
            result && (
              <>
                {!result.items.length ? (
                  <div className="flex min-h-60 flex-col items-center justify-center gap-3 px-5 text-center">
                    <SearchX className="h-9 w-9 text-slate-300" />
                    <p className="font-semibold text-slate-700">
                      Không tìm thấy kết quả
                    </p>
                    <p className="text-sm text-slate-500">
                      Thử đổi từ khóa hoặc bộ lọc để tìm kiếm lại.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="admin-table w-full text-left text-sm">
                      <thead>
                        <tr className="border-b text-slate-500">
                          <th className="p-3">Người dùng</th>
                          <th className="p-3">Vai trò</th>
                          <th className="p-3">Trạng thái</th>
                          <th className="p-3 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.items.map((item) => (
                          <tr
                            key={item.id}
                            className="border-b border-slate-100 transition-colors hover:bg-indigo-50/40"
                          >
                            <td className="p-3">
                              <div className="flex items-center gap-3">
                                <Image
                                  src={item.avatarUrl || "/images/teacher.webp"}
                                  alt=""
                                  width={36}
                                  height={36}
                                  className="rounded-full"
                                />
                                <div>
                                  <span className="font-semibold">
                                    {item.fullName}
                                  </span>
                                  <p className="text-slate-500">{item.email}</p>
                                </div>
                              </div>
                            </td>
                            <td className="p-3">
                              <RoleBadge role={item.role} />
                            </td>
                            <td className="p-3">
                              <StatusBadge status={item.status} />
                            </td>
                            <td className="p-3">
                              <button
                                className="ml-auto flex items-center gap-1.5 rounded-lg bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100 focus-visible:outline-2 focus-visible:outline-indigo-500"
                                aria-label={`Xem chi tiết ${item.fullName}`}
                                onClick={() => {
                                  setMutationError("");
                                  if (selectedId === item.id) reload();
                                  else {
                                    setDetail(null);
                                    setDetailError("");
                                    setSelectedId(item.id);
                                  }
                                }}
                              >
                                Chi tiết{" "}
                                <ArrowUpRight className="h-3.5 w-3.5" />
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
                    {result.meta.total} kết quả · Trang {page}/
                    {Math.max(1, result.meta.totalPages)}
                  </span>
                  <div className="flex gap-2">
                    <button
                      className={adminButtonClass}
                      disabled={page <= 1}
                      onClick={() => {
                        setLoading(true);
                        setPage(page - 1);
                      }}
                    >
                      Trước
                    </button>
                    <button
                      className={adminButtonClass}
                      disabled={page >= result.meta.totalPages}
                      onClick={() => {
                        setLoading(true);
                        setPage(page + 1);
                      }}
                    >
                      Sau
                    </button>
                  </div>
                </div>
              </>
            )
          )}
        </section>
        {selectedId && (
          <AdminDrawer
            title="Chi tiết người dùng"
            busy={saving}
            onClose={() => setSelectedId(null)}
          >
            {mutationError && (
              <div
                role="alert"
                className="rounded-xl bg-red-50 p-3 text-sm text-red-700"
              >
                {mutationError}
              </div>
            )}
            {detailError ? (
              <div role="alert">
                {detailError}
                <button className={adminButtonClass} onClick={reload}>
                  Thử lại
                </button>
              </div>
            ) : detail?.id === selectedId ? (
              <>
                <div className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-violet-50 p-5">
                  <Image
                    src={detail.avatarUrl || "/images/teacher.webp"}
                    alt=""
                    width={72}
                    height={72}
                    className="mb-4 h-18 w-18 rounded-2xl object-cover ring-4 ring-white shadow-sm"
                  />
                  <h3 className="break-words text-xl font-bold tracking-tight text-slate-900">
                    {detail.fullName}
                  </h3>
                  <p className="mt-1 break-words text-sm text-slate-500">
                    {detail.email}
                  </p>
                </div>
                <p>
                  <RoleBadge role={detail.role} />
                </p>
                <StatusBadge status={detail.status} />
                <p className="text-sm text-slate-500">
                  Tạo: {new Date(detail.createdAt).toLocaleString("vi-VN")}
                </p>
                <p className="text-sm text-slate-500">
                  Cập nhật: {new Date(detail.updatedAt).toLocaleString("vi-VN")}
                </p>
                {detail.role === "ADMIN" ? (
                  <div className="flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50 p-4 text-sm text-indigo-800">
                    <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" />
                    <p>
                      Tài khoản quản trị viên chỉ đọc. Không thể thay đổi trạng
                      thái.
                    </p>
                  </div>
                ) : (
                  <StatusForm
                    key={`${detail.id}:${detail.status}`}
                    detail={detail}
                    onReload={reload}
                    onSuccess={(message) => {
                      setMutationError("");
                      setToast(message);
                    }}
                    onError={setMutationError}
                    onPendingChange={setSaving}
                  />
                )}
              </>
            ) : (
              <p role="status">Đang tải chi tiết…</p>
            )}
          </AdminDrawer>
        )}
      </div>
      <Toast message={toast} />
    </>
  );
}
function StatusForm({
  detail,
  onReload,
  onSuccess,
  onError,
  onPendingChange,
}: {
  detail: AdminUser;
  onReload: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
  onPendingChange: (pending: boolean) => void;
}) {
  const confirm = useConfirm();
  const [status, setStatus] = useState<AdminUser["status"]>(
    detail.status === "ACTIVE" ? "LOCKED" : "ACTIVE",
  );
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  return (
    <form
      className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50/70 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!reason.trim()) {
          setError("Vui lòng nhập lý do.");
          return;
        }
        setPending(true);
        onPendingChange(true);
        setError("");
        try {
          if (
            !(await confirm({
              title: "Xác nhận thay đổi trạng thái",
              message: (
                <>
                  <strong>{detail.fullName}</strong> ({detail.email}) →{" "}
                  {userStatusLabels[status]}.<br />
                  Lý do: {reason.trim()}
                </>
              ),
              confirmText: "Xác nhận",
              tone: "warning",
            }))
          )
            return;
          await changeAdminUserStatus(detail.id, status, reason.trim());
          onSuccess("Đã cập nhật trạng thái.");
          onReload();
        } catch (e) {
          onError(e instanceof Error ? e.message : "Không thể cập nhật");
          onReload();
        } finally {
          setPending(false);
          onPendingChange(false);
        }
      }}
    >
      <div>
        <p className="mb-1 text-sm font-bold text-slate-900">
          Quản lý trạng thái
        </p>
        <p className="mb-4 text-xs leading-relaxed text-slate-500">
          Nhập lý do và xác nhận trước khi áp dụng thay đổi.
        </p>
        <AdminSelect
          label="Trạng thái mới"
          value={status}
          disabled={pending}
          onChange={(value) => setStatus(value as AdminUser["status"])}
          options={[{ value: status, label: userStatusLabels[status] }]}
        />
      </div>
      <label className="block text-sm" htmlFor="admin-reason">
        Lý do (bắt buộc)
      </label>
      <textarea
        id="admin-reason"
        className={`${adminInputClass} min-h-28 w-full resize-y`}
        placeholder="Nhập lý do thay đổi trạng thái…"
        value={reason}
        maxLength={1000}
        required
        disabled={pending}
        aria-describedby={error ? "status-error" : undefined}
        onChange={(e) => setReason(e.target.value)}
      />
      {error && (
        <p id="status-error" role="alert" className="text-sm text-red-700">
          {error}
        </p>
      )}
      <button
        className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white shadow-md shadow-indigo-200 transition hover:bg-indigo-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 disabled:opacity-50"
        disabled={pending}
        type="submit"
      >
        {pending ? (
          <>
            <LoaderCircle className="h-4 w-4 animate-spin" />
            Đang xử lý…
          </>
        ) : (
          "Xác nhận thay đổi"
        )}
      </button>
    </form>
  );
}
