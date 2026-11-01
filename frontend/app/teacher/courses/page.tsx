"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Eye,
  FileText,
  Lock,
  MoreVertical,
  Pencil,
  Archive,
  Plus,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  Users,
  Loader2,
} from "lucide-react";
import TeacherShell, { Toast } from "../components/TeacherShell";
import {
  CourseDetailModal,
  ConfirmStatusChangeModal,
  CreateCourseModal,
} from "../components/TeacherModals";
import { dashboardStats } from "@/lib/mock/teacher-dashboard";
import type { TeacherClass } from "@/lib/types/teacher";
import {
  fetchAllMyCourses,
  createCourse,
  updateCourse,
  updateCourseStatus,
} from "@/lib/api/course-api";
import {
  mapCourseDtoToTeacherClass,
  type BackendCourseStatus,
} from "@/lib/types/course";

type CourseTab = "all" | "active" | "closed" | "archived";

/** Số môn học mỗi trang (lưới 3 cột) */
const PAGE_SIZE = 9;

const TABS: { id: CourseTab; label: (counts: Record<CourseTab, number>) => string }[] = [
  { id: "all", label: (c) => `Tất cả (${c.all})` },
  { id: "active", label: (c) => `Đang hoạt động (${c.active})` },
  { id: "closed", label: (c) => `Đã đóng (${c.closed})` },
  { id: "archived", label: (c) => `Đã lưu trữ (${c.archived})` },
];

function StatusBadge({ status }: { status: TeacherClass["status"] }) {
  if (status === "active")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-[11.5px] font-semibold text-emerald-700 shadow-xs backdrop-blur-md border border-emerald-200/80 transition-all hover:bg-white">
        <span className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-500" />
        </span>
        <span>Đang hoạt động</span>
      </span>
    );
  if (status === "closed")
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-[11.5px] font-semibold text-slate-600 shadow-xs backdrop-blur-md border border-slate-200/80 transition-all hover:bg-white">
        <span className="h-2 w-2 rounded-full bg-slate-400" />
        <span>Đã đóng</span>
      </span>
    );
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-white/95 px-3 py-1 text-[11.5px] font-semibold text-amber-700 shadow-xs backdrop-blur-md border border-amber-200/80 transition-all hover:bg-white">
      <span className="h-2 w-2 rounded-full bg-amber-500" />
      <span>Đã lưu trữ</span>
    </span>
  );
}

export default function TeacherCoursesPage() {
  const router = useRouter();
  const [topSearch, setTopSearch] = useState("");
  const [tab, setTab] = useState<CourseTab>("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("Mới cập nhật");
  const [copied, setCopied] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  // Trang hiện tại gắn với bộ lọc lúc chọn: đổi tab / từ khóa / sắp xếp → tự về trang 1 (không cần effect)
  const filterKey = `${tab}|${query}|${topSearch}|${sort}`;
  const [pageState, setPageState] = useState({ key: filterKey, page: 1 });
  const page = pageState.key === filterKey ? pageState.page : 1;
  const setPage = (next: number | ((prev: number) => number)) =>
    setPageState({ key: filterKey, page: typeof next === "function" ? next(page) : next });

  // Dữ liệu từ API
  const [courses, setCourses] = useState<TeacherClass[]>([]);
  const [loading, setLoading] = useState(true);

  // Modals state
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<TeacherClass | null>(null);
  const [viewing, setViewing] = useState<TeacherClass | null>(null);
  const [statusConfirm, setStatusConfirm] = useState<{
    classInfo: TeacherClass;
    targetStatus: "active" | "closed" | "archived";
  } | null>(null);

  // Toast
  const [toast, setToast] = useState("");
  const showToast = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(""), 2500);
  };

  // Tải toàn bộ môn học từ API: status "all" để có cả khóa đã lưu trữ (backend mặc định ẩn),
  // đi qua mọi trang để không thiếu khóa nào khi có hơn 20 môn
  useEffect(() => {
    let active = true;
    fetchAllMyCourses({ status: "all" })
      .then((items) => {
        if (active) setCourses(items.map(mapCourseDtoToTeacherClass));
      })
      .catch((err: unknown) => {
        if (active) showToast((err as Error)?.message || "Không thể tải danh sách môn học");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const counts = useMemo(() => {
    const c: Record<CourseTab, number> = {
      all: courses.length,
      active: courses.filter((x) => x.status === "active").length,
      closed: courses.filter((x) => x.status === "closed").length,
      archived: courses.filter((x) => x.status === "archived").length,
    };
    return c;
  }, [courses]);

  const filtered = useMemo(() => {
    const q = (query || topSearch).trim().toLowerCase();
    let list = courses.filter((c) => (tab === "all" ? true : c.status === tab));
    if (q) list = list.filter((c) => c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q));
    if (sort === "Tên A-Z") list = [...list].sort((a, b) => a.name.localeCompare(b.name, "vi"));
    if (sort === "Đông sinh viên nhất")
      list = [...list].sort((a, b) => b.studentCount - a.studentCount);
    return list;
  }, [courses, tab, query, topSearch, sort]);

  // Phân trang phía client trên danh sách đã lọc
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const paged = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      /* clipboard fallback */
    }
    setCopied(code);
    showToast(`Đã sao chép mã môn học ${code}`);
    window.setTimeout(() => setCopied(""), 1500);
  };

  // Xử lý Tạo / Chỉnh sửa môn học qua API
  const handleSaveCourse = async (v: {
    name: string;
    description?: string;
  }) => {
    if (editing) {
      try {
        const res = await updateCourse(editing.id, {
          name: v.name,
          description: v.description,
        });
        const updated = mapCourseDtoToTeacherClass(res);
        setCourses((prev) => prev.map((c) => (c.id === editing.id ? updated : c)));
        showToast(`Đã lưu thay đổi môn học ${res.courseCode}`);
        setEditing(null);
        setCreateOpen(false);
      } catch (err: unknown) {
        const error = err as { message?: string };
        showToast(error?.message || "Không thể lưu thay đổi môn học");
      }
    } else {
      try {
        const res = await createCourse({
          name: v.name,
          description: v.description,
        });
        const newCourse = mapCourseDtoToTeacherClass(res);
        setCourses((prev) => [newCourse, ...prev]);
        showToast(`Đã tạo môn học ${res.courseCode} thành công!`);
        setCreateOpen(false);
      } catch (err: unknown) {
        const error = err as { message?: string };
        showToast(error?.message || "Không thể tạo môn học");
      }
    }
  };

  // Xử lý chuyển trạng thái môn học qua API
  const handleConfirmStatusChange = async () => {
    if (!statusConfirm) return;
    const { classInfo, targetStatus } = statusConfirm;

    const statusMap: Record<"active" | "closed" | "archived", BackendCourseStatus> = {
      active: "ACTIVE",
      closed: "CLOSED",
      archived: "ARCHIVED",
    };

    try {
      const res = await updateCourseStatus(classInfo.id, statusMap[targetStatus]);
      const updated = mapCourseDtoToTeacherClass(res);
      setCourses((prev) => prev.map((c) => (c.id === classInfo.id ? updated : c)));

      const labelMap = {
        active: "khôi phục",
        closed: "đóng",
        archived: "lưu trữ",
      };
      showToast(`Đã ${labelMap[targetStatus]} môn học ${res.courseCode}`);
    } catch (err: unknown) {
      const error = err as { message?: string };
      showToast(error?.message || "Không thể thay đổi trạng thái môn học");
    } finally {
      setStatusConfirm(null);
    }
  };

  return (
    <TeacherShell
      activeId="classes"
      searchPlaceholder="Tìm kiếm môn học, mã môn, sinh viên..."
      searchValue={topSearch}
      onSearchChange={setTopSearch}
    >
      {/* Header */}
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-extrabold tracking-tight">Môn học</h1>
          <p className="mt-0.5 text-[14px] text-slate-500">Quản lý các môn học bạn đang giảng dạy</p>
        </div>
        <button
          onClick={() => {
            setEditing(null);
            setCreateOpen(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm shadow-blue-600/30 transition hover:bg-blue-700"
        >
          <Plus className="h-4 w-4" /> Tạo môn học
        </button>
      </div>

      {/* Stats */}
      <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {dashboardStats.map((s, i) => (
          <div key={s.id} className="flex items-center gap-3 rounded-xl border border-slate-200/70 bg-white p-4">
            <span
              className={`grid h-12 w-12 place-items-center rounded-xl ${
                i === 0 ? "bg-blue-50 text-blue-600" : i === 1 ? "bg-green-50 text-green-600" : i === 2 ? "bg-purple-50 text-purple-600" : "bg-orange-50 text-orange-500"
              }`}
            >
              {i === 0 || i === 1 ? <Users className="h-6 w-6" /> : i === 2 ? <FileText className="h-6 w-6" /> : <Clock className="h-6 w-6" />}
            </span>
            <span>
              <span className="block text-[13px] text-slate-500">{s.label}</span>
              <span className="block text-[22px] font-extrabold leading-tight">
                {i === 0 ? courses.length : s.value}
              </span>
            </span>
          </div>
        ))}
      </div>

      {/* Filter + grid */}
      <div className="rounded-xl border border-slate-200/70 bg-white p-4 sm:p-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-1 flex-wrap gap-1 border-b border-slate-100 sm:gap-6">
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`relative px-1 pb-3 pt-1 text-[14px] font-medium transition ${
                  tab === t.id ? "text-blue-600" : "text-slate-500 hover:text-slate-700"
                }`}
              >
                {t.label(counts)}
                {tab === t.id && <span className="absolute inset-x-0 -bottom-px h-[2.5px] rounded-full bg-blue-600" />}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-[240px]">
            <Search className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Tìm kiếm môn học..."
              className="h-10 w-full rounded-lg bg-slate-100 pl-10 pr-3 text-[13px] outline-none placeholder:text-slate-400 focus:bg-white focus:ring-4 focus:ring-blue-100"
            />
          </div>
          <label className="inline-flex h-10 items-center gap-2 rounded-lg border border-slate-200 px-3 text-[13px] text-slate-600">
            <SlidersHorizontal className="h-4 w-4 text-slate-400" />
            <select value={sort} onChange={(e) => setSort(e.target.value)} className="bg-transparent outline-none">
              <option>Mới cập nhật</option>
              <option>Tên A-Z</option>
              <option>Đông sinh viên nhất</option>
            </select>
          </label>
        </div>

        {/* Loading Spinner */}
        {loading && (
          <div className="flex h-48 flex-col items-center justify-center gap-2 text-slate-400">
            <Loader2 className="h-7 w-7 animate-spin text-blue-600" />
            <span className="text-[13px]">Đang tải danh sách môn học...</span>
          </div>
        )}

        {/* Cards */}
        {!loading && (
          <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
            {paged.map((c) => (
              <article key={c.id} className="overflow-hidden rounded-xl border border-slate-200/70 transition hover:shadow-lg hover:shadow-slate-200">
                <div className={`relative grid h-[168px] place-items-center bg-gradient-to-br text-6xl ${c.coverGradient}`}>
                  <span aria-hidden>{c.coverEmoji}</span>
                  <span className="absolute left-3.5 top-3.5 z-10">
                    <StatusBadge status={c.status} />
                  </span>
                  <span className="absolute right-3.5 top-3.5 z-10">
                    <button
                      onClick={() => setOpenMenuId(openMenuId === c.id ? null : c.id)}
                      aria-label={`Tùy chọn ${c.name}`}
                      className="grid h-8 w-8 place-items-center rounded-lg bg-white/95 text-slate-600 shadow-xs backdrop-blur-md border border-white/80 transition hover:bg-white hover:text-slate-900 cursor-pointer"
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                    {openMenuId === c.id && (
                      <button
                        type="button"
                        aria-label="Đóng menu"
                        tabIndex={-1}
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenMenuId(null);
                        }}
                        className="fixed inset-0 z-10 cursor-default"
                      />
                    )}
                    {openMenuId === c.id && (
                      <span className="absolute right-0 top-[calc(100%+6px)] z-20 w-48 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-left shadow-xl">
                        <button
                          onClick={() => {
                            setOpenMenuId(null);
                            setViewing(c);
                          }}
                          className="flex w-full items-center gap-2 px-3.5 py-2 text-[13px] text-slate-600 hover:bg-slate-50"
                        >
                          <Eye className="h-4 w-4" /> Xem chi tiết
                        </button>

                        {c.status !== "archived" && (
                          <button
                            onClick={() => {
                              setOpenMenuId(null);
                              setEditing(c);
                              setCreateOpen(true);
                            }}
                            className="flex w-full items-center gap-2 px-3.5 py-2 text-[13px] text-slate-600 hover:bg-slate-50"
                          >
                            <Pencil className="h-4 w-4" /> Chỉnh sửa
                          </button>
                        )}

                        {c.status === "active" && (
                          <button
                            onClick={() => {
                              setOpenMenuId(null);
                              setStatusConfirm({ classInfo: c, targetStatus: "closed" });
                            }}
                            className="flex w-full items-center gap-2 px-3.5 py-2 text-[13px] text-amber-600 hover:bg-amber-50"
                          >
                            <Lock className="h-4 w-4" /> Đóng môn học
                          </button>
                        )}

                        {c.status === "closed" && (
                          <button
                            onClick={() => {
                              setOpenMenuId(null);
                              setStatusConfirm({ classInfo: c, targetStatus: "active" });
                            }}
                            className="flex w-full items-center gap-2 px-3.5 py-2 text-[13px] text-blue-600 hover:bg-blue-50"
                          >
                            <RotateCcw className="h-4 w-4" /> Mở lại môn học
                          </button>
                        )}

                        {c.status !== "archived" && (
                          <button
                            onClick={() => {
                              setOpenMenuId(null);
                              setStatusConfirm({ classInfo: c, targetStatus: "archived" });
                            }}
                            className="flex w-full items-center gap-2 px-3.5 py-2 text-[13px] text-slate-600 hover:bg-slate-50"
                          >
                            <Archive className="h-4 w-4" /> Lưu trữ
                          </button>
                        )}

                        {c.status === "archived" && (
                          <button
                            onClick={() => {
                              setOpenMenuId(null);
                              setStatusConfirm({ classInfo: c, targetStatus: "active" });
                            }}
                            className="flex w-full items-center gap-2 px-3.5 py-2 text-[13px] text-blue-600 hover:bg-blue-50"
                          >
                            <RotateCcw className="h-4 w-4" /> Khôi phục môn học
                          </button>
                        )}
                      </span>
                    )}
                  </span>
                </div>

                <div className="p-4">
                  <h3 className="text-[16px] font-bold">{c.name}</h3>
                  <p className="mt-1 flex items-center gap-1.5 text-[13px] text-slate-500">
                    Mã môn: <span className="font-mono font-semibold text-slate-700">{c.code}</span>
                    <button
                      onClick={() => copyCode(c.code)}
                      aria-label={`Sao chép mã ${c.code}`}
                      className="grid h-6 w-6 place-items-center rounded-md text-slate-400 hover:bg-slate-100 hover:text-blue-600"
                    >
                      {copied === c.code ? <Check className="h-3.5 w-3.5 text-green-600" /> : <Copy className="h-3.5 w-3.5" />}
                    </button>
                  </p>
                  <p className="mt-1.5 line-clamp-2 min-h-[40px] text-[13px] leading-relaxed text-slate-500">
                    {c.description || "Chưa có mô tả cho môn học."}
                  </p>

                  <div className="mt-3 grid grid-cols-3 gap-2">
                    <span className="rounded-lg bg-blue-50/70 px-2 py-2 text-center">
                      <span className="flex items-center justify-center gap-1 text-[13px] font-bold">
                        <Users className="h-3.5 w-3.5 text-blue-500" /> {c.studentCount}
                      </span>
                      <span className="text-[11.5px] text-slate-500">Sinh viên</span>
                    </span>
                    <span className="rounded-lg bg-purple-50/70 px-2 py-2 text-center">
                      <span className="flex items-center justify-center gap-1 text-[13px] font-bold">
                        <FileText className="h-3.5 w-3.5 text-purple-500" /> {c.assignmentCount ?? c.courseCount}
                      </span>
                      <span className="text-[11.5px] text-slate-500">Bài tập</span>
                    </span>
                    <span className="rounded-lg bg-orange-50/70 px-2 py-2 text-center">
                      <span className="flex items-center justify-center gap-1 text-[13px] font-bold">
                        <FileText className="h-3.5 w-3.5 text-orange-500" /> {c.quizCount ?? 0}
                      </span>
                      <span className="text-[11.5px] text-slate-500">Kiểm tra</span>
                    </span>
                  </div>

                  <p className="mt-3 flex items-center gap-1.5 text-[13px] text-slate-500">
                    <CalendarDays className="h-4 w-4 text-slate-400" /> Cập nhật: {c.updatedAt}
                  </p>

                  <div className="mt-3 grid grid-cols-2 gap-2">
                    {c.status === "archived" ? (
                      <>
                        <button
                          onClick={() => setViewing(c)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-slate-50"
                        >
                          <Eye className="h-4 w-4" /> Chi tiết
                        </button>
                        <button
                          onClick={() => setStatusConfirm({ classInfo: c, targetStatus: "active" })}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-[13px] font-semibold text-white hover:bg-blue-700"
                        >
                          <RotateCcw className="h-4 w-4" /> Khôi phục
                        </button>
                      </>
                    ) : c.status === "closed" ? (
                      <>
                        <button
                          onClick={() => setViewing(c)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 px-3 py-2 text-[13px] font-semibold text-blue-600 hover:bg-blue-50"
                        >
                          <BarChart3 className="h-4 w-4" /> Xem chi tiết
                        </button>
                        <button
                          onClick={() => setStatusConfirm({ classInfo: c, targetStatus: "active" })}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 px-3 py-2 text-[13px] font-semibold text-slate-700 hover:bg-slate-100"
                        >
                          <RotateCcw className="h-4 w-4" /> Mở lại môn
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          onClick={() => router.push(`/teacher/content/courses/${c.id}`)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-blue-200 px-3 py-2 text-[13px] font-semibold text-blue-600 hover:bg-blue-50"
                        >
                          <Settings className="h-4 w-4" /> Quản lý
                        </button>
                        <button
                          onClick={() => setViewing(c)}
                          className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-600 px-3 py-2 text-[13px] font-semibold text-white hover:bg-blue-700"
                        >
                          <BarChart3 className="h-4 w-4" /> Xem chi tiết
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </article>
            ))}
          </div>
        )}

        {!loading && filtered.length === 0 && (
          <p className="mt-5 rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">
            Không có môn học nào trong mục này.
          </p>
        )}

        {!loading && filtered.length > 0 && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-[13px] text-slate-500">
            <span>
              Hiển thị {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filtered.length)} trong {filtered.length} môn học
            </span>
            {totalPages > 1 && (
              <span className="flex items-center gap-1.5">
                <button
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={currentPage === 1}
                  aria-label="Trang trước"
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:text-slate-300 disabled:hover:bg-transparent"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                {Array.from({ length: totalPages }, (_, i) => i + 1).map((p) => (
                  <button
                    key={p}
                    onClick={() => setPage(p)}
                    aria-current={p === currentPage ? "page" : undefined}
                    className={`grid h-8 min-w-8 place-items-center rounded-lg px-2 font-bold ${
                      p === currentPage ? "bg-blue-600 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    {p}
                  </button>
                ))}
                <button
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  disabled={currentPage === totalPages}
                  aria-label="Trang sau"
                  className="grid h-8 w-8 place-items-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:text-slate-300 disabled:hover:bg-transparent"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </span>
            )}
          </div>
        )}
      </div>

      <CreateCourseModal
        open={createOpen}
        initial={editing}
        onClose={() => {
          setCreateOpen(false);
          setEditing(null);
        }}
        onSubmit={handleSaveCourse}
      />
      <CourseDetailModal classInfo={viewing} onClose={() => setViewing(null)} />
      <ConfirmStatusChangeModal
        classInfo={statusConfirm?.classInfo ?? null}
        targetStatus={statusConfirm?.targetStatus ?? null}
        onClose={() => setStatusConfirm(null)}
        onConfirm={handleConfirmStatusChange}
      />
      <Toast message={toast} />
    </TeacherShell>
  );
}

