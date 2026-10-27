"use client";

import { useEffect, useState } from "react";
import {
  Calendar,
  CheckSquare,
  Clock,
  Globe,
  Lock,
  MapPin,
  Tag,
  X,
} from "lucide-react";
import type {
  CalendarCourseRef,
  CalendarEventDto,
  CalendarEventScope,
  CalendarItemType,
  DurationMode,
} from "@/lib/types/calendar";
import {
  createCalendarEvent,
  updateCalendarEvent,
} from "@/lib/api/calendar-api";

export interface CalendarDraftPayload {
  title?: string;
  itemType?: CalendarItemType;
  scope?: CalendarEventScope;
  courseId?: string | null;
  tagCourseId?: string | null;
  startDate?: string;
  startTime?: string;
  endDate?: string;
  endTime?: string;
  durationMode?: DurationMode;
  durationMinutes?: number;
  location?: string | null;
  description?: string | null;
}

interface CalendarEventModalProps {
  isOpen: boolean;
  onClose: () => void;
  role: "TEACHER" | "STUDENT";
  courses: CalendarCourseRef[];
  initialEvent?: CalendarEventDto | null;
  initialDraft?: CalendarDraftPayload | null;
  presetDate?: string;
  onSuccess: (event: CalendarEventDto) => void;
}

export default function CalendarEventModal({
  isOpen,
  onClose,
  role,
  courses,
  initialEvent,
  initialDraft,
  presetDate,
  onSuccess,
}: CalendarEventModalProps) {
  const isEditing = Boolean(initialEvent);

  // Tabs (Google Calendar style: Event vs Task)
  const [itemType, setItemType] = useState<CalendarItemType>("EVENT");

  // Scope (Moodle style: Course vs Personal)
  const [scope, setScope] = useState<CalendarEventScope>("COURSE");

  const [title, setTitle] = useState("");
  const [courseId, setCourseId] = useState("");
  const [tagCourseId, setTagCourseId] = useState("");

  // Dates & Times
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("08:00");
  const [durationMode, setDurationMode] = useState<DurationMode>("WITHOUT_DURATION");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("09:00");
  const [durationMinutes, setDurationMinutes] = useState(60);

  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Reset or populate state whenever modal opens or initialEvent changes
  useEffect(() => {
    if (!isOpen) return;
    setError(null);

    if (initialEvent) {
      setTitle(initialEvent.title);
      setItemType(initialEvent.itemType);
      setScope(initialEvent.scope);
      setCourseId(initialEvent.courseId ?? "");
      setTagCourseId(initialEvent.tagCourseId ?? "");
      setLocation(initialEvent.location ?? "");
      setDescription(initialEvent.description ?? "");

      const s = new Date(initialEvent.startAt);
      const e = new Date(initialEvent.endAt);
      const sY = s.getFullYear();
      const sM = String(s.getMonth() + 1).padStart(2, "0");
      const sD = String(s.getDate()).padStart(2, "0");
      const sH = String(s.getHours()).padStart(2, "0");
      const sMin = String(s.getMinutes()).padStart(2, "0");
      setStartDate(`${sY}-${sM}-${sD}`);
      setStartTime(`${sH}:${sMin}`);

      const eY = e.getFullYear();
      const eM = String(e.getMonth() + 1).padStart(2, "0");
      const eD = String(e.getDate()).padStart(2, "0");
      const eH = String(e.getHours()).padStart(2, "0");
      const eMin = String(e.getMinutes()).padStart(2, "0");
      setEndDate(`${eY}-${eM}-${eD}`);
      setEndTime(`${eH}:${eMin}`);

      if (initialEvent.withoutDuration || s.getTime() === e.getTime()) {
        setDurationMode("WITHOUT_DURATION");
      } else {
        setDurationMode("UNTIL");
        const diffMins = Math.round((e.getTime() - s.getTime()) / 60000);
        if (diffMins > 0) setDurationMinutes(diffMins);
      }
    } else if (initialDraft) {
      const now = new Date();
      const dStr = initialDraft.startDate || presetDate || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      setTitle(initialDraft.title ?? "");
      setItemType(initialDraft.itemType ?? "EVENT");
      setScope(initialDraft.scope ?? (role === "TEACHER" ? "COURSE" : "PERSONAL"));
      setCourseId(initialDraft.courseId ?? (courses[0]?.id || ""));
      setTagCourseId(initialDraft.tagCourseId ?? "");
      setStartDate(dStr);
      setStartTime(initialDraft.startTime ?? "08:00");
      setDurationMode(initialDraft.durationMode ?? "WITHOUT_DURATION");
      setEndDate(initialDraft.endDate ?? dStr);
      setEndTime(initialDraft.endTime ?? "09:00");
      setDurationMinutes(initialDraft.durationMinutes ?? 60);
      setLocation(initialDraft.location ?? "");
      setDescription(initialDraft.description ?? "");
    } else {
      const now = new Date();
      const dStr = presetDate || `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
      setTitle("");
      setItemType("EVENT");
      setScope(role === "TEACHER" ? "COURSE" : "PERSONAL");
      setCourseId(courses[0]?.id || "");
      setTagCourseId("");
      setStartDate(dStr);
      setStartTime("08:00");
      setDurationMode("WITHOUT_DURATION");
      setEndDate(dStr);
      setEndTime("09:00");
      setDurationMinutes(60);
      setLocation("");
      setDescription("");
    }
  }, [isOpen, initialEvent, initialDraft, presetDate, role, courses]);

  // If Student or Task, lock scope to PERSONAL
  useEffect(() => {
    if (role === "STUDENT" || itemType === "TASK") {
      setScope("PERSONAL");
    }
  }, [role, itemType]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError("Vui lòng nhập tiêu đề");
      return;
    }

    if (scope === "COURSE" && !courseId) {
      setError("Vui lòng chọn khóa học cho sự kiện khóa học");
      return;
    }

    const startIso = new Date(`${startDate}T${startTime}:00`).toISOString();
    let endIso: string | undefined = undefined;
    let withoutDuration = false;
    let computedDurationMinutes: number | undefined = undefined;

    if (durationMode === "WITHOUT_DURATION") {
      withoutDuration = true;
    } else if (durationMode === "UNTIL") {
      endIso = new Date(`${endDate || startDate}T${endTime}:00`).toISOString();
      if (new Date(endIso).getTime() < new Date(startIso).getTime()) {
        setError("Thời gian kết thúc không được sớm hơn thời gian bắt đầu");
        return;
      }
    } else if (durationMode === "DURATION_MINUTES") {
      computedDurationMinutes = durationMinutes;
    }

    try {
      setIsSubmitting(true);
      if (isEditing && initialEvent) {
        const updated = await updateCalendarEvent(initialEvent.id, {
          title: title.trim(),
          scope,
          itemType,
          courseId: scope === "COURSE" ? courseId : null,
          tagCourseId: scope === "PERSONAL" && tagCourseId ? tagCourseId : null,
          startAt: startIso,
          endAt: durationMode === "UNTIL" ? endIso : undefined,
          withoutDuration,
          durationMinutes: computedDurationMinutes,
          location: itemType === "EVENT" ? location.trim() : null,
          description: description.trim() || null,
        });
        onSuccess(updated);
      } else {
        const created = await createCalendarEvent({
          title: title.trim(),
          scope,
          itemType,
          courseId: scope === "COURSE" ? courseId : null,
          tagCourseId: scope === "PERSONAL" && tagCourseId ? tagCourseId : null,
          startAt: startIso,
          endAt: durationMode === "UNTIL" ? endIso : undefined,
          withoutDuration,
          durationMinutes: computedDurationMinutes,
          location: itemType === "EVENT" ? location.trim() : null,
          description: description.trim() || null,
        });
        onSuccess(created);
      }
      onClose();
    } catch (err: any) {
      setError(err?.message || "Có lỗi xảy ra khi lưu lịch. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs">
      <div className="relative flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl">
        {/* Header with Segmented Tabs */}
        <div className="border-b border-slate-100 p-5 pb-3">
          <div className="flex items-center justify-between pb-3">
            <h2 className="text-lg font-bold text-slate-800">
              {isEditing
                ? itemType === "TASK"
                  ? "Sửa việc cần làm"
                  : "Sửa sự kiện"
                : "Thêm vào lịch"}
            </h2>
            <button
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Google Calendar style Segmented Tabs */}
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => setItemType("EVENT")}
              className={`flex items-center justify-center gap-2 rounded-lg py-1.5 text-xs font-semibold transition ${
                itemType === "EVENT"
                  ? "bg-white text-blue-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Calendar className="h-4 w-4" />
              Sự kiện (Event)
            </button>
            <button
              type="button"
              onClick={() => {
                setItemType("TASK");
                setScope("PERSONAL");
              }}
              className={`flex items-center justify-center gap-2 rounded-lg py-1.5 text-xs font-semibold transition ${
                itemType === "TASK"
                  ? "bg-white text-emerald-600 shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <CheckSquare className="h-4 w-4" />
              Việc cần làm (Task)
            </button>
          </div>
        </div>

        {/* Scrollable Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          {/* Title Input */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {itemType === "TASK" ? "Việc cần hoàn thành *" : "Tiêu đề sự kiện *"}
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                itemType === "TASK"
                  ? "VD: Tự giải đề thi thử trắc nghiệm"
                  : "VD: Buổi ôn tập trực tuyến chương 2"
              }
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
            />
          </div>

          {/* Scope Selector: Only for Teacher creating/editing an Event */}
          {role === "TEACHER" && itemType === "EVENT" ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
              <label className="mb-2 block text-xs font-semibold text-slate-700">
                Phạm vi hiển thị (Scope)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <label
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 text-xs font-medium transition ${
                    scope === "COURSE"
                      ? "border-blue-500 bg-blue-50/50 text-blue-800"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="scope"
                    value="COURSE"
                    checked={scope === "COURSE"}
                    onChange={() => setScope("COURSE")}
                    className="text-blue-600"
                  />
                  <Globe className="h-4 w-4 text-blue-600 shrink-0" />
                  <div>
                    <p className="font-semibold">Khóa học</p>
                    <p className="text-[11px] text-slate-500">Cả lớp đều thấy</p>
                  </div>
                </label>

                <label
                  className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 text-xs font-medium transition ${
                    scope === "PERSONAL"
                      ? "border-emerald-500 bg-emerald-50/50 text-emerald-800"
                      : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                  }`}
                >
                  <input
                    type="radio"
                    name="scope"
                    value="PERSONAL"
                    checked={scope === "PERSONAL"}
                    onChange={() => setScope("PERSONAL")}
                    className="text-emerald-600"
                  />
                  <Lock className="h-4 w-4 text-emerald-600 shrink-0" />
                  <div>
                    <p className="font-semibold">Cá nhân</p>
                    <p className="text-[11px] text-slate-500">Chỉ mình tôi thấy</p>
                  </div>
                </label>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-700">
              <Lock className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>
                {itemType === "TASK"
                  ? "Việc cần làm cá nhân — chỉ hiển thị trong lịch của bạn."
                  : "Lịch tự học cá nhân — chỉ hiển thị trong lịch của bạn."}
              </span>
            </div>
          )}

          {/* Course Selection when scope === COURSE */}
          {scope === "COURSE" && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Chọn khóa học *
              </label>
              <select
                required
                value={courseId}
                onChange={(e) => setCourseId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              >
                <option value="">-- Chọn khóa học áp dụng --</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.courseCode} - {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Optional Tag Course when scope === PERSONAL */}
          {scope === "PERSONAL" && (
            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5 text-slate-400" />
                  Gắn thẻ khóa học liên quan (tùy chọn)
                </span>
                <span className="text-[11px] font-normal text-slate-400">
                  Chỉ mình bạn thấy
                </span>
              </label>
              <select
                value={tagCourseId}
                onChange={(e) => setTagCourseId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              >
                <option value="">Không gắn thẻ môn học</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.courseCode} - {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Date & Start Time */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Ngày bắt đầu *
              </label>
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  if (durationMode === "UNTIL" && (!endDate || endDate < e.target.value)) {
                    setEndDate(e.target.value);
                  }
                }}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Giờ bắt đầu *
              </label>
              <input
                type="time"
                required
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
            </div>
          </div>

          {/* Duration Modes (Moodle style) */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
            <label className="mb-2 block text-xs font-semibold text-slate-700">
              Thời lượng (Duration)
            </label>
            <div className="space-y-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="radio"
                  name="durationMode"
                  value="WITHOUT_DURATION"
                  checked={durationMode === "WITHOUT_DURATION"}
                  onChange={() => setDurationMode("WITHOUT_DURATION")}
                  className="text-blue-600"
                />
                <span className="font-medium">Không có thời lượng</span>
                <span className="text-slate-400">
                  (mốc thời điểm, endAt = startAt)
                </span>
              </label>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="radio"
                  name="durationMode"
                  value="DURATION_MINUTES"
                  checked={durationMode === "DURATION_MINUTES"}
                  onChange={() => setDurationMode("DURATION_MINUTES")}
                  className="text-blue-600"
                />
                <span className="font-medium">Thời lượng tính theo phút</span>
              </label>

              {durationMode === "DURATION_MINUTES" && (
                <div className="ml-5 mt-1.5 flex flex-wrap items-center gap-2">
                  <input
                    type="number"
                    min={1}
                    max={10080}
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Number(e.target.value))}
                    className="w-24 rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden"
                  />
                  <span className="text-xs text-slate-500">phút</span>
                  <div className="flex gap-1">
                    {[30, 45, 60, 90, 120].map((mins) => (
                      <button
                        key={mins}
                        type="button"
                        onClick={() => setDurationMinutes(mins)}
                        className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                          durationMinutes === mins
                            ? "bg-blue-600 text-white"
                            : "bg-white border border-slate-200 text-slate-600 hover:bg-slate-100"
                        }`}
                      >
                        {mins}p
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                <input
                  type="radio"
                  name="durationMode"
                  value="UNTIL"
                  checked={durationMode === "UNTIL"}
                  onChange={() => setDurationMode("UNTIL")}
                  className="text-blue-600"
                />
                <span className="font-medium">Đến thời điểm (Until)</span>
              </label>

              {durationMode === "UNTIL" && (
                <div className="ml-5 mt-1.5 grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden"
                  />
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-800 focus:border-blue-500 focus:outline-hidden"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Location field (only shown for EVENT) */}
          {itemType === "EVENT" && (
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                Địa điểm / Link phòng học (tùy chọn)
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="VD: Phòng B203 hoặc https://meet.google.com/..."
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
            </div>
          )}

          {/* Description */}
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              Mô tả chi tiết / Ghi chú (tùy chọn)
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="VD: Nhắc nhở tài liệu cần chuẩn bị trước buổi học..."
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
            />
          </div>

          {/* Footer Actions */}
          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl bg-blue-600 px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 transition disabled:opacity-50"
            >
              {isSubmitting
                ? "Đang lưu..."
                : isEditing
                  ? "Cập nhật"
                  : "Lưu vào lịch"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
