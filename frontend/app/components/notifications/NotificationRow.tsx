"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Ellipsis, Mail, MailOpen, Trash2 } from "lucide-react";
import { toast } from "@/app/components/common/Toast";
import { startNavigationProgress } from "@/app/components/common/NavigationProgress";
import {
  formatFullTime,
  formatRelativeTime,
  NOTIFICATION_TYPE_META,
  notificationHref,
} from "@/lib/notifications/notification-meta";
import { markNotificationRead, removeNotification } from "@/lib/notifications/notification-store";
import { API_CACHE_TTL } from "@/lib/api/http-client";
import { fetchAssignmentDetail, fetchCourseAssignments } from "@/lib/api/assignment-api";
import { fetchCalendarEvent } from "@/lib/api/calendar-api";
import { fetchCourseContent, fetchLessonDetail } from "@/lib/api/learning-content-api";
import { fetchCourseQuizzes, fetchMyQuizAttempts, fetchQuizDetail } from "@/lib/api/quiz-api";
import { fetchMySubmission } from "@/lib/api/submission-api";
import type { NotificationAudience, NotificationItem } from "@/lib/types/notification";

/**
 * Mở một thông báo: đánh dấu đã đọc rồi chuyển tới nội dung gốc.
 * Nội dung đã bị xóa / ẩn → báo cho người dùng thay vì dẫn tới trang lỗi (BR-EDU-142).
 */
export function useOpenNotification(audience: NotificationAudience) {
  const router = useRouter();
  return useCallback(
    (item: NotificationItem) => {
      if (!item.isRead) void markNotificationRead(item, true).catch(() => undefined);
      const href = notificationHref(item, audience);
      if (!href) {
        toast.info("Nội dung không còn khả dụng", "Nội dung này đã bị gỡ hoặc bạn không còn trong khóa học.");
        return;
      }
      // Sang trang khác → hiện ngay thanh tiến trình (cùng trang, vd. chỉ đổi ?tab, thì trang đổi tức thì)
      if (new URL(href, window.location.origin).pathname !== window.location.pathname) startNavigationProgress();
      router.push(href);
    },
    [audience, router],
  );
}

/** Đường dẫn đã tải trước mã trang trong phiên — không tải lại nhiều lần */
const prefetchedRoutes = new Set<string>();
/** Thời điểm đã làm nóng dữ liệu API của từng đường dẫn — chỉ làm lại khi đệm sắp hết hạn */
const warmedAt = new Map<string, number>();
const WARM_AGAIN_AFTER = API_CACHE_TTL - 5_000;

/**
 * Làm nóng dữ liệu API mà trang đích sẽ gọi (đi qua bộ đệm của apiFetch) — rê chuột xong bấm vào thì trang đích
 * đọc thẳng từ bộ đệm, không chờ mạng. Chỉ các request GET nhẹ; lỗi bỏ qua (trang đích sẽ tự gọi lại).
 */
function warmNotificationData(item: NotificationItem, audience: NotificationAudience) {
  const courseId = item.course?.id ?? (item.targetType === "COURSE" ? item.targetId : null);
  const id = item.targetId;
  const jobs: Promise<unknown>[] = [];
  if (courseId) {
    // Mọi trang trong khóa học đều cần nội dung khóa học + bài tập / đề kiểm tra cho mục lục
    jobs.push(fetchCourseContent(courseId), fetchCourseAssignments(courseId), fetchCourseQuizzes(courseId));
  }
  switch (item.targetType) {
    case "ASSIGNMENT":
      if (courseId && id) {
        jobs.push(fetchAssignmentDetail(courseId, id));
        if (audience === "student") jobs.push(fetchMySubmission(courseId, id));
      }
      break;
    case "QUIZ":
      if (courseId && id && item.type !== "GRADE_POSTED") {
        jobs.push(fetchQuizDetail(courseId, id));
        if (audience === "student") jobs.push(fetchMyQuizAttempts(courseId, id));
      }
      break;
    case "LESSON":
      if (id) jobs.push(fetchLessonDetail(id));
      break;
    case "CALENDAR_EVENT":
      if (id) jobs.push(fetchCalendarEvent(id));
      break;
  }
  for (const job of jobs) job.catch(() => undefined);
}

/**
 * Tải trước trang đích của thông báo để lúc bấm chuyển trang gần như tức thì:
 * - mã trang qua router.prefetch (Next.js chỉ tải trước ở bản production; khi chạy dev thì bỏ qua);
 * - dữ liệu API của trang đích (`data: true`, mặc định) — dùng khi rê chuột / focus vào một thông báo.
 *   Lúc mở dropdown chỉ nên tải mã trang cho vài mục đầu (`data: false`) để không bắn hàng chục request một lúc.
 */
export function usePrefetchNotification(audience: NotificationAudience) {
  const router = useRouter();
  return useCallback(
    (item: NotificationItem, { data = true }: { data?: boolean } = {}) => {
      const href = notificationHref(item, audience);
      if (!href) return;
      if (!prefetchedRoutes.has(href)) {
        prefetchedRoutes.add(href);
        router.prefetch(href);
      }
      if (!data) return;
      const last = warmedAt.get(href) ?? 0;
      if (Date.now() - last < WARM_AGAIN_AFTER) return;
      warmedAt.set(href, Date.now());
      warmNotificationData(item, audience);
    },
    [audience, router],
  );
}

export async function toggleRead(item: NotificationItem) {
  try {
    await markNotificationRead(item, !item.isRead);
  } catch {
    toast.error("Không cập nhật được thông báo", "Vui lòng thử lại.");
  }
}

export async function removeWithToast(item: NotificationItem) {
  try {
    await removeNotification(item);
    toast.success("Đã gỡ thông báo");
  } catch {
    toast.error("Không gỡ được thông báo", "Vui lòng thử lại.");
  }
}

/** Ảnh đại diện tròn theo loại thông báo */
export function NotificationIcon({ item, size = "md" }: { item: NotificationItem; size?: "sm" | "md" }) {
  const meta = NOTIFICATION_TYPE_META[item.type] ?? NOTIFICATION_TYPE_META.SYSTEM_ALERT;
  const box = size === "sm" ? "h-10 w-10" : "h-12 w-12";
  const icon = size === "sm" ? "h-[18px] w-[18px]" : "h-5 w-5";
  return (
    <span className={`grid shrink-0 place-items-center rounded-full ${box} ${meta.tone}`}>
      <meta.Icon className={icon} aria-hidden />
    </span>
  );
}

export default function NotificationRow({
  item,
  audience,
  now,
  onOpen,
  allowRemove = false,
  showTypeChip = false,
}: {
  item: NotificationItem;
  audience: NotificationAudience;
  now: number;
  onOpen: (item: NotificationItem) => void;
  /** Hiện mục "Gỡ thông báo này" trong menu */
  allowRemove?: boolean;
  /** Hiện nhãn loại (Bài tập, Điểm số…) — dùng trên trang đầy đủ */
  showTypeChip?: boolean;
}) {
  const meta = NOTIFICATION_TYPE_META[item.type] ?? NOTIFICATION_TYPE_META.SYSTEM_ALERT;
  const prefetch = usePrefetchNotification(audience);
  const [menuOpen, setMenuOpen] = useState(false);
  /** Mở menu lên trên khi dòng nằm sát đáy màn hình / đáy khung cuộn (tránh menu bị che khuất) */
  const [openUp, setOpenUp] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const toggleMenu = (button: HTMLElement) => {
    if (!menuOpen) {
      const scroller = button.closest("[data-notification-scroll]");
      const limit = Math.min(window.innerHeight, scroller?.getBoundingClientRect().bottom ?? window.innerHeight);
      setOpenUp(button.getBoundingClientRect().bottom + 110 > limit);
    }
    setMenuOpen((v) => !v);
  };
  const unavailable = !notificationHref(item, audience);

  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [menuOpen]);

  return (
    <li className="group relative">
      <button
        type="button"
        onClick={() => onOpen(item)}
        onPointerEnter={() => prefetch(item)}
        onFocus={() => prefetch(item)}
        className={`flex w-full items-start gap-3.5 rounded-xl px-3 py-3.5 pr-12 text-left transition hover:bg-slate-100/80 focus-visible:bg-slate-100 focus-visible:outline-none ${
          item.isRead ? "" : "bg-blue-50/40"
        }`}
      >
        <NotificationIcon item={item} />
        <span className="min-w-0 flex-1">
          {/* Quá 2 dòng thì cắt bằng "…"; rê chuột để xem đầy đủ */}
          <span
            title={item.title}
            className={`line-clamp-2 break-words text-[14px] leading-[1.45] ${
              item.isRead ? "font-medium text-slate-700" : "font-semibold text-slate-900"
            }`}
          >
            {item.title}
          </span>
          {item.message && (
            <span
              title={item.message}
              className="mt-1 line-clamp-2 break-words text-[13px] leading-[1.6] text-slate-500"
            >
              {item.message}
            </span>
          )}
          {/* Bên trái: loại · mã khóa học · trạng thái; bên phải: thời gian (căn mép phải cho dễ nhìn) */}
          <span className="mt-2 flex items-center justify-between gap-3 text-[12px]">
            <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
              {showTypeChip && (
                <span className={`rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${meta.chip}`}>{meta.label}</span>
              )}
              {item.course && (
                <span className="max-w-[180px] truncate font-semibold text-slate-500" title={item.course.name}>
                  {item.course.courseCode ?? item.course.name}
                </span>
              )}
              {unavailable && <span className="italic text-slate-400">Nội dung không còn khả dụng</span>}
            </span>
            <time
              dateTime={item.createdAt}
              title={formatFullTime(item.createdAt)}
              className={`shrink-0 whitespace-nowrap ${item.isRead ? "text-slate-400" : "font-semibold text-blue-600"}`}
            >
              {formatRelativeTime(item.createdAt, now)}
            </time>
          </span>
        </span>
        {!item.isRead && (
          <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full bg-brand" aria-label="Chưa đọc" />
        )}
      </button>

      <div ref={menuRef} className="absolute right-2 top-3">
        <button
          type="button"
          aria-label="Tùy chọn thông báo"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          onClick={(e) => toggleMenu(e.currentTarget)}
          className={`grid h-8 w-8 place-items-center rounded-full border border-slate-200 bg-white text-slate-500 shadow-sm transition hover:bg-slate-50 hover:text-slate-700 focus-visible:opacity-100 ${
            menuOpen ? "opacity-100" : "opacity-100 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100"
          }`}
        >
          <Ellipsis className="h-4 w-4" />
        </button>
        {menuOpen && (
          <div
            role="menu"
            className={`absolute right-0 z-20 w-56 ${openUp ? "bottom-[calc(100%+4px)]" : "top-[calc(100%+4px)]"} overflow-hidden rounded-xl border border-slate-200 bg-white py-1 shadow-xl shadow-slate-900/10`}
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                void toggleRead(item);
              }}
              className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] text-slate-700 hover:bg-slate-50"
            >
              {item.isRead ? <Mail className="h-4 w-4 text-slate-500" /> : <MailOpen className="h-4 w-4 text-slate-500" />}
              {item.isRead ? "Đánh dấu là chưa đọc" : "Đánh dấu là đã đọc"}
            </button>
            {allowRemove && (
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  void removeWithToast(item);
                }}
                className="flex w-full items-center gap-2.5 px-3.5 py-2 text-left text-[13px] text-red-600 hover:bg-red-50"
              >
                <Trash2 className="h-4 w-4" />
                Gỡ thông báo này
              </button>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

/** Khung giữ chỗ khi đang tải */
export function NotificationRowSkeleton() {
  return (
    <li className="flex items-start gap-3 px-3 py-2.5">
      <span className="h-12 w-12 shrink-0 animate-pulse rounded-full bg-slate-200" />
      <span className="flex-1 space-y-2 pt-1">
        <span className="block h-3.5 w-3/4 animate-pulse rounded bg-slate-200" />
        <span className="block h-3 w-full animate-pulse rounded bg-slate-100" />
        <span className="block h-3 w-1/3 animate-pulse rounded bg-slate-100" />
      </span>
    </li>
  );
}
