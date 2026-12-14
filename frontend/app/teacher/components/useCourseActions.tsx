"use client";

import { useId, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, Archive, Eye, Flag, KeyRound, Pencil, RotateCcw, Trash2, UserCheck, UserX } from "lucide-react";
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
import { Button, Dialog } from "@/components/ui";
import { toast } from "@/components/ui/Toast";

/** Thông báo kết quả thao tác — mặc định hiện bằng `toast` chung (NC-C2) */
export type CourseActionNotify = (message: string, tone?: "success" | "error") => void;

const defaultNotify: CourseActionNotify = (message, tone = "success") =>
  tone === "error" ? toast.error(message) : toast.success(message);
import { useI18n, type TranslateFn } from "@/lib/i18n";
import { htmlToPlainText } from "@/lib/rich-html";

function buildCourseActions(
  course: CourseDto,
  t: TranslateFn,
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
  return [
    { label: t("courseList.actions.open"), icon: Eye, onClick: () => h.open(course) },
    { label: t("courseList.actions.edit"), icon: Pencil, onClick: () => h.edit(course), hidden: archived },
    { label: t("courseList.actions.pauseJoin"), icon: UserX, onClick: () => h.toggleJoin(course), hidden: !active || !joinEnabled },
    { label: t("courseList.actions.resumeJoin"), icon: UserCheck, onClick: () => h.toggleJoin(course), hidden: !active || joinEnabled },
    { label: t("courseList.actions.regenerateCode"), icon: KeyRound, onClick: () => h.regenerateCode(course), hidden: !active },
    { label: t("courseList.actions.closeCourse"), icon: Flag, onClick: () => h.changeStatus(course, "CLOSED"), hidden: !active },
    { label: t("courseList.actions.reopenCourse"), icon: RotateCcw, onClick: () => h.changeStatus(course, "ACTIVE"), hidden: course.status !== "CLOSED" },
    { label: t("courseList.actions.archive"), icon: Archive, tone: "warning", onClick: () => h.changeStatus(course, "ARCHIVED"), hidden: archived },
    { label: t("courseList.actions.restore"), icon: RotateCcw, tone: "success", onClick: () => h.changeStatus(course, "ACTIVE"), hidden: !archived },
    { label: t("courseList.actions.delete"), icon: Trash2, tone: "danger", onClick: () => h.remove(course), hidden: archived },
  ];
}

export function useCourseActions({
  notify = defaultNotify,
  onChanged,
}: {
  /** Tùy chọn — bỏ trống để dùng thông báo nổi chung */
  notify?: CourseActionNotify;
  onChanged: () => void | Promise<void>;
}) {
  const formId = useId();
  const router = useRouter();
  const confirm = useConfirm();
  const { t } = useI18n();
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
    setCourseDescInput(htmlToPlainText(course.description));
    setModalError(null);
    setCreateOpen(true);
  };

  const handleSaveCourse = async () => {
    const name = courseTitleInput.trim();
    if (!name) {
      setModalError(t("courseList.actions.errNameRequired"));
      return;
    }
    const description = courseDescInput.trim() || undefined;

    setIsSaving(true);
    setModalError(null);
    try {
      if (editing) {
        await updateCourse(editing.id, { name, description });
        notify(t("courseList.actions.toastUpdated"));
      } else {
        await createCourse({ name, description });
        notify(t("courseList.actions.toastCreated"));
      }
      setCreateOpen(false);
      setEditing(null);
      await onChanged();
    } catch (err: unknown) {
      const error = err as { message?: string };
      const msg = error?.message || (editing ? t("courseList.actions.errUpdateFailed") : t("courseList.actions.errCreateFailed"));
      setModalError(msg);
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangeStatus = async (course: CourseDto, target: BackendCourseStatus) => {
    const name = <strong className="text-slate-800">{course.name}</strong>;
    const dialogs: Record<string, ConfirmOptions & { done: string }> = {
      CLOSED: {
        tone: "warning",
        icon: Flag,
        title: t("courseList.actions.closeTitle"),
        message: (
          <>
            {name} {t("courseList.actions.closeBodyPrefix")}{" "}
            <strong>{t("courseList.actions.closeBodyStatus")}</strong>
            {t("courseList.actions.closeBodySuffix")}
          </>
        ),
        confirmText: t("courseList.actions.closeConfirm"),
        done: t("courseList.actions.closeDone"),
      },
      ARCHIVED: {
        tone: "warning",
        title: t("courseList.actions.archiveTitle"),
        message: (
          <>
            {name} {t("courseList.actions.archiveBodySuffix")}
          </>
        ),
        confirmText: t("courseList.actions.archiveConfirm"),
        done: t("courseList.actions.archiveDone"),
      },
      ACTIVE:
        course.status === "ARCHIVED"
          ? {
              tone: "primary",
              icon: RotateCcw,
              title: t("courseList.actions.restoreTitle"),
              message: (
                <>
                  {name} {t("courseList.actions.restoreBodySuffix")}
                </>
              ),
              confirmText: t("courseList.actions.restoreConfirm"),
              done: t("courseList.actions.restoreDone"),
            }
          : {
              tone: "primary",
              icon: RotateCcw,
              title: t("courseList.actions.reopenTitle"),
              message: (
                <>
                  {name} {t("courseList.actions.reopenBodySuffix")}
                </>
              ),
              confirmText: t("courseList.actions.reopenConfirm"),
              done: t("courseList.actions.reopenDone"),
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
      notify(error?.message || t("courseList.actions.errStatusFailed"), "error");
    }
  };

  const handleToggleJoin = async (course: CourseDto) => {
    const enable = course.joinEnabled === false;
    const name = <strong className="text-slate-800">{course.name}</strong>;
    const ok = await confirm(
      enable
        ? {
            tone: "primary",
            icon: UserCheck,
            title: t("courseList.actions.resumeJoinTitle"),
            message: (
              <>
                {t("courseList.actions.resumeJoinBodyPrefix")} {name} {t("courseList.actions.resumeJoinBodySuffix")}
              </>
            ),
            confirmText: t("courseList.actions.resumeJoinConfirm"),
          }
        : {
            tone: "warning",
            icon: UserX,
            title: t("courseList.actions.pauseJoinTitle"),
            message: (
              <>
                {t("courseList.actions.pauseJoinBodyPrefix")} {name} {t("courseList.actions.pauseJoinBodySuffix")}
              </>
            ),
            confirmText: t("courseList.actions.pauseJoinConfirm"),
          },
    );
    if (!ok) return;
    try {
      await updateCourse(course.id, { joinEnabled: enable });
      notify(enable ? t("courseList.actions.resumeJoinDone") : t("courseList.actions.pauseJoinDone"));
      await onChanged();
    } catch (err) {
      notify((err as Error)?.message || t("courseList.actions.errJoinFailed"), "error");
    }
  };

  const handleRegenerateCode = async (course: CourseDto) => {
    const ok = await confirm({
      tone: "warning",
      icon: KeyRound,
      title: t("courseList.actions.regenTitle"),
      message: (
        <>
          {t("courseList.actions.regenBodyPrefix")}{" "}
          <strong className="font-mono text-slate-800">{course.courseCode}</strong>{" "}
          {t("courseList.actions.regenBodySuffix")}
        </>
      ),
      confirmText: t("courseList.actions.regenConfirm"),
    });
    if (!ok) return;
    try {
      const updated = await regenerateCourseCode(course.id);
      notify(t("courseList.actions.regenDone", { code: updated.courseCode }));
      await onChanged();
    } catch (err) {
      notify((err as Error)?.message || t("courseList.actions.errRegenFailed"), "error");
    }
  };

  const handleDelete = async (course: CourseDto) => {
    const ok = await confirm({
      tone: "danger",
      icon: Trash2,
      title: t("courseList.actions.deleteTitle"),
      message: (
        <>
          <strong className="text-slate-800">{course.name}</strong> {t("courseList.actions.deleteBodySuffix")}
        </>
      ),
      confirmText: t("courseList.actions.deleteConfirm"),
    });
    if (!ok) return;
    try {
      await deleteCourse(course.id);
      notify(t("courseList.actions.deleteDone"));
      await onChanged();
    } catch (err) {
      notify((err as Error)?.message || t("courseList.actions.errDeleteFailed"), "error");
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

  const closeModal = () => {
    if (isSaving) return;
    setCreateOpen(false);
    setModalError(null);
  };

  // NC-C2: hộp thoại tạo / sửa khóa học dùng `Dialog` chung (giữ tiêu điểm, Esc, trả tiêu điểm về nút đã mở)
  const modal = (
    <Dialog
      open={createOpen}
      onClose={closeModal}
      dismissible={!isSaving}
      size="sm"
      title={editing ? t("courseList.actions.modalEditTitle") : t("courseList.actions.modalCreateTitle")}
      footer={
        <>
          <Button variant="ghost" disabled={isSaving} onClick={closeModal}>
            {t("courseList.actions.cancel")}
          </Button>
          <Button type="submit" form={`${formId}-form`} loading={isSaving}>
            {isSaving ? t("courseList.actions.saving") : t("courseList.actions.save")}
          </Button>
        </>
      }
    >
      <form
        id={`${formId}-form`}
        onSubmit={(e) => {
          e.preventDefault();
          void handleSaveCourse();
        }}
      >
        {modalError && (
          <div role="alert" className="mb-3.5 flex items-start gap-2.5 rounded-xl border border-red-200 bg-danger-soft p-3 text-[13px] text-red-700">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-500" aria-hidden />
            <div className="flex-1 font-medium leading-relaxed">{modalError}</div>
          </div>
        )}

        <div className="space-y-3.5">
          <div>
            <label htmlFor={`${formId}-name`} className="mb-1.5 block text-[13px] font-semibold text-slate-700">
              {t("courseList.actions.fieldName")}
            </label>
            <input
              id={`${formId}-name`}
              type="text"
              data-autofocus
              value={courseTitleInput}
              onChange={(e) => {
                setCourseTitleInput(e.target.value);
                if (modalError) setModalError(null);
              }}
              placeholder={t("courseList.actions.fieldNamePlaceholder")}
              className="h-11 w-full rounded-lg border border-slate-300 px-3.5 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/15"
            />
          </div>

          <div>
            <label htmlFor={`${formId}-desc`} className="mb-1.5 block text-[13px] font-semibold text-slate-700">
              {t("courseList.actions.fieldDesc")}
            </label>
            <textarea
              id={`${formId}-desc`}
              value={courseDescInput}
              onChange={(e) => setCourseDescInput(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder={t("courseList.actions.fieldDescPlaceholder")}
              className="w-full rounded-lg border border-slate-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand focus:ring-4 focus:ring-brand/15"
            />
          </div>
        </div>
      </form>
    </Dialog>
  );

  return {
    actionsFor: (course: CourseDto) => buildCourseActions(course, t, handlers),
    openCreate: handleOpenCreateModal,
    modal,
  };
}
