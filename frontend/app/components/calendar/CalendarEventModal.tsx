"use client";

import { useId, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Calendar, CheckSquare, Globe, Link2, Lock, MapPin, Tag } from "lucide-react";
import type {
  CalendarCourseRef,
  CalendarEventDto,
  CalendarEventScope,
  CalendarItemType,
  CreateCalendarEventPayload,
  DurationMode,
  LinkedActivityType,
} from "@/lib/types/calendar";
import { createCalendarEvent, fetchLinkableActivities, updateCalendarEvent } from "@/lib/api/calendar-api";
import { Button, Dialog } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import { calendarCourseLabel } from "./calendar-helpers";
import { buildInitialForm, type CalendarDraftPayload } from "./calendar-form";

export type { CalendarDraftPayload } from "./calendar-form";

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

const inputCls =
  "w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800 focus:border-brand focus:outline-hidden focus:ring-1 focus:ring-brand";
const smallInputCls = "rounded-lg border border-slate-200 px-2.5 py-1 text-xs text-slate-800 focus:border-brand focus:outline-hidden";
const labelCls = "mb-1 block text-xs font-semibold text-slate-700";

/** Hộp thoại tạo / sửa sự kiện hoặc việc cần làm (NC-C2: dùng Dialog chung — giữ tiêu điểm, Esc, aria) */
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
  const { t } = useI18n();
  const uid = useId();
  const fid = (name: string) => `${uid}-${name}`;
  const isEditing = Boolean(initialEvent);

  const linkTypeLabels: Record<LinkedActivityType, string> = {
    LESSON: t("calendar.modal.linkLesson"),
    ASSIGNMENT: t("calendar.modal.linkAssignment"),
    QUIZ: t("calendar.modal.linkQuiz"),
  };

  const [init] = useState(() => buildInitialForm({ initialEvent, initialDraft, presetDate, role, courses }));

  const [itemType, setItemType] = useState<CalendarItemType>(init.itemType);
  const [scopeChoice, setScope] = useState<CalendarEventScope>(init.scope);
  const scope: CalendarEventScope = role === "STUDENT" || itemType === "TASK" ? "PERSONAL" : scopeChoice;

  const [title, setTitle] = useState(init.title);
  const [courseId, setCourseId] = useState(init.courseId);
  const [tagCourseId, setTagCourseId] = useState(init.tagCourseId);

  const [startDate, setStartDate] = useState(init.startDate);
  const [startTime, setStartTime] = useState(init.startTime);
  const [durationMode, setDurationMode] = useState<DurationMode>(init.durationMode);
  const [endDate, setEndDate] = useState(init.endDate);
  const [endTime, setEndTime] = useState(init.endTime);
  const [durationMinutes, setDurationMinutes] = useState(init.durationMinutes);

  const [location, setLocation] = useState(init.location);
  const [description, setDescription] = useState(init.description);
  const [error, setError] = useState<string | null>(null);

  const [linkKey, setLinkKey] = useState(init.linkKey);
  const canLinkActivity = role === "TEACHER" && scope === "COURSE" && Boolean(courseId);
  // NC-C4: danh sách hoạt động gắn được — đệm theo khóa học, lỗi thì coi như không có hoạt động nào
  const linkableQuery = useQuery({
    queryKey: queryKeys.calendar.linkable(courseId),
    queryFn: () => fetchLinkableActivities(courseId).catch(() => []),
    enabled: isOpen && canLinkActivity,
  });
  const linkGroups = linkableQuery.data ?? null;

  const save = useMutation({
    mutationFn: (payload: CreateCalendarEventPayload) =>
      isEditing && initialEvent ? updateCalendarEvent(initialEvent.id, payload) : createCalendarEvent(payload),
    onSuccess: (saved) => {
      onSuccess(saved);
      onClose();
    },
    onError: (err) => setError(err instanceof Error ? err.message : t("calendar.modal.saveFailedErr")),
  });
  const isSubmitting = save.isPending;

  if (!isOpen || (initialEvent && !initialEvent.canEdit)) return null;

  const linkPayload = (() => {
    if (scope !== "COURSE") return {};
    if (!linkKey) return { linkedType: null, linkedId: null };
    const [type, id] = linkKey.split(":");
    return { linkedType: type as LinkedActivityType, linkedId: id };
  })();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError(t("calendar.modal.titleRequiredErr"));
      return;
    }
    if (scope === "COURSE" && !courseId) {
      setError(t("calendar.modal.courseRequiredErr"));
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
        setError(t("calendar.modal.endBeforeStartErr"));
        return;
      }
    } else if (durationMode === "DURATION_MINUTES") {
      computedDurationMinutes = durationMinutes;
    }

    save.mutate({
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
      // Tạo mới: chỉ gửi liên kết khi có chọn; sửa: gửi cả null để gỡ liên kết cũ
      ...(isEditing || linkKey ? linkPayload : {}),
    });
  };

  const formId = fid("form");

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!isSubmitting}
      size="md"
      title={
        isEditing
          ? itemType === "TASK"
            ? t("calendar.modal.editTaskTitle")
            : t("calendar.modal.editEventTitle")
          : t("calendar.modal.addTitle")
      }
      footer={
        <>
          <Button variant="secondary" size="sm" onClick={onClose} disabled={isSubmitting}>
            {t("common.cancel")}
          </Button>
          <Button type="submit" form={formId} size="sm" loading={isSubmitting}>
            {isSubmitting
              ? t("common.saving")
              : isEditing
                ? t("calendar.modal.updateBtn")
                : t("calendar.modal.saveToCalendarBtn")}
          </Button>
        </>
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1" role="group" aria-label={t("calendar.modal.addTitle")}>
        <button
          type="button"
          aria-pressed={itemType === "EVENT"}
          onClick={() => setItemType("EVENT")}
          className={`flex items-center justify-center gap-2 rounded-lg py-1.5 text-xs font-semibold transition ${
            itemType === "EVENT" ? "bg-white text-brand shadow-xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <Calendar className="h-4 w-4" aria-hidden />
          {t("calendar.modal.tabEvent")}
        </button>
        <button
          type="button"
          aria-pressed={itemType === "TASK"}
          onClick={() => {
            setItemType("TASK");
            setScope("PERSONAL");
          }}
          className={`flex items-center justify-center gap-2 rounded-lg py-1.5 text-xs font-semibold transition ${
            itemType === "TASK" ? "bg-white text-emerald-700 shadow-xs" : "text-slate-600 hover:text-slate-900"
          }`}
        >
          <CheckSquare className="h-4 w-4" aria-hidden />
          {t("calendar.modal.tabTask")}
        </button>
      </div>

      <form id={formId} onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div role="alert" className="rounded-xl bg-danger-soft p-3 text-xs font-medium text-danger-hover">
            {error}
          </div>
        )}

        <div>
          <label htmlFor={fid("title")} className={labelCls}>
            {itemType === "TASK" ? t("calendar.modal.taskNameLabel") : t("calendar.modal.eventTitleLabel")}
          </label>
          <input
            id={fid("title")}
            type="text"
            required
            data-autofocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={itemType === "TASK" ? t("calendar.modal.taskPlaceholder") : t("calendar.modal.eventPlaceholder")}
            className={inputCls}
          />
        </div>

        {role === "TEACHER" && itemType === "EVENT" ? (
          <fieldset className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
            <legend className="mb-2 px-1 text-xs font-semibold text-slate-700">{t("calendar.modal.visibilityLabel")}</legend>
            <div className="grid grid-cols-2 gap-2">
              <label
                className={`flex cursor-pointer items-center gap-2.5 rounded-lg border p-2.5 text-xs font-medium transition ${
                  scope === "COURSE"
                    ? "border-brand bg-brand-soft/60 text-brand-hover"
                    : "border-slate-200 bg-white text-slate-600 hover:border-slate-300"
                }`}
              >
                <input
                  type="radio"
                  name="scope"
                  value="COURSE"
                  checked={scope === "COURSE"}
                  onChange={() => setScope("COURSE")}
                  className="text-brand"
                />
                <Globe className="h-4 w-4 shrink-0 text-brand" aria-hidden />
                <div>
                  <p className="font-semibold">{t("calendar.modal.scopeCourse")}</p>
                  <p className="text-[11px] text-slate-500">{t("calendar.modal.scopeCourseHint")}</p>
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
                <Lock className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden />
                <div>
                  <p className="font-semibold">{t("calendar.modal.scopePersonal")}</p>
                  <p className="text-[11px] text-slate-500">{t("calendar.modal.scopePersonalHint")}</p>
                </div>
              </label>
            </div>
          </fieldset>
        ) : (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-700">
            <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden />
            <span>{itemType === "TASK" ? t("calendar.modal.personalTaskNote") : t("calendar.modal.personalEventNote")}</span>
          </div>
        )}

        {scope === "COURSE" && (
          <div>
            <label htmlFor={fid("course")} className={labelCls}>
              {t("calendar.modal.selectCourseLabel")}
            </label>
            <select
              id={fid("course")}
              required
              value={courseId}
              onChange={(e) => {
                setCourseId(e.target.value);
                setLinkKey("");
              }}
              className={`${inputCls} bg-white`}
            >
              <option value="">{t("calendar.modal.selectCoursePlaceholder")}</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {calendarCourseLabel(c)}
                </option>
              ))}
            </select>
          </div>
        )}

        {canLinkActivity && (
          <div>
            <label htmlFor={fid("link")} className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
              <span className="flex items-center gap-1.5">
                <Link2 className="h-3.5 w-3.5 text-slate-400" aria-hidden />
                {t("calendar.modal.linkedActivityLabel")}
              </span>
              <span className="text-[11px] font-normal text-slate-500">{t("calendar.modal.linkedActivityHint")}</span>
            </label>
            <select
              id={fid("link")}
              value={linkKey}
              onChange={(e) => setLinkKey(e.target.value)}
              disabled={linkGroups === null}
              className={`${inputCls} bg-white disabled:bg-slate-50`}
            >
              <option value="">
                {linkGroups === null ? t("calendar.modal.loadingActivities") : t("calendar.modal.noLinkedActivity")}
              </option>
              {(linkGroups ?? []).map((g) => (
                <optgroup key={g.moduleTitle} label={g.moduleTitle}>
                  {g.items.map((it) => (
                    <option key={`${it.type}:${it.id}`} value={`${it.type}:${it.id}`}>
                      {linkTypeLabels[it.type]} · {it.title}
                      {it.status === "DRAFT" ? t("calendar.modal.draftActivitySuffix") : ""}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
        )}

        {scope === "PERSONAL" && (
          <div>
            <label htmlFor={fid("tag")} className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <Tag className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              {t("calendar.modal.relatedCourseLabel")}
            </label>
            <select id={fid("tag")} value={tagCourseId} onChange={(e) => setTagCourseId(e.target.value)} className={`${inputCls} bg-white`}>
              <option value="">{t("calendar.modal.noRelatedCourse")}</option>
              {courses.map((c) => (
                <option key={c.id} value={c.id}>
                  {calendarCourseLabel(c)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor={fid("start-date")} className={labelCls}>
              {t("calendar.modal.startDateLabel")}
            </label>
            <input
              id={fid("start-date")}
              type="date"
              required
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (durationMode === "UNTIL" && (!endDate || endDate < e.target.value)) setEndDate(e.target.value);
              }}
              className={inputCls}
            />
          </div>
          <div>
            <label htmlFor={fid("start-time")} className={labelCls}>
              {t("calendar.modal.startTimeLabel")}
            </label>
            <input
              id={fid("start-time")}
              type="time"
              required
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              className={inputCls}
            />
          </div>
        </div>

        <fieldset className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
          <legend className="mb-2 px-1 text-xs font-semibold text-slate-700">{t("calendar.modal.durationLabel")}</legend>
          <div className="space-y-2">
            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="radio"
                name="durationMode"
                value="WITHOUT_DURATION"
                checked={durationMode === "WITHOUT_DURATION"}
                onChange={() => setDurationMode("WITHOUT_DURATION")}
                className="text-brand"
              />
              <span className="font-medium">{t("calendar.modal.durationInstant")}</span>
            </label>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-700">
              <input
                type="radio"
                name="durationMode"
                value="DURATION_MINUTES"
                checked={durationMode === "DURATION_MINUTES"}
                onChange={() => setDurationMode("DURATION_MINUTES")}
                className="text-brand"
              />
              <span className="font-medium">{t("calendar.modal.durationMinutesOpt")}</span>
            </label>

            {durationMode === "DURATION_MINUTES" && (
              <div className="ml-5 mt-1.5 flex flex-wrap items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={10080}
                  value={durationMinutes}
                  aria-label={t("calendar.modal.durationMinutesOpt")}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className={`w-24 ${smallInputCls}`}
                />
                <span className="text-xs text-slate-500">{t("calendar.modal.minutesUnit")}</span>
                <div className="flex gap-1">
                  {[30, 45, 60, 90, 120].map((mins) => (
                    <button
                      key={mins}
                      type="button"
                      aria-pressed={durationMinutes === mins}
                      onClick={() => setDurationMinutes(mins)}
                      className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                        durationMinutes === mins
                          ? "bg-brand text-white"
                          : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-100"
                      }`}
                    >
                      {t("calendar.modal.minutesChip", { mins })}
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
                className="text-brand"
              />
              <span className="font-medium">{t("calendar.modal.durationUntil")}</span>
            </label>

            {durationMode === "UNTIL" && (
              <div className="ml-5 mt-1.5 grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={endDate}
                  aria-label={t("calendar.modal.durationUntil")}
                  onChange={(e) => setEndDate(e.target.value)}
                  className={smallInputCls}
                />
                <input
                  type="time"
                  value={endTime}
                  aria-label={t("calendar.modal.durationUntil")}
                  onChange={(e) => setEndTime(e.target.value)}
                  className={smallInputCls}
                />
              </div>
            )}
          </div>
        </fieldset>

        {itemType === "EVENT" && (
          <div>
            <label htmlFor={fid("location")} className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
              <MapPin className="h-3.5 w-3.5 text-slate-400" aria-hidden />
              {t("calendar.modal.locationLabel")}
            </label>
            <input
              id={fid("location")}
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={t("calendar.modal.locationPlaceholder")}
              className={inputCls}
            />
          </div>
        )}

        <div>
          <label htmlFor={fid("desc")} className={labelCls}>
            {t("calendar.modal.descLabel")}
          </label>
          <textarea
            id={fid("desc")}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t("calendar.modal.descPlaceholder")}
            className={inputCls}
          />
        </div>
      </form>
    </Dialog>
  );
}
