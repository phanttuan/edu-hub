"use client";
import { useEffect, useState } from "react";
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
      <h1 className="mb-5 text-2xl font-bold">Quản lý người dùng</h1>
      <div className="mb-5 flex flex-wrap gap-3">
        <label className="flex items-center gap-2 text-sm">
          Vai trò
          <select
            className={adminInputClass}
            value={role}
            onChange={(e) => {
              onFilterChange({ role: e.target.value });
            }}
          >
            <option value="">Tất cả</option>
            {Object.entries(roleLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          Trạng thái
          <select
            className={adminInputClass}
            value={status}
            onChange={(e) => {
              onFilterChange({ status: e.target.value });
            }}
          >
            <option value="">Tất cả</option>
            {Object.entries(userStatusLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2 text-sm">
          Số dòng
          <select
            className={adminInputClass}
            value={limit}
            onChange={(e) => {
              onFilterChange({ limit: Number(e.target.value) });
            }}
          >
            {[10, 20, 50].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>
      <div role="alert" className="mb-3 text-red-700">
        {mutationError}
      </div>
      <div
        className={`grid gap-5 ${selectedId ? "xl:grid-cols-[minmax(0,1fr)_360px]" : ""}`}
      >
        <section
          className="min-w-0 rounded-xl border border-slate-200 bg-white p-4"
          aria-label="Danh sách"
        >
          {loading ? (
            <p role="status">Đang tải…</p>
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
                  <p>Không tìm thấy kết quả.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="border-b text-slate-500">
                          <th className="p-3">Người dùng</th>
                          <th className="p-3">Vai trò</th>
                          <th className="p-3">Trạng thái</th>
                          <th className="p-3">Chi tiết</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.items.map((item) => (
                          <tr
                            key={item.id}
                            className="border-b border-slate-100"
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
                                className={adminButtonClass}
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
                                Xem
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 text-sm">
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
          <aside
            className="min-w-0 space-y-4 rounded-xl border border-slate-200 bg-white p-5"
            aria-label="Chi tiết"
          >
            <button
              className={adminButtonClass}
              onClick={() => setSelectedId(null)}
            >
              Đóng chi tiết
            </button>
            {detailError ? (
              <div role="alert">
                {detailError}
                <button className={adminButtonClass} onClick={reload}>
                  Thử lại
                </button>
              </div>
            ) : detail?.id === selectedId ? (
              <>
                <h2 className="break-words text-xl font-bold">
                  {detail.fullName}
                </h2>
                <p className="break-words">{detail.email}</p>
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
                  <p>Tài khoản quản trị viên chỉ đọc.</p>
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
                  />
                )}
              </>
            ) : (
              <p role="status">Đang tải chi tiết…</p>
            )}
          </aside>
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
}: {
  detail: AdminUser;
  onReload: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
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
      className="space-y-3 border-t border-slate-200 pt-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!reason.trim()) {
          setError("Vui lòng nhập lý do.");
          return;
        }
        setPending(true);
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
        }
      }}
    >
      <label className="block text-sm">
        Trạng thái mới
        <select
          className={`${adminInputClass} mt-1 w-full`}
          value={status}
          disabled={pending}
          onChange={(e) => setStatus(e.target.value as AdminUser["status"])}
        >
          {<option value={status}>{userStatusLabels[status]}</option>}
        </select>
      </label>
      <label className="block text-sm" htmlFor="admin-reason">
        Lý do (bắt buộc)
      </label>
      <textarea
        id="admin-reason"
        className={`${adminInputClass} w-full`}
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
      <button className={adminButtonClass} disabled={pending} type="submit">
        {pending ? "Đang xử lý…" : "Đổi trạng thái"}
      </button>
    </form>
  );
}
