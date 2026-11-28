"use client";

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
import { useI18n } from "@/lib/i18n";
import { calendarCourseLabel } from "./calendar-helpers";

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
  const { t } = useI18n();
  const isEditing = Boolean(initialEvent);

  const linkTypeLabels: Record<LinkedActivityType, string> = {
    LESSON: t("calendar.modal.linkLesson"),
    ASSIGNMENT: t("calendar.modal.linkAssignment"),
    QUIZ: t("calendar.modal.linkQuiz"),
  };

  const [init] = useState(() => buildInitialForm({ initialEvent, initialDraft, presetDate, role, courses }));
  const dialogRef = useDialogFocus();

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
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [linkKey, setLinkKey] = useState(init.linkKey);
  const [linkable, setLinkable] = useState<{ courseId: string; groups: LinkableActivityGroup[] } | null>(null);
  const canLinkActivity = role === "TEACHER" && scope === "COURSE" && Boolean(courseId);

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

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !isSubmitting) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen || (initialEvent && !initialEvent.canEdit)) return null;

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
      setError(err instanceof Error ? err.message : t("calendar.modal.saveFailedErr"));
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
        <div className="border-b border-slate-100 p-5 pb-3">
          <div className="flex items-center justify-between pb-3">
            <h2 className="text-lg font-bold text-slate-800">
              {isEditing
                ? itemType === "TASK"
                  ? t("calendar.modal.editTaskTitle")
                  : t("calendar.modal.editEventTitle")
                : t("calendar.modal.addTitle")}
            </h2>
            <button
              type="button"
              aria-label={t("common.close")}
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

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
              {t("calendar.modal.tabEvent")}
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
              {t("calendar.modal.tabTask")}
            </button>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="rounded-xl bg-rose-50 p-3 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {itemType === "TASK" ? t("calendar.modal.taskNameLabel") : t("calendar.modal.eventTitleLabel")}
            </label>
            <input
              type="text"
              required
              data-autofocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={
                itemType === "TASK"
                  ? t("calendar.modal.taskPlaceholder")
                  : t("calendar.modal.eventPlaceholder")
              }
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
            />
          </div>

          {role === "TEACHER" && itemType === "EVENT" ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3">
              <label className="mb-2 block text-xs font-semibold text-slate-700">
                {t("calendar.modal.visibilityLabel")}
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
                  <Lock className="h-4 w-4 text-emerald-600 shrink-0" />
                  <div>
                    <p className="font-semibold">{t("calendar.modal.scopePersonal")}</p>
                    <p className="text-[11px] text-slate-500">{t("calendar.modal.scopePersonalHint")}</p>
                  </div>
                </label>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-100 bg-emerald-50/50 px-3 py-2 text-xs text-emerald-700">
              <Lock className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
              <span>
                {itemType === "TASK"
                  ? t("calendar.modal.personalTaskNote")
                  : t("calendar.modal.personalEventNote")}
              </span>
            </div>
          )}

          {scope === "COURSE" && (
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {t("calendar.modal.selectCourseLabel")}
              </label>
              <select
                required
                value={courseId}
                onChange={(e) => {
                  setCourseId(e.target.value);
                  setLinkKey("");
                }}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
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
              <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Link2 className="h-3.5 w-3.5 text-slate-400" />
                  {t("calendar.modal.linkedActivityLabel")}
                </span>
                <span className="text-[11px] font-normal text-slate-400">{t("calendar.modal.linkedActivityHint")}</span>
              </label>
              <select
                value={linkKey}
                onChange={(e) => setLinkKey(e.target.value)}
                disabled={linkGroups === null}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500 disabled:bg-slate-50"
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
              <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-700">
                <span className="flex items-center gap-1.5">
                  <Tag className="h-3.5 w-3.5 text-slate-400" />
                  {t("calendar.modal.relatedCourseLabel")}
                </span>
              </label>
              <select
                value={tagCourseId}
                onChange={(e) => setTagCourseId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              >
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
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                {t("calendar.modal.startDateLabel")}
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
                {t("calendar.modal.startTimeLabel")}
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

          <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
            <label className="mb-2 block text-xs font-semibold text-slate-700">
              {t("calendar.modal.durationLabel")}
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
                <span className="font-medium">{t("calendar.modal.durationInstant")}</span>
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
                <span className="font-medium">{t("calendar.modal.durationMinutesOpt")}</span>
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
                  <span className="text-xs text-slate-500">{t("calendar.modal.minutesUnit")}</span>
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
                  className="text-blue-600"
                />
                <span className="font-medium">{t("calendar.modal.durationUntil")}</span>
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

          {itemType === "EVENT" && (
            <div>
              <label className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <MapPin className="h-3.5 w-3.5 text-slate-400" />
                {t("calendar.modal.locationLabel")}
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={t("calendar.modal.locationPlaceholder")}
                className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
              />
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-700">
              {t("calendar.modal.descLabel")}
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={t("calendar.modal.descPlaceholder")}
              className="w-full rounded-xl border border-slate-200 px-3.5 py-2 text-sm text-slate-800 focus:border-blue-500 focus:outline-hidden focus:ring-1 focus:ring-blue-500"
            />
          </div>

          <div className="sticky -bottom-5 -mx-5 -mb-5 flex items-center justify-end gap-2 border-t border-slate-100 bg-white px-5 py-3">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="rounded-xl border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 transition"
            >
              {t("common.cancel")}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="rounded-xl bg-brand px-5 py-2 text-xs font-semibold text-white shadow-xs hover:bg-blue-700 transition disabled:opacity-50"
            >
              {isSubmitting
                ? t("common.saving")
                : isEditing
                  ? t("calendar.modal.updateBtn")
                  : t("calendar.modal.saveToCalendarBtn")}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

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
