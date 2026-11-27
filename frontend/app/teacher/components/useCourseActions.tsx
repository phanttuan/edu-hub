"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Archive, Eye, Flag, KeyRound, Loader2, Pencil, RotateCcw, Trash2, UserCheck, UserX, X } from "lucide-react";
import {
  createCourse,
  deleteCourse,
  regenerateCourseCode,
  updateCourse,
  updateCourseStatus,
} from "@/lib/api/course-api";
import type { BackendCourseStatus, CourseDto } from "@/lib/types/course";
import { useConfirm, type ConfirmOptions } from "@/components/ui/ConfirmDialog";
import type { KebabMenuItem } from "@/components/ui/KebabMenu";

/** Thao tác theo trạng thái khóa học — dùng chung cho dạng lưới và dạng danh sách */
function buildCourseActions(
  course: CourseDto,
  h: {
    open: (c: CourseDto) => void;
    edit: (c: CourseDto) => void;
    changeStatus: (c: CourseDto, target: BackendCourseStatus) => void;
    toggleJoin: (c: CourseDto) => void;
    regenerateCode: (c: CourseDto) => void;
    remove: (c: CourseDto) => void;
  },
): KebabMenuItem[] {
  const archived = course.status === "ARCHIVED";
  const active = course.status === "ACTIVE";
  const joinEnabled = course.joinEnabled !== false;
  // CS-21: nhận học viên (joinEnabled) tách khỏi trạng thái; CLOSED = "Đã kết thúc"
  return [
    { label: "Vào khóa học", icon: Eye, onClick: () => h.open(course) },
    { label: "Chỉnh sửa", icon: Pencil, onClick: () => h.edit(course), hidden: archived },
    { label: "Tạm ngừng nhận học viên", icon: UserX, onClick: () => h.toggleJoin(course), hidden: !active || !joinEnabled },
    { label: "Nhận học viên trở lại", icon: UserCheck, onClick: () => h.toggleJoin(course), hidden: !active || joinEnabled },
    { label: "Đổi mã khóa học", icon: KeyRound, onClick: () => h.regenerateCode(course), hidden: !active },
    { label: "Kết thúc khóa học", icon: Flag, onClick: () => h.changeStatus(course, "CLOSED"), hidden: !active },
    { label: "Mở lại khóa học", icon: RotateCcw, onClick: () => h.changeStatus(course, "ACTIVE"), hidden: course.status !== "CLOSED" },
    { label: "Lưu trữ", icon: Archive, tone: "warning", onClick: () => h.changeStatus(course, "ARCHIVED"), hidden: archived },
    { label: "Khôi phục khóa học", icon: RotateCcw, tone: "success", onClick: () => h.changeStatus(course, "ACTIVE"), hidden: !archived },
    { label: "Xóa khóa học", icon: Trash2, tone: "danger", onClick: () => h.remove(course), hidden: archived },
  ];
}

/**
 * Thao tác của giáo viên với khóa học — dùng chung cho trang "Khóa học" và trang tổng quan để menu 3 chấm
 * trên thẻ khóa học giống hệt nhau ở mọi nơi: vào khóa học, chỉnh sửa, nhận / tạm ngừng nhận học viên, đổi mã,
 * kết thúc, lưu trữ, khôi phục, xóa.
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

  // Đổi trạng thái khóa học theo quy tắc backend (CS-21): Đang diễn ra ⇄ Đã kết thúc, mọi trạng thái → Lưu trữ,
  // Lưu trữ chỉ khôi phục về Đang diễn ra.
  const handleChangeStatus = async (course: CourseDto, target: BackendCourseStatus) => {
    const name = <strong className="text-slate-800">{course.name}</strong>;
    const dialogs: Record<string, ConfirmOptions & { done: string }> = {
      CLOSED: {
        tone: "warning",
        icon: Flag,
        title: "Kết thúc khóa học?",
        message: (
          <>
            {name} sẽ chuyển sang <strong>Đã kết thúc</strong>: không tạo được hoạt động mới và không nhận học viên mới.
            Học viên hiện tại vẫn xem lại nội dung, bài làm và điểm; bạn vẫn chấm bài, sửa điểm và chỉnh nội dung đã có.
            Nếu chỉ muốn khóa mã tham gia, hãy dùng &quot;Tạm ngừng nhận học viên&quot;.
          </>
        ),
        confirmText: "Kết thúc khóa học",
        done: "Khóa học đã chuyển sang Đã kết thúc",
      },
      ARCHIVED: {
        tone: "warning",
        title: "Lưu trữ khóa học?",
        message: (
          <>
            {name} sẽ chuyển sang chế độ chỉ đọc: không chỉnh sửa được nội dung, không nhận học viên mới. Toàn bộ nội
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
              message: <>{name} sẽ hoạt động trở lại: chỉnh sửa được nội dung và nhận học viên tham gia bằng mã.</>,
              confirmText: "Khôi phục",
              done: "Đã khôi phục khóa học",
            }
          : {
              tone: "primary",
              icon: RotateCcw,
              title: "Mở lại khóa học?",
              message: <>{name} sẽ trở lại Đang diễn ra: tạo được hoạt động mới và (nếu đang bật) nhận học viên bằng mã.</>,
              confirmText: "Mở lại",
              done: "Khóa học đã trở lại Đang diễn ra",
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

  /** CS-21: bật / tắt nhận học viên mới bằng mã — không ảnh hưởng học viên hiện tại hay việc giao bài */
  const handleToggleJoin = async (course: CourseDto) => {
    const enable = course.joinEnabled === false;
    const name = <strong className="text-slate-800">{course.name}</strong>;
    const ok = await confirm(
      enable
        ? {
            tone: "primary",
            icon: UserCheck,
            title: "Nhận học viên trở lại?",
            message: <>Học viên có thể tham gia {name} bằng mã khóa học.</>,
            confirmText: "Nhận học viên",
          }
        : {
            tone: "warning",
            icon: UserX,
            title: "Tạm ngừng nhận học viên mới?",
            message: (
              <>
                Mã khóa học của {name} tạm không dùng được để tham gia. Học viên hiện tại vẫn học và nộp bài bình thường,
                bạn vẫn giao bài tập, đề kiểm tra như cũ.
              </>
            ),
            confirmText: "Tạm ngừng",
          },
    );
    if (!ok) return;
    try {
      await updateCourse(course.id, { joinEnabled: enable });
      notify(enable ? "Học viên đã có thể tham gia bằng mã khóa học" : "Đã tạm ngừng nhận học viên mới");
      await onChanged();
    } catch (err) {
      notify((err as Error)?.message || "Không thể thay đổi việc nhận học viên");
    }
  };

  /** CS-22: đổi mã khi mã bị lộ — mã cũ hết hiệu lực ngay */
  const handleRegenerateCode = async (course: CourseDto) => {
    const ok = await confirm({
      tone: "warning",
      icon: KeyRound,
      title: "Đổi mã khóa học?",
      message: (
        <>
          Mã hiện tại <strong className="font-mono text-slate-800">{course.courseCode}</strong> sẽ hết hiệu lực ngay. Học
          viên đang học không bị ảnh hưởng; người chưa tham gia cần mã mới.
        </>
      ),
      confirmText: "Đổi mã",
    });
    if (!ok) return;
    try {
      const updated = await regenerateCourseCode(course.id);
      notify(`Mã khóa học mới: ${updated.courseCode}`);
      await onChanged();
    } catch (err) {
      notify((err as Error)?.message || "Không đổi được mã khóa học");
    }
  };

  /** CS-22: xóa khóa tạo nhầm — máy chủ từ chối (409) nếu đã có dữ liệu học tập */
  const handleDelete = async (course: CourseDto) => {
    const ok = await confirm({
      tone: "danger",
      icon: Trash2,
      title: "Xóa khóa học?",
      message: (
        <>
          <strong className="text-slate-800">{course.name}</strong> cùng toàn bộ chủ đề, học liệu và hoạt động sẽ bị xóa
          vĩnh viễn. Chỉ xóa được khóa chưa có bài nộp, lượt làm, điểm hay tiến độ của học viên — khóa đã dùng thì hãy
          kết thúc hoặc lưu trữ.
        </>
      ),
      confirmText: "Xóa vĩnh viễn",
    });
    if (!ok) return;
    try {
      await deleteCourse(course.id);
      notify("Đã xóa khóa học");
      await onChanged();
    } catch (err) {
      notify((err as Error)?.message || "Không xóa được khóa học");
    }
  };

  const handlers = {
    open: (course: CourseDto) => router.push(`/teacher/content/courses/${course.id}`),
    edit: handleOpenEditModal,
    changeStatus: handleChangeStatus,
    toggleJoin: handleToggleJoin,
    regenerateCode: handleRegenerateCode,
    remove: handleDelete,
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
                  className="inline-flex items-center gap-2 rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white shadow-xs hover:bg-blue-700 disabled:opacity-60 transition"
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
