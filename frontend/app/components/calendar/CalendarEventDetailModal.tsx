"use client";

import { useEffect, useState } from "react";
import { useDialogFocus } from "@/components/ui/useDialogFocus";
import { createPortal } from "react-dom";
import Link from "next/link";
import {
  AlertCircle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Circle,
  ClipboardList,
  Clock,
  Edit2,
  Flag,
  Hourglass,
  Link2,
  ListChecks,
  Loader2,
  MapPin,
  RotateCcw,
  Star,
  Tag,
  Timer,
  Trash2,
  User,
  Users,
  X,
  type LucideIcon,
} from "lucide-react";
import type { CalendarEventDto } from "@/lib/types/calendar";
import { deleteCalendarEvent, updateCalendarEvent } from "@/lib/api/calendar-api";
import { deadlineActionLabel, eventSpan } from "./calendar-helpers";
import RichContent from "@/components/content/RichContent";

interface CalendarEventDetailModalProps {
  event: CalendarEventDto | null;
  isOpen: boolean;
  onClose: () => void;
  onEdit: (event: CalendarEventDto) => void;
  onDeleted: (eventId: string) => void;
  onTaskToggled?: (updated: CalendarEventDto) => void;
  /** Đường dẫn tới bài tập / đề kiểm tra của sự kiện hạn nộp (theo vai trò người xem) */
  activityHref?: (event: CalendarEventDto) => string | null;
  /** Đường dẫn tới trang khóa học (sự kiện khóa học / lịch cá nhân có gắn thẻ khóa) */
  courseHref?: (courseId: string) => string;
  /** Mốc thời gian để xét "đã quá hạn" (truyền từ ngoài, tránh gọi Date.now() khi render) */
  openedAt?: number;
  role?: "TEACHER" | "STUDENT";
}

type Kind = "ASSIGNMENT" | "QUIZ" | "COURSE" | "PERSONAL" | "TASK";

/** Màu đầu popup theo loại — trùng chú thích màu trên lịch */
const KIND_META: Record<Kind, { label: string; header: string; icon: LucideIcon }> = {
  ASSIGNMENT: { label: "Bài tập", header: "from-rose-500 to-rose-600", icon: ClipboardList },
  QUIZ: { label: "Đề kiểm tra", header: "from-violet-500 to-violet-600", icon: ListChecks },
  COURSE: { label: "Sự kiện khóa học", header: "from-[#0f6cbf] to-[#0c599e]", icon: Users },
  PERSONAL: { label: "Sự kiện cá nhân", header: "from-emerald-500 to-emerald-600", icon: User },
  TASK: { label: "Việc cần làm", header: "from-amber-500 to-amber-600", icon: CheckCircle2 },
};

function kindOf(evt: CalendarEventDto): Kind {
  if (evt.sourceType === "ASSIGNMENT_DEADLINE") return "ASSIGNMENT";
  if (evt.sourceType === "QUIZ_DEADLINE") return "QUIZ";
  if (evt.scope === "COURSE") return "COURSE";
  return evt.itemType === "TASK" ? "TASK" : "PERSONAL";
}

const WEEKDAY = ["Chủ nhật", "Thứ hai", "Thứ ba", "Thứ tư", "Thứ năm", "Thứ sáu", "Thứ bảy"];
const p2 = (n: number) => String(n).padStart(2, "0");
const fmtTime = (d: Date) => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
const fmtDate = (d: Date) => `${WEEKDAY[d.getDay()]}, ${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`;
const fmtScore = (s: string) => (Number.isInteger(Number(s)) ? String(Number(s)) : s);

function timeText(evt: CalendarEventDto): string {
  const s = new Date(evt.startAt);
  const e = new Date(evt.endAt);
  if (evt.withoutDuration || s.getTime() === e.getTime()) return `${fmtDate(s)}, ${fmtTime(s)}`;
  if (s.toDateString() === e.toDateString()) return `${fmtDate(s)}, ${fmtTime(s)} – ${fmtTime(e)}`;
  return `${fmtDate(s)}, ${fmtTime(s)} → ${fmtDate(e)}, ${fmtTime(e)}`;
}

export default function CalendarEventDetailModal({
  event,
  isOpen,
  onClose,
  onEdit,
  onDeleted,
  onTaskToggled,
  activityHref,
  courseHref,
  openedAt,
  role,
}: CalendarEventDetailModalProps) {
  const [busy, setBusy] = useState<"delete" | "toggle" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Bàn phím: đưa focus vào popup khi mở, Tab chạy vòng trong popup, đóng thì trả focus về chỗ cũ
  const dialogRef = useDialogFocus(isOpen && Boolean(event));

  // Đổi sự kiện → reset trạng thái xác nhận / lỗi
  const [prevId, setPrevId] = useState<string | null>(null);
  if ((event?.id ?? null) !== prevId) {
    setPrevId(event?.id ?? null);
    setConfirmDelete(false);
    setError(null);
  }

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [isOpen, onClose]);

  if (!isOpen || !event || typeof document === "undefined") return null;

  const kind = kindOf(event);
  const meta = KIND_META[kind];
  const HeaderIcon = meta.icon;
  const isDeadline = kind === "ASSIGNMENT" || kind === "QUIZ";
  const act = event.activity;
  const due = new Date(event.startAt).getTime();
  const isPastDue = isDeadline && openedAt !== undefined && openedAt > 0 && due < openedAt;
  const isClosed = event.sourceStatus === "CLOSED";
  const linkedCourse = event.course ?? event.tagCourse;
  const courseLink = linkedCourse && courseHref ? courseHref(linkedCourse.id) : null;
  // Hoạt động liên quan do giáo viên gắn vào sự kiện khóa học → đi thẳng tới bài học / bài tập / đề
  const linked = event.linkedActivity ?? null;
  const linkedHref =
    linked && event.courseId && courseHref
      ? `${courseHref(event.courseId)}/${linked.type === "LESSON" ? "lessons" : linked.type === "ASSIGNMENT" ? "assignments" : "quizzes"}/${linked.id}`
      : null;
  const sourceHref = isDeadline && activityHref ? activityHref(event) : linkedHref;
  const canManage = event.canEdit && event.sourceType === "MANUAL";
  const displayTitle = act?.title ?? event.title;
  // Kéo dài sang ngày khác, hoặc là bài tập / đề kiểm tra (mở → hạn chót) → hiển thị 2 dòng Bắt đầu / Kết thúc
  const span = eventSpan(event);
  const showSpan = span.multiDay || (isDeadline && Boolean(act));

  const handleToggleTask = async () => {
    if (event.itemType !== "TASK" || busy) return;
    try {
      setBusy("toggle");
      setError(null);
      const updated = await updateCalendarEvent(event.id, { isCompleted: !event.isCompleted });
      onTaskToggled?.(updated);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể cập nhật trạng thái");
    } finally {
      setBusy(null);
    }
  };

  const handleDelete = async () => {
    if (busy) return;
    try {
      setBusy("delete");
      setError(null);
      await deleteCalendarEvent(event.id);
      onDeleted(event.id);
      onClose();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Không thể xóa sự kiện");
      setConfirmDelete(false);
    } finally {
      setBusy(null);
    }
  };

  // Nhãn tình trạng của người xem với hoạt động nguồn
  // Tô đỏ hạn chót chỉ khi sinh viên thật sự trễ: đã qua hạn mà chưa nộp / chưa làm (đã chấm, đã nộp → bình thường)
  const my = act?.my;
  const pendingOverdue =
    isPastDue && !isClosed && Boolean(my) && (kind === "ASSIGNMENT" ? my?.state === "NOT_SUBMITTED" : my?.state !== "ATTEMPTED");

  const statusChip = (() => {
    if (!isDeadline) return null;
    if (isClosed) return { text: "Đã đóng", cls: "bg-white/20 text-white" };
    if (act?.my) {
      const m = act.my;
      if (kind === "ASSIGNMENT") {
        if (m.state === "GRADED") return { text: "Đã chấm điểm", cls: "bg-white text-emerald-700" };
        if (m.state === "SUBMITTED") return { text: m.isLate ? "Đã nộp (trễ)" : "Đã nộp", cls: "bg-white text-emerald-700" };
        return isPastDue
          ? { text: act.allowLateSubmission ? "Quá hạn · còn nộp trễ" : "Quá hạn", cls: "bg-white text-rose-700" }
          : { text: "Chưa nộp", cls: "bg-white/20 text-white" };
      }
      if (m.inProgress) return { text: "Đang làm dở", cls: "bg-white text-amber-700" };
      if (m.state === "ATTEMPTED") return { text: `Đã làm ${m.attemptsUsed}/${act.maxAttempts ?? "?"} lượt`, cls: "bg-white text-emerald-700" };
      return isPastDue ? { text: "Quá hạn", cls: "bg-white text-rose-700" } : { text: "Chưa làm", cls: "bg-white/20 text-white" };
    }
    return isPastDue ? { text: "Đã qua hạn", cls: "bg-white/20 text-white" } : { text: "Còn hạn", cls: "bg-white/20 text-white" };
  })();

  // Nhãn nút đi tới hoạt động (như "Đi tới hoạt động" của Moodle nhưng rõ hành động)
  // Hạn nộp dùng chung nhãn với danh sách "Mốc thời gian" để hai nơi luôn khớp nhau
  const goLabel = (() => {
    if (!isDeadline) {
      if (!linked) return "";
      return linked.type === "LESSON" ? "Đi tới bài học" : linked.type === "ASSIGNMENT" ? "Đi tới bài tập" : "Đi tới đề kiểm tra";
    }
    const label = deadlineActionLabel(event, role ?? "STUDENT");
    return label === "Xem" ? "Đi tới hoạt động" : label;
  })();

  const overview: { icon: LucideIcon; label: string; value: string }[] = [];
  // Hai mốc mở / hạn chót đã nằm ở dòng Bắt đầu / Kết thúc phía trên → ô tổng quan chỉ còn thông số
  if (act) {
    if (act.maxScore) overview.push({ icon: Star, label: "Thang điểm", value: fmtScore(act.maxScore) });
    if (kind === "QUIZ") {
      overview.push({ icon: Timer, label: "Thời gian làm", value: act.durationMinutes ? `${act.durationMinutes} phút` : "Không giới hạn" });
      overview.push({ icon: RotateCcw, label: "Số lượt", value: `${act.maxAttempts ?? 1} lượt` });
    } else {
      overview.push({ icon: Hourglass, label: "Nộp trễ", value: act.allowLateSubmission ? "Cho phép" : "Không cho phép" });
    }
  }

  return createPortal(
    <div className="fixed inset-0 z-[150] flex items-center justify-center p-4">
      {/* Bấm ra ngoài để đóng */}
      <button
        type="button"
        aria-label="Đóng"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 animate-[confirmFade_150ms_ease-out] cursor-default bg-slate-900/50 backdrop-blur-[3px]"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="event-detail-title"
        className="relative flex max-h-[88vh] w-full max-w-lg animate-[confirmPop_180ms_cubic-bezier(0.16,1,0.3,1)] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl shadow-slate-900/25"
      >
        {/* Đầu popup màu theo loại */}
        <div className={`relative bg-gradient-to-br px-6 pb-5 pt-5 text-white ${meta.header}`}>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="absolute right-3.5 top-3.5 grid h-8 w-8 place-items-center rounded-lg text-white/80 transition hover:bg-white/15 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="flex flex-wrap items-center gap-2 pr-10 text-[12px] font-semibold uppercase tracking-wide text-white/85">
            <span className="grid h-6 w-6 place-items-center rounded-md bg-white/20">
              <HeaderIcon className="h-3.5 w-3.5" />
            </span>
            {meta.label}
            {statusChip && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold normal-case tracking-normal ${statusChip.cls}`}>{statusChip.text}</span>
            )}
            {kind === "TASK" && (
              <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold normal-case tracking-normal ${event.isCompleted ? "bg-white text-emerald-700" : "bg-white/20 text-white"}`}>
                {event.isCompleted ? "Đã xong" : "Chưa xong"}
              </span>
            )}
          </div>
          <h3 id="event-detail-title" className={`mt-2 pr-8 text-[19px] font-bold leading-snug ${event.isCompleted ? "line-through opacity-80" : ""}`}>
            {displayTitle}
          </h3>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {error && (
            <p className="mb-4 flex items-center gap-2 rounded-xl bg-rose-50 px-3 py-2 text-[12.5px] font-medium text-rose-700">
              <AlertCircle className="h-4 w-4 shrink-0" /> {error}
            </p>
          )}

          {/* Thông tin chính (kiểu Moodle: biểu tượng + dòng thông tin) */}
          <ul className="space-y-2.5 text-[13.5px] text-slate-700">
            {showSpan ? (
              // Tách rõ thời điểm bắt đầu và kết thúc (bài tập / đề kiểm tra: lúc mở và hạn chót)
              <>
                <SpanLine
                  icon={Clock}
                  label="Bắt đầu"
                  hint={isDeadline ? (kind === "QUIZ" ? "mở làm bài" : "mở nộp bài") : undefined}
                  date={span.start}
                />
                <SpanLine
                  icon={Flag}
                  label="Kết thúc"
                  hint={isDeadline ? (kind === "QUIZ" ? "hạn làm bài" : "hạn nộp bài") : undefined}
                  date={span.end}
                  danger={pendingOverdue}
                />
              </>
            ) : (
              <InfoLine icon={Clock}>
                <span className={`font-semibold ${isPastDue && !isClosed ? "text-rose-600" : "text-slate-800"}`}>{timeText(event)}</span>
              </InfoLine>
            )}
            {linkedCourse && (
              <InfoLine icon={kind === "PERSONAL" || kind === "TASK" ? Tag : BookOpen}>
                {kind === "PERSONAL" || kind === "TASK" ? "Gắn với " : ""}
                {courseLink ? (
                  <Link href={courseLink} onClick={onClose} className="font-semibold text-[#0f6cbf] hover:underline">
                    {linkedCourse.courseCode} · {linkedCourse.name}
                  </Link>
                ) : (
                  <span className="font-semibold text-slate-800">
                    {linkedCourse.courseCode} · {linkedCourse.name}
                  </span>
                )}
              </InfoLine>
            )}
            {event.location && <InfoLine icon={MapPin}>{event.location}</InfoLine>}
            {linked && (
              <InfoLine icon={Link2}>
                {linked.type === "LESSON" ? "Bài học" : linked.type === "ASSIGNMENT" ? "Bài tập" : "Đề kiểm tra"}:{" "}
                {linkedHref ? (
                  <Link href={linkedHref} onClick={onClose} className="font-semibold text-[#0f6cbf] hover:underline">
                    {linked.title}
                  </Link>
                ) : (
                  <span className="font-semibold text-slate-800">{linked.title}</span>
                )}
                {linked.status === "DRAFT" && (
                  <span className="ml-1.5 rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700">Nháp — sinh viên chưa thấy</span>
                )}
              </InfoLine>
            )}
          </ul>

          {/* Tổng quan hoạt động nguồn (bài tập / đề kiểm tra) */}
          {overview.length > 0 && (
            <div className="mt-4 space-y-2">
              {/* Một hàng thông số đều cột (bài tập: 2 ô, đề kiểm tra: 3 ô) */}
              <div className={`grid gap-2 ${overview.length === 3 ? "grid-cols-3" : "grid-cols-2"}`}>
                {overview.map((o) => (
                  <div key={o.label} className="rounded-xl border border-slate-200 px-3 py-2">
                    <p className="flex items-center gap-1 text-[11.5px] font-semibold text-slate-500">
                      <o.icon className="h-3.5 w-3.5" /> {o.label}
                    </p>
                    <p className="mt-0.5 text-[13px] font-bold tabular-nums text-slate-800">{o.value}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Giáo viên: tiến độ nộp / làm bài của lớp */}
          {act?.stats && (
            <div className="mt-3 rounded-xl border border-slate-200 px-3.5 py-3">
              <div className="flex items-center justify-between text-[12.5px]">
                <span className="font-semibold text-slate-600">{kind === "ASSIGNMENT" ? "Sinh viên đã nộp bài" : "Sinh viên đã làm bài"}</span>
                <span className="font-bold tabular-nums text-slate-800">
                  {act.stats.done}/{act.stats.total}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div
                  className="h-full rounded-full bg-[#0f6cbf]"
                  style={{ width: `${act.stats.total ? Math.round((act.stats.done / act.stats.total) * 100) : 0}%` }}
                />
              </div>
            </div>
          )}

          {/* Mô tả / hướng dẫn */}
          {(act?.descriptionHtml || event.description) && (
            <div className="mt-4">
              <p className="mb-1.5 text-[12px] font-bold uppercase tracking-wide text-slate-400">{isDeadline ? "Mô tả hoạt động" : "Ghi chú"}</p>
              {act?.descriptionHtml ? (
                <RichContent
                  html={act.descriptionHtml}
                  className="max-h-64 overflow-y-auto rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3 !text-[13.5px] leading-relaxed text-slate-700"
                />
              ) : (
                <p className="whitespace-pre-wrap rounded-xl border border-slate-100 bg-slate-50/70 px-4 py-3 text-[13.5px] leading-relaxed text-slate-700">
                  {event.description}
                </p>
              )}
            </div>
          )}

          {/* Xác nhận xóa */}
          {confirmDelete && (
            <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50/70 p-3.5">
              <p className="text-[13px] font-semibold text-rose-800">{kind === "TASK" ? "Xóa việc cần làm này?" : "Xóa sự kiện này?"} Thao tác không thể hoàn tác.</p>
              <div className="mt-2.5 flex gap-2">
                <button
                  type="button"
                  onClick={handleDelete}
                  disabled={busy !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-[12.5px] font-semibold text-white transition hover:bg-rose-700 disabled:opacity-60"
                >
                  {busy === "delete" && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {kind === "TASK" ? "Xóa việc" : "Xóa sự kiện"}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-slate-600 transition hover:bg-slate-50"
                >
                  Không
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Chân popup */}
        <div className="flex items-center gap-2 border-t border-slate-100 bg-slate-50/60 px-6 py-3">
          {canManage && !confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-rose-600 transition hover:bg-rose-50"
            >
              <Trash2 className="h-4 w-4" /> Xóa
            </button>
          )}
          {kind === "TASK" && event.canEdit && (
            <button
              type="button"
              onClick={handleToggleTask}
              disabled={busy !== null}
              className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-2 text-[13px] font-semibold text-slate-600 transition hover:bg-slate-100 disabled:opacity-60"
            >
              {busy === "toggle" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : event.isCompleted ? (
                <Circle className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              )}
              {event.isCompleted ? "Đánh dấu chưa xong" : "Đánh dấu đã xong"}
            </button>
          )}
          <div className="ml-auto flex items-center gap-2">
            {canManage && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onEdit(event);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
              >
                <Edit2 className="h-4 w-4" /> Chỉnh sửa
              </button>
            )}
            {/* Sự kiện khóa học chưa gắn hoạt động: nút phụ mở trang khóa học */}
            {!sourceHref && kind === "COURSE" && courseLink && (
              <Link
                href={courseLink}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#0f6cbf] bg-white px-3.5 py-2 text-[13px] font-semibold text-[#0f6cbf] transition hover:bg-blue-50"
              >
                <BookOpen className="h-4 w-4" /> Mở khóa học
              </Link>
            )}
            {/* Nút chính đi thẳng tới hoạt động: hạn bài tập / đề, hoặc hoạt động giáo viên gắn vào sự kiện */}
            {sourceHref ? (
              <Link
                href={sourceHref}
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#0f6cbf] px-4 py-2 text-[13px] font-semibold text-white shadow-sm transition hover:bg-[#0c599e]"
              >
                {goLabel} <ArrowRight className="h-4 w-4" />
              </Link>
            ) : (
              !canManage && !(kind === "COURSE" && courseLink) && (
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-[13px] font-semibold text-slate-700 transition hover:bg-slate-50"
                >
                  Đóng
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function InfoLine({ icon: Icon, children }: { icon: LucideIcon; children: React.ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
      <span className="min-w-0">{children}</span>
    </li>
  );
}

/** Dòng mốc Bắt đầu / Kết thúc */
function SpanLine({
  icon,
  label,
  hint,
  date,
  danger,
}: {
  icon: LucideIcon;
  label: string;
  hint?: string;
  date: Date;
  danger?: boolean;
}) {
  return (
    <InfoLine icon={icon}>
      <span className="text-slate-500">
        {label}
        {hint && <span className="text-slate-400"> ({hint})</span>}:
      </span>{" "}
      <span className={`whitespace-nowrap font-semibold ${danger ? "text-rose-600" : "text-slate-800"}`}>
        {fmtDate(date)}, {fmtTime(date)}
      </span>
    </InfoLine>
  );
}
