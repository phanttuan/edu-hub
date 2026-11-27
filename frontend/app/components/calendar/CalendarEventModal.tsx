"use client";

import { calendarCourseLabel } from "./calendar-helpers";

import { useEffect, useState } from "react";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import {
  Calendar,
  CheckSquare,
  Globe,
  Link2,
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
  LinkableActivityGroup,
  LinkedActivityType,
} from "@/lib/types/calendar";
import {
  createCalendarEvent,
  fetchLinkableActivities,
  updateCalendarEvent,
} from "@/lib/api/calendar-api";

const LINK_TYPE_LABEL: Record<LinkedActivityType, string> = {
  LESSON: "Bài học",
  ASSIGNMENT: "Bài tập",
  QUIZ: "Đề kiểm tra",
};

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

  // Trạng thái ban đầu tính một lần khi form được mở (component chỉ được gắn khi mở, có `key` theo sự kiện)
  // → không cần effect đổ dữ liệu vào state (tránh render dây chuyền).
  const [init] = useState(() => buildInitialForm({ initialEvent, initialDraft, presetDate, role, courses }));
  // Bàn phím: focus vào form khi mở, Tab chạy vòng trong popup, đóng thì trả focus về nút đã mở
  const dialogRef = useDialogFocus();

  // Tabs (Google Calendar style: Event vs Task)
  const [itemType, setItemType] = useState<CalendarItemType>(init.itemType);

  // Scope (Moodle style: Course vs Personal). Học viên / việc cần làm luôn là PERSONAL → suy ra trực tiếp.
  const [scopeChoice, setScope] = useState<CalendarEventScope>(init.scope);
  const scope: CalendarEventScope = role === "STUDENT" || itemType === "TASK" ? "PERSONAL" : scopeChoice;

  const [title, setTitle] = useState(init.title);
  const [courseId, setCourseId] = useState(init.courseId);
  const [tagCourseId, setTagCourseId] = useState(init.tagCourseId);

  // Dates & Times
  const [startDate, setStartDate] = useState(init.startDate);
  const [startTime, setStartTime] = useState(init.startTime);
  const [durationMode, setDurationMode] = useState<DurationMode>(init.durationMode);
  const [endDate, setEndDate] = useState(init.endDate);
  const [endTime, setEndTime] = useState(init.endTime);
  const [durationMinutes, setDurationMinutes] = useState(init.durationMinutes);

  const [location, setLocation] = useState(init.location);
  const [description, setDescription] = useState(init.description);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Hoạt động liên quan của sự kiện khóa học: "TYPE:id" hoặc "" (không gắn)
  const [linkKey, setLinkKey] = useState(init.linkKey);
  const [linkable, setLinkable] = useState<{ courseId: string; groups: LinkableActivityGroup[] } | null>(null);
  const canLinkActivity = role === "TEACHER" && scope === "COURSE" && Boolean(courseId);

  // Nạp danh sách hoạt động của khóa học đang chọn (chỉ giáo viên, sự kiện khóa học)
  useEffect(() => {
    if (!isOpen || !canLinkActivity) return;
    let active = true;
    fetchLinkableActivities(courseId)
      .then((groups) => {
        if (active) setLinkable({ courseId, groups });
      })
      .catch(() => {
        if (active) setLinkable({ courseId, groups: [] });
      });
    return () => {
      active = false;
    };
  }, [isOpen, canLinkActivity, courseId]);
  const linkGroups = linkable?.courseId === courseId ? linkable.groups : null;

  // Esc để đóng (đồng bộ với các popup khác); không đóng khi đang lưu
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, isSubmitting, onClose]);


  // Không mở form sửa cho sự kiện không có quyền (vd. học viên với sự kiện giáo viên tạo) — máy chủ cũng chặn
  if (!isOpen || (initialEvent && !initialEvent.canEdit)) return null;

  // Hoạt động liên quan gửi lên máy chủ (chỉ sự kiện khóa học)
  const linkPayload = (() => {
    if (scope !== "COURSE") return {};
    if (!linkKey) return { linkedType: null, linkedId: null };
    const [type, id] = linkKey.split(":");
    return { linkedType: type as LinkedActivityType, linkedId: id };
  })();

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
          ...linkPayload,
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
          ...(linkKey ? linkPayload : {}),
        });
        onSuccess(created);
      }
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Có lỗi xảy ra khi lưu lịch. Vui lòng thử lại.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!isSubmitting) onClose();
      }}
    >
      <div
        className="relative flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl bg-white shadow-2xl"
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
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
              Sự kiện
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
              Việc cần làm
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
              // Mở form là gõ tiêu đề được ngay (useDialogFocus ưu tiên phần tử có data-autofocus)
              data-autofocus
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
                Ai nhìn thấy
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
                onChange={(e) => {
                  setCourseId(e.target.value);
                  // Hoạt động cũ thuộc khóa khác → bỏ chọn
                  setLinkKey("");
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              >
                <option value="">-- Chọn khóa học áp dụng --</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {calendarCourseLabel(c)}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Hoạt động liên quan: học viên bấm "Đi tới hoạt động" trong popup để vào thẳng bài */}
          {canLinkActivity && (
            <div>
              <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Link2 className="h-3.5 w-3.5 text-slate-400" />
                  Hoạt động liên quan (tùy chọn)
                </span>
                <span className="text-[11px] font-normal text-slate-400">Học viên đi thẳng tới hoạt động này</span>
              </label>
              <select
                value={linkKey}
                onChange={(e) => setLinkKey(e.target.value)}
                disabled={linkGroups === null}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
              >
                <option value="">{linkGroups === null ? "Đang tải hoạt động..." : "-- Không gắn hoạt động --"}</option>
                {(linkGroups ?? []).map((g) => (
                  <optgroup key={g.moduleTitle} label={g.moduleTitle}>
                    {g.items.map((it) => (
                      <option key={`${it.type}:${it.id}`} value={`${it.type}:${it.id}`}>
                        {LINK_TYPE_LABEL[it.type]} · {it.title}
                        {it.status === "DRAFT" ? " (nháp — học viên chưa thấy)" : ""}
                      </option>
                    ))}
                  </optgroup>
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
                  Khóa học liên quan (tùy chọn)
                </span>
              </label>
              <select
                value={tagCourseId}
                onChange={(e) => setTagCourseId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              >
                <option value="">Không gắn khóa học</option>
                {courses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {calendarCourseLabel(c)}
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
              Thời lượng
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
                <span className="font-medium">Chỉ một mốc giờ</span>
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
                <span className="font-medium">Kéo dài (phút)</span>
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
                            ? "bg-brand text-white"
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
                <span className="font-medium">Đến thời điểm</span>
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

          {/* Footer Actions — dính đáy để form dài vẫn luôn thấy nút Lưu */}
          <div className="sticky -bottom-5 -mx-5 -mb-5 flex items-center justify-end gap-2 border-t border-slate-100 bg-white px-5 py-3">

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
              className="rounded-xl bg-brand px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 transition disabled:opacity-50"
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

// =============================================================================
// Trạng thái ban đầu của form (sửa sự kiện có sẵn / bản nháp từ lịch / tạo mới)
// =============================================================================

const p2 = (n: number) => String(n).padStart(2, "0");
const dateKey = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const timeKey = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;

function buildInitialForm({
  initialEvent,
  initialDraft,
  presetDate,
  role,
  courses,
}: {
  initialEvent?: CalendarEventDto | null;
  initialDraft?: CalendarDraftPayload | null;
  presetDate?: string;
  role: "TEACHER" | "STUDENT";
  courses: CalendarCourseRef[];
}) {
  const today = dateKey(new Date());
  const defaultScope: CalendarEventScope = role === "TEACHER" ? "COURSE" : "PERSONAL";

  if (initialEvent) {
    const s = new Date(initialEvent.startAt);
    const e = new Date(initialEvent.endAt);
    const instant = initialEvent.withoutDuration || s.getTime() === e.getTime();
    const diffMins = Math.round((e.getTime() - s.getTime()) / 60000);
    // Kết thúc cùng ngày → mở lại ở chế độ "Kéo dài (phút)" như lúc tạo; khác ngày → "Đến thời điểm"
    const sameDay = dateKey(s) === dateKey(e);
    const durationMode: DurationMode = instant ? "WITHOUT_DURATION" : sameDay ? "DURATION_MINUTES" : "UNTIL";
    return {
      title: initialEvent.title,
      itemType: initialEvent.itemType,
      scope: initialEvent.scope,
      courseId: initialEvent.courseId ?? "",
      tagCourseId: initialEvent.tagCourseId ?? "",
      startDate: dateKey(s),
      startTime: timeKey(s),
      durationMode,
      endDate: dateKey(e),
      endTime: timeKey(e),
      durationMinutes: !instant && diffMins > 0 ? diffMins : 60,
      location: initialEvent.location ?? "",
      description: initialEvent.description ?? "",
      linkKey: initialEvent.linkedActivity ? `${initialEvent.linkedActivity.type}:${initialEvent.linkedActivity.id}` : "",
    };
  }

  const d = initialDraft ?? {};
  const startDate = d.startDate || presetDate || today;
  return {
    title: d.title ?? "",
    itemType: d.itemType ?? ("EVENT" as CalendarItemType),
    scope: d.scope ?? defaultScope,
    courseId: d.courseId ?? (courses[0]?.id || ""),
    tagCourseId: d.tagCourseId ?? "",
    startDate,
    startTime: d.startTime ?? "08:00",
    durationMode: d.durationMode ?? ("WITHOUT_DURATION" as DurationMode),
    endDate: d.endDate ?? startDate,
    endTime: d.endTime ?? "09:00",
    durationMinutes: d.durationMinutes ?? 60,
    location: d.location ?? "",
    description: d.description ?? "",
    linkKey: "",
  };
}
