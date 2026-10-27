"use client";

import { useState } from "react";
import {
  Calendar,
  CheckCircle2,
  Circle,
  Clock,
  Edit2,
  Globe,
  Lock,
  MapPin,
  Tag,
  Trash2,
  X,
} from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import {
  deleteCalendarEvent,
  updateCalendarEvent,
} from "@/lib/api/calendar-api";

interface CalendarEventDetailModalProps {
  event: CalendarEventDto | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (event: CalendarEventDto) => void;
  onDeleted: (eventId: string) => void;
  onTaskToggled?: (updated: CalendarEventDto) => void;
}

export default function CalendarEventDetailModal({
  event,
  isOpen,
  onClose,
  onEdit,
  onDeleted,
  onTaskToggled,
}: CalendarEventDetailModalProps) {
  const [isDeleting, setIsDeleting] = useState(false);
  const [isToggling, setIsToggling] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen || !event) return null;

  const start = new Date(event.startAt);
  const end = new Date(event.endAt);

  const fmtDate = (d: Date) =>
    `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
  const fmtTime = (d: Date) =>
    `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

  const timeString = event.withoutDuration || start.getTime() === end.getTime()
    ? `${fmtTime(start)}, ngày ${fmtDate(start)}`
    : fmtDate(start) === fmtDate(end)
      ? `${fmtTime(start)} - ${fmtTime(end)}, ngày ${fmtDate(start)}`
      : `${fmtTime(start)} (${fmtDate(start)}) - ${fmtTime(end)} (${fmtDate(end)})`;

  const handleToggleTask = async () => {
    if (!event || event.itemType !== "TASK" || isToggling) return;
    try {
      setIsToggling(true);
      setError(null);
      const updated = await updateCalendarEvent(event.id, {
        isCompleted: !event.isCompleted,
      });
      onTaskToggled?.(updated);
    } catch (err: any) {
      setError(err?.message || "Không thể cập nhật trạng thái");
    } finally {
      setIsToggling(false);
    }
  };

  const handleDelete = async () => {
    if (!event || isDeleting) return;
    try {
      setIsDeleting(true);
      setError(null);
      await deleteCalendarEvent(event.id);
      onDeleted(event.id);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Không thể hủy sự kiện");
    } finally {
      setIsDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="relative flex max-h-[90vh] w-full max-w-md flex-col rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 p-5 pb-3">
          <div className="flex items-center gap-2">
            {event.sourceType === "ASSIGNMENT_DEADLINE" ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-xs font-semibold text-red-600">
                Hạn nộp bài tập
              </span>
            ) : event.sourceType === "QUIZ_DEADLINE" ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-purple-50 px-2 py-0.5 text-xs font-semibold text-purple-700">
                Hạn kiểm tra
              </span>
            ) : event.scope === "COURSE" ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-700">
                <Globe className="h-3 w-3" />
                Sự kiện khóa học
              </span>
            ) : event.itemType === "TASK" ? (
              <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">
                <Lock className="h-3 w-3" />
                Việc cần làm cá nhân
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-indigo-700">
                <Lock className="h-3 w-3" />
                Lịch tự học cá nhân
              </span>
            )}

            {event.itemType === "TASK" && (
              <span
                className={`rounded-md px-1.5 py-0.5 text-[11px] font-medium ${
                  event.isCompleted
                    ? "bg-slate-100 text-slate-500"
                    : "bg-amber-50 text-amber-700"
                }`}
              >
                {event.isCompleted ? "Đã xong" : "Chưa hoàn thành"}
              </span>
            )}
          </div>

          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {/* Title & Quick Task Complete Toggle */}
          <div className="flex items-start gap-3">
            {event.itemType === "TASK" && event.canEdit && (
              <button
                type="button"
                onClick={handleToggleTask}
                disabled={isToggling}
                className="mt-0.5 shrink-0 text-slate-400 hover:text-emerald-600 transition"
                title={
                  event.isCompleted
                    ? "Đánh dấu chưa hoàn thành"
                    : "Đánh dấu đã hoàn thành"
                }
              >
                {event.isCompleted ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                ) : (
                  <Circle className="h-5 w-5 text-slate-400 hover:text-emerald-600" />
                )}
              </button>
            )}

            <h3
              className={`text-base font-bold text-slate-800 ${
                event.isCompleted ? "line-through text-slate-400" : ""
              }`}
            >
              {event.title}
            </h3>
          </div>

          {/* Time */}
          <div className="flex items-center gap-2.5 text-xs text-slate-600">
            <Clock className="h-4 w-4 text-slate-400 shrink-0" />
            <span className="font-medium">{timeString}</span>
          </div>

          {/* Course Info */}
          {event.scope === "COURSE" && event.course && (
            <div className="flex items-center gap-2.5 text-xs text-slate-600">
              <Globe className="h-4 w-4 text-blue-500 shrink-0" />
              <span>
                Khóa học:{" "}
                <strong className="text-slate-800">
                  {event.course.courseCode} - {event.course.name}
                </strong>
              </span>
            </div>
          )}

          {/* Tag Course Info */}
          {event.scope === "PERSONAL" && event.tagCourse && (
            <div className="flex items-center gap-2.5 text-xs text-slate-600">
              <Tag className="h-4 w-4 text-emerald-500 shrink-0" />
              <span>
                Thẻ môn học:{" "}
                <strong className="text-slate-800">
                  {event.tagCourse.courseCode} - {event.tagCourse.name}
                </strong>
              </span>
            </div>
          )}

          {/* Location */}
          {event.location && (
            <div className="flex items-start gap-2.5 text-xs text-slate-600">
              <MapPin className="h-4 w-4 text-slate-400 shrink-0 mt-0.5" />
              <span>{event.location}</span>
            </div>
          )}

          {/* Description */}
          {event.description && (
            <div className="rounded-xl bg-slate-50 p-3 text-xs text-slate-700 leading-relaxed whitespace-pre-wrap">
              {event.description}
            </div>
          )}

          {/* Confirmation Box for Deletion */}
          {confirmDelete && (
            <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-3.5 space-y-2">
              <p className="text-xs font-semibold text-rose-800">
                Bạn có chắc chắn muốn hủy sự kiện này không?
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={isDeleting}
                  className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 transition"
                >
                  {isDeleting ? "Đang hủy..." : "Xác nhận hủy"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 transition"
                >
                  Không
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex items-center justify-between border-t border-slate-100 p-4">
          <div>
            {event.canEdit && event.sourceType === "MANUAL" && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Hủy sự kiện
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {event.canEdit && event.sourceType === "MANUAL" && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(event);
                }}
                className="flex items-center gap-1.5 rounded-xl border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition"
              >
                <Edit2 className="h-3.5 w-3.5" />
                Chỉnh sửa
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 transition"
            >
              Đóng
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
