"use client";
import { useEffect, useState } from "react";
import AdminShell, { Toast } from "../components/AdminShell";
import {
  ClassStatusBadge,
  courseStatusLabels,
  adminInputClass,
  adminButtonClass,
} from "../components/admin-shared";
import {
  fetchAdminCourses,
  fetchAdminCourse,
  changeAdminCourseStatus,
} from "@/lib/api/admin-api";
import type { AdminPage } from "@/lib/types/admin";
import type { CourseDto } from "@/lib/types/course";
import { useConfirm } from "@/components/ui/ConfirmDialog";

type Filters = { search: string; status: string; limit: number };
export default function Page() {
  const [filters, setFilters] = useState<Filters>({
    search: "",
    status: "",
    limit: 20,
  });
  return (
    <AdminShell
      activeId="classes"
      searchPlaceholder="Tìm tên hoặc mã khóa học…"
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
  const { search, status, limit } = filters;
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [result, setResult] = useState<AdminPage<CourseDto> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CourseDto | null>(null);
  const [detailError, setDetailError] = useState("");
  const [toast, setToast] = useState("");
  const [mutationError, setMutationError] = useState("");
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      setError("");
      setResult(null);
      fetchAdminCourses({ search, status, page, limit })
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
  }, [search, status, page, limit, version]);
  useEffect(() => {
    let active = true;
    if (selectedId)
      fetchAdminCourse(selectedId)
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
      <h1 className="mb-5 text-2xl font-bold">Quản lý khóa học</h1>
      <div className="mb-5 flex flex-wrap gap-3">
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
            {Object.entries(courseStatusLabels).map(([value, label]) => (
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
                          <th className="p-3">Khóa học</th>
                          <th className="p-3">Giảng viên / Sinh viên</th>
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
                              <span className="font-semibold">{item.name}</span>
                              <p className="text-slate-500">
                                {item.courseCode}
                              </p>
                            </td>
                            <td className="p-3">
                              {item.owner?.fullName}
                              <p className="text-slate-500">
                                {item._count?.enrollments ?? 0} sinh viên
                              </p>
                            </td>
                            <td className="p-3">
                              <ClassStatusBadge status={item.status} />
                            </td>
                            <td className="p-3">
                              <button
                                className={adminButtonClass}
                                aria-label={`Xem chi tiết ${item.name}`}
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
                <h2 className="break-words text-xl font-bold">{detail.name}</h2>
                <p>Mã: {detail.courseCode}</p>
                <p className="whitespace-pre-wrap break-words">
                  {detail.description || "Chưa có mô tả"}
                </p>
                <p>
                  Giảng viên: {detail.owner?.fullName} ({detail.owner?.email})
                </p>
                <p>
                  Sinh viên đang tham gia: {detail._count?.enrollments ?? 0}
                </p>
                <ClassStatusBadge status={detail.status} />
                <p className="text-sm text-slate-500">
                  Tạo: {new Date(detail.createdAt).toLocaleString("vi-VN")}
                </p>
                <p className="text-sm text-slate-500">
                  Cập nhật: {new Date(detail.updatedAt).toLocaleString("vi-VN")}
                </p>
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
  detail: CourseDto;
  onReload: () => void;
  onSuccess: (message: string) => void;
  onError: (message: string) => void;
}) {
  const confirm = useConfirm();
  const [status, setStatus] = useState<CourseDto["status"]>(
    detail.status === "ACTIVE" ? "CLOSED" : "ACTIVE",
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
                  <strong>{detail.name}</strong> → {courseStatusLabels[status]}.
                  <br />
                  Lý do: {reason.trim()}
                </>
              ),
              confirmText: "Xác nhận",
              tone: "warning",
            }))
          )
            return;
          await changeAdminCourseStatus(detail.id, status, reason.trim());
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
          onChange={(e) => setStatus(e.target.value as CourseDto["status"])}
        >
          {Object.entries(courseStatusLabels)
            .filter(
              ([value]) =>
                value !== detail.status &&
                (detail.status !== "ARCHIVED" || value === "ACTIVE"),
            )
            .map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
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
