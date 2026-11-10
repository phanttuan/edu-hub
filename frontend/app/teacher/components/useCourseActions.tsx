"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Archive, Eye, Loader2, Lock, Pencil, RotateCcw, X } from "lucide-react";
import { createCourse, updateCourse, updateCourseStatus } from "@/lib/api/course-api";
import type { BackendCourseStatus, CourseDto } from "@/lib/types/course";
import { useConfirm, type ConfirmOptions } from "@/components/ui/ConfirmDialog";
import type { KebabMenuItem } from "@/components/ui/KebabMenu";

/** Thao tác theo trạng thái lớp — dùng chung cho dạng lưới và dạng danh sách */
function buildCourseActions(
  course: CourseDto,
  h: {
    open: (c: CourseDto) => void;
    edit: (c: CourseDto) => void;
    changeStatus: (c: CourseDto, target: BackendCourseStatus) => void;
  },
): KebabMenuItem[] {
  const archived = course.status === "ARCHIVED";
  return [
    { label: "Vào khóa học", icon: Eye, onClick: () => h.open(course) },
    { label: "Chỉnh sửa", icon: Pencil, onClick: () => h.edit(course), hidden: archived },
    { label: "Ngừng nhận sinh viên", icon: Lock, onClick: () => h.changeStatus(course, "CLOSED"), hidden: course.status !== "ACTIVE" },
    { label: "Nhận sinh viên trở lại", icon: RotateCcw, onClick: () => h.changeStatus(course, "ACTIVE"), hidden: course.status !== "CLOSED" },
    { label: "Lưu trữ", icon: Archive, tone: "warning", onClick: () => h.changeStatus(course, "ARCHIVED"), hidden: archived },
    { label: "Khôi phục khóa học", icon: RotateCcw, tone: "success", onClick: () => h.changeStatus(course, "ACTIVE"), hidden: !archived },
  ];
}

/**
 * Thao tác của giáo viên với khóa học — dùng chung cho trang "Khóa học" và trang tổng quan để menu 3 chấm
 * trên thẻ khóa học giống hệt nhau ở mọi nơi: vào khóa học, chỉnh sửa, ngừng / nhận sinh viên, lưu trữ, khôi phục.
 *  - `actionsFor(course)`: các mục cho KebabMenu;
 *  - `openCreate()`: mở hộp thoại tạo khóa học mới;
 *  - `modal`: hộp thoại tạo / sửa, đặt một lần trong trang.
 * `notify` hiện thông báo kết quả; `onChanged` tải lại danh sách sau khi thay đổi.
 */
export function useCourseActions({
  notify,
  onChanged,
}: {
  notify: (message: string) => void;
  onChanged: () => void | Promise<void>;
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<CourseDto | null>(null);
  const [courseTitleInput, setCourseTitleInput] = useState("");
  const [courseDescInput, setCourseDescInput] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const handleOpenCreateModal = () => {
    setEditing(null);
    setCourseTitleInput("");
    setCourseDescInput("");
    setModalError(null);
    setCreateOpen(true);
  };

  const handleOpenEditModal = (course: CourseDto) => {
    setEditing(course);
    setCourseTitleInput(course.name);
    setCourseDescInput(course.description ?? "");
    setModalError(null);
    setCreateOpen(true);
  };

  // Lưu tạo mới hoặc chỉnh sửa khóa học
  const handleSaveCourse = async () => {
    const name = courseTitleInput.trim();
    if (!name) {
      setModalError("Vui lòng nhập tên khóa học");
      return;
    }
    const description = courseDescInput.trim() || undefined;

    setIsSaving(true);
    setModalError(null);
    try {
      if (editing) {
        await updateCourse(editing.id, { name, description });
        notify("Đã cập nhật khóa học");
      } else {
        await createCourse({ name, description });
        notify("Đã tạo khóa học mới thành công!");
      }
      setCreateOpen(false);
      setEditing(null);
      await onChanged();
    } catch (err: unknown) {
      const error = err as { message?: string };
      const msg = error?.message || (editing ? "Cập nhật khóa học thất bại" : "Tạo khóa học mới thất bại");
      setModalError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  // Đổi trạng thái lớp theo quy tắc backend: Hoạt động ⇄ Đã đóng, mọi trạng thái → Lưu trữ,
  // Lưu trữ chỉ khôi phục về Hoạt động. Lớp không bị xóa cứng để giữ bài nộp và điểm số.
  const handleChangeStatus = async (course: CourseDto, target: BackendCourseStatus) => {
    const name = <strong className="text-slate-800">{course.name}</strong>;
    const dialogs: Record<string, ConfirmOptions & { done: string }> = {
      CLOSED: {
        tone: "warning",
        icon: Lock,
        title: "Ngừng nhận sinh viên mới?",
        message: (
          <>
            {name} sẽ ngừng nhận sinh viên mới tham gia bằng mã. Sinh viên hiện tại vẫn học và xem nội dung bình thường.
          </>
        ),
        confirmText: "Ngừng nhận sinh viên",
        done: "Đã ngừng nhận sinh viên mới",
      },
      ARCHIVED: {
        tone: "warning",
        title: "Lưu trữ khóa học?",
        message: (
          <>
            {name} sẽ chuyển sang chế độ chỉ đọc: không chỉnh sửa được nội dung, không nhận sinh viên mới. Toàn bộ nội
            dung, bài nộp và điểm số vẫn được giữ nguyên, có thể khôi phục bất cứ lúc nào.
          </>
        ),
        confirmText: "Lưu trữ",
        done: "Đã lưu trữ — chọn bộ lọc \"Đã lưu trữ\" để xem lại hoặc khôi phục",
      },
      ACTIVE:
        course.status === "ARCHIVED"
          ? {
              tone: "primary",
              icon: RotateCcw,
              title: "Khôi phục khóa học?",
              message: <>{name} sẽ hoạt động trở lại: chỉnh sửa được nội dung và nhận sinh viên tham gia bằng mã.</>,
              confirmText: "Khôi phục",
              done: "Đã khôi phục khóa học",
            }
          : {
              tone: "primary",
              icon: RotateCcw,
              title: "Nhận sinh viên trở lại?",
              message: <>Sinh viên có thể tham gia lại {name} bằng mã khóa học.</>,
              confirmText: "Nhận sinh viên",
              done: "Sinh viên đã có thể tham gia bằng mã khóa học",
            },
    };
    const { done, ...dialog } = dialogs[target];
    if (!(await confirm(dialog))) return;
    try {
      await updateCourseStatus(course.id, target);
      notify(done);
      await onChanged();
    } catch (err: unknown) {
      const error = err as { message?: string };
      notify(error?.message || "Không thể thay đổi trạng thái khóa học");
    }
  };

  const handlers = {
    open: (course: CourseDto) => router.push(`/teacher/content/courses/${course.id}`),
    edit: handleOpenEditModal,
    changeStatus: handleChangeStatus,
  };

  const modal = createOpen ? (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
            <button
              type="button"
              aria-label="Đóng"
              tabIndex={-1}
              onClick={() => {
              if (isSaving) return;
              setCreateOpen(false);
              setModalError(null);
            }}
              className="absolute inset-0 cursor-default"
            />
            <div className="relative w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="text-[18px] font-bold text-slate-900">
                  {editing ? "Chỉnh sửa khóa học" : "Tạo khóa học mới"}
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setCreateOpen(false);
                    setModalError(null);
                  }}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 transition"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Thông báo lỗi nằm trực tiếp trên popup */}
              {modalError && (
                <div className="mt-3.5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" />
                  <div className="flex-1 font-medium leading-relaxed">{modalError}</div>
                </div>
              )}

              <div className="mt-4 space-y-3.5">
                <div>
                  <label className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                    Tên khóa học *
                  </label>
                  <input
                    type="text"
                    value={courseTitleInput}
                    onChange={(e) => {
                      setCourseTitleInput(e.target.value);
                      if (modalError) setModalError(null);
                    }}
                    placeholder="VD: Lập trình Web nâng cao..."
                    className="h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                  />
                </div>

                <div>
                  <label className="mb-1.5 block text-[13px] font-semibold text-slate-700">
                    Mô tả
                  </label>
                  <textarea
                    value={courseDescInput}
                    onChange={(e) => setCourseDescInput(e.target.value)}
                    rows={3}
                    maxLength={2000}
                    placeholder="Giới thiệu ngắn về khóa học (không bắt buộc)"
                    className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-blue-500 focus:ring-4 focus:ring-blue-100"
                  />
                </div>
              </div>

              <div className="mt-6 flex justify-end gap-2.5">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => {
                    setCreateOpen(false);
                    setModalError(null);
                  }}
                  className="rounded-lg px-4 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100 disabled:opacity-50"
                >
                  Hủy
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveCourse}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-60 transition"
                >
                  {isSaving && <Loader2 className="h-4 w-4 animate-spin" />}
                  <span>{isSaving ? "Đang lưu..." : "Lưu"}</span>
                </button>
              </div>
            </div>
          </div>
        ) : null;

  return {
    actionsFor: (course: CourseDto) => buildCourseActions(course, handlers),
    openCreate: handleOpenCreateModal,
    modal,
  };
}
