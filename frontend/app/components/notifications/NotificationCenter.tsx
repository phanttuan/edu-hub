"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BellOff, CheckCheck, GraduationCap, Inbox, Loader2, Mail, MailOpen, RefreshCw, X } from "lucide-react";
import { toast } from "@/app/components/common/Toast";
import { fetchNotifications, fetchNotificationSummary } from "@/lib/api/notification-api";
import {
  groupByDay,
  formatRelativeTime,
  NOTIFICATION_COPY,
  NOTIFICATION_TYPE_META,
  NOTIFICATION_TYPE_ORDER,
  useNow,
} from "@/lib/notifications/notification-meta";
import {
  markAllNotificationsAsRead,
  onNotificationEvent,
  startNotifications,
  useNotificationState,
} from "@/lib/notifications/notification-store";
import type {
  NotificationAudience,
  NotificationItem,
  NotificationSummary,
  NotificationType,
} from "@/lib/types/notification";
import NotificationRow, { NotificationRowSkeleton, useOpenNotification } from "./NotificationRow";

const PAGE_SIZE = 20;
/** Khoảng cách từ mép trên màn hình tới cột phải khi ghim (dưới thanh trên cùng 68px) */
const ASIDE_TOP = 88;
/** Số khóa học hiện sẵn trong ô "Theo khóa học" */
const COURSE_PREVIEW = 5;
type StatusFilter = "all" | "unread";

interface Filters {
  status: StatusFilter;
  type: NotificationType | null;
  courseId: string | null;
}

const matchesFilters = (item: NotificationItem, f: Filters) =>
  (f.status === "all" || !item.isRead) &&
  (!f.type || item.type === f.type) &&
  (!f.courseId || item.course?.id === f.courseId);

/**
 * Trang Thông báo đầy đủ (FR-EDU-103): lọc theo trạng thái / loại / khóa học, nhóm theo ngày,
 * phân trang "Xem thêm", đánh dấu đọc / chưa đọc, gỡ thông báo. Đồng bộ realtime với chuông trên header.
 */
export default function NotificationCenter({
  audience,
  searchQuery = "",
}: {
  audience: NotificationAudience;
  /** Từ khóa ở ô tìm kiếm trên header — lọc trong các thông báo đã tải */
  searchQuery?: string;
}) {
  const { unreadCount } = useNotificationState();
  const [filters, setFilters] = useState<Filters>({ status: "all", type: null, courseId: null });
  // Mở từ menu trên thẻ khóa học (?courseId=...) → lọc sẵn theo khóa học đó. Đọc sau khi trang đã hiển thị:
  // lúc chuyển trang phía client, địa chỉ trên thanh URL chỉ đổi sau lần render đầu.
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("courseId");
    if (!fromUrl || !/^[1-9]\d*$/.test(fromUrl)) return;
    queueMicrotask(() => setFilters((f) => ({ ...f, courseId: fromUrl })));
  }, []);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState(false);
  const [summary, setSummary] = useState<NotificationSummary | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const requestId = useRef(0);
  const summaryTimer = useRef<number | null>(null);
  const now = useNow();
  const openNotification = useOpenNotification(audience);

  useEffect(() => {
    startNotifications();
  }, []);

  const loadSummary = useCallback(() => {
    fetchNotificationSummary()
      .then(setSummary)
      .catch(() => undefined);
  }, []);

  /** Gom nhiều thay đổi liên tiếp thành một lần tải lại số liệu tổng quan */
  const scheduleSummary = useCallback(() => {
    if (summaryTimer.current) window.clearTimeout(summaryTimer.current);
    summaryTimer.current = window.setTimeout(loadSummary, 400);
  }, [loadSummary]);

  useEffect(() => {
    loadSummary();
    return () => {
      if (summaryTimer.current) window.clearTimeout(summaryTimer.current);
    };
  }, [loadSummary]);

  // Tải trang đầu mỗi khi đổi bộ lọc (bỏ kết quả của yêu cầu cũ nếu người dùng đổi lọc nhanh)
  useEffect(() => {
    const id = ++requestId.current;
    Promise.resolve()
      .then(() => {
        setLoading(true);
        setError(false);
        return fetchNotifications({
          status: filters.status,
          type: filters.type ?? undefined,
          courseId: filters.courseId ?? undefined,
          limit: PAGE_SIZE,
        });
      })
      .then((page) => {
        if (id !== requestId.current) return;
        setItems(page.items);
        setNextCursor(page.nextCursor);
      })
      .catch(() => {
        if (id === requestId.current) setError(true);
      })
      .finally(() => {
        if (id === requestId.current) setLoading(false);
      });
  }, [filters, reloadKey]);

  // Đồng bộ với thay đổi realtime và thao tác ở chuông / tab khác
  useEffect(
    () =>
      onNotificationEvent((event) => {
        switch (event.kind) {
          case "new":
            setItems((list) =>
              matchesFilters(event.item, filters) && !list.some((n) => n.id === event.item.id)
                ? [event.item, ...list]
                : list,
            );
            break;
          case "update":
            setItems((list) => list.map((n) => (n.id === event.item.id ? event.item : n)));
            break;
          case "remove":
            setItems((list) => list.filter((n) => n.id !== event.id));
            break;
          case "all-read":
            setItems((list) => list.map((n) => (n.isRead ? n : { ...n, isRead: true, readAt: new Date().toISOString() })));
            break;
          case "resync":
            setReloadKey((k) => k + 1);
            break;
        }
        scheduleSummary();
      }),
    [filters, scheduleSummary],
  );

  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    const id = requestId.current;
    setLoadingMore(true);
    try {
      const page = await fetchNotifications({
        status: filters.status,
        type: filters.type ?? undefined,
        courseId: filters.courseId ?? undefined,
        before: nextCursor,
        limit: PAGE_SIZE,
      });
      if (id !== requestId.current) return;
      setItems((list) => [...list, ...page.items.filter((n) => !list.some((x) => x.id === n.id))]);
      setNextCursor(page.nextCursor);
    } catch {
      toast.error("Không tải thêm được thông báo", "Vui lòng thử lại.");
    } finally {
      setLoadingMore(false);
    }
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsAsRead();
      toast.success("Đã đánh dấu tất cả là đã đọc");
    } catch {
      toast.error("Không đánh dấu được", "Vui lòng thử lại.");
    }
  };

  const q = searchQuery.trim().toLowerCase();
  const visible = useMemo(
    () =>
      q
        ? items.filter((n) => `${n.title} ${n.message} ${n.course?.courseCode ?? ""} ${n.course?.name ?? ""}`.toLowerCase().includes(q))
        : items,
    [items, q],
  );

  const groups = useMemo(() => groupByDay(visible, now), [visible, now]);

  const typeCounts = useMemo(() => new Map(summary?.byType.map((t) => [t.type, t]) ?? []), [summary]);
  const typeFilters = NOTIFICATION_TYPE_ORDER.filter((t) => (typeCounts.get(t)?.count ?? 0) > 0 || filters.type === t);
  const selectedCourse = summary?.byCourse.find((c) => c.course.id === filters.courseId)?.course ?? null;
  const total = summary?.total ?? 0;
  const hasFilter = filters.status !== "all" || filters.type !== null || filters.courseId !== null;

  const setFilter = (patch: Partial<Filters>) => setFilters((f) => ({ ...f, ...patch }));

  // Cột phải bám theo khi cuộn. Nếu cột cao hơn màn hình thì ghim theo mép dưới (top âm) để vẫn thấy hết
  // nội dung mà không cần thanh cuộn riêng bên trong.
  const asideRef = useRef<HTMLElement>(null);
  const [asideTop, setAsideTop] = useState(ASIDE_TOP);
  useEffect(() => {
    const el = asideRef.current;
    if (!el) return;
    const measure = () => setAsideTop(Math.min(ASIDE_TOP, window.innerHeight - el.offsetHeight - 16));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // "Theo khóa học" chỉ hiện vài khóa mới nhất để cột phải gọn; khóa đang lọc luôn được giữ lại
  const [showAllCourses, setShowAllCourses] = useState(false);
  const allCourses = summary?.byCourse ?? [];
  const visibleCourses = showAllCourses
    ? allCourses
    : allCourses.filter((c, i) => i < COURSE_PREVIEW || c.course.id === filters.courseId);

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_330px]">
      {/* ===== Danh sách ===== */}
      <section className="min-w-0 rounded-2xl border border-slate-200/70 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
        <div className="flex flex-col items-center gap-3 px-4 pt-5 text-center sm:px-6 sm:pt-6">
          <div>
            <h1 className="text-[24px] font-extrabold tracking-tight text-slate-900">Thông báo</h1>
            <p className="mt-1.5 text-[13.5px] text-slate-500">
              {NOTIFICATION_COPY[audience].subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={handleMarkAll}
            disabled={unreadCount === 0}
            className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold text-blue-600 ring-1 ring-blue-200 transition hover:bg-blue-50 disabled:cursor-default disabled:text-slate-300 disabled:ring-slate-200 disabled:hover:bg-transparent xl:hidden"
          >
            <CheckCheck className="h-4 w-4" /> Đọc tất cả
          </button>
        </div>

        {/* Bộ lọc */}
        <div className="space-y-3 border-b border-slate-100 px-4 pb-5 pt-4 sm:px-6 sm:pb-6">
          <div className="flex flex-wrap items-center justify-center gap-1.5" role="tablist" aria-label="Trạng thái">
            {(
              [
                ["all", "Tất cả"],
                ["unread", unreadCount > 0 ? `Chưa đọc (${unreadCount})` : "Chưa đọc"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={filters.status === id}
                onClick={() => setFilter({ status: id })}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${
                  filters.status === id ? "bg-blue-100/80 text-blue-700" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
            {selectedCourse && (
              <span className="ml-1 flex items-center gap-1.5 rounded-full bg-slate-100 py-1 pl-3 pr-1 text-[12.5px] font-semibold text-slate-700">
                <GraduationCap className="h-3.5 w-3.5 text-slate-500" />
                <span className="max-w-[200px] truncate" title={selectedCourse.name}>
                  {selectedCourse.courseCode ? `${selectedCourse.courseCode} · ` : ""}
                  {selectedCourse.name}
                </span>
                <button
                  type="button"
                  aria-label="Bỏ lọc khóa học"
                  onClick={() => setFilter({ courseId: null })}
                  className="grid h-6 w-6 place-items-center rounded-full text-slate-500 hover:bg-slate-200"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            )}
          </div>

          {typeFilters.length > 0 && (
            <div className="flex flex-wrap justify-center gap-1.5" aria-label="Loại thông báo">
              <button
                type="button"
                onClick={() => setFilter({ type: null })}
                className={`rounded-lg px-3 py-1.5 text-[12.5px] font-medium ring-1 transition ${
                  filters.type === null ? "bg-brand text-white ring-blue-600 shadow-sm shadow-blue-600/20" : "bg-white text-slate-600 ring-slate-200 hover:bg-blue-50/60 hover:text-blue-700 hover:ring-blue-200"
                }`}
              >
                Mọi loại
              </button>
              {typeFilters.map((type) => {
                const meta = NOTIFICATION_TYPE_META[type];
                const count = typeCounts.get(type);
                const active = filters.type === type;
                return (
                  <button
                    key={type}
                    type="button"
                    onClick={() => setFilter({ type: active ? null : type })}
                    className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium ring-1 transition ${
                      active ? "bg-brand text-white ring-blue-600 shadow-sm shadow-blue-600/20" : "bg-white text-slate-600 ring-slate-200 hover:bg-blue-50/60 hover:text-blue-700 hover:ring-blue-200"
                    }`}
                  >
                    <meta.Icon className={`h-3.5 w-3.5 ${active ? "text-white" : "text-slate-400"}`} />
                    {meta.label}
                    {count && count.unreadCount > 0 && (
                      <span
                        className={`grid h-[18px] min-w-[18px] place-items-center rounded-full px-1 text-[10.5px] font-bold ${
                          active ? "bg-white text-blue-700" : "bg-red-500 text-white"
                        }`}
                      >
                        {count.unreadCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="px-2 py-3 sm:px-3 sm:pb-4">
          {error ? (
            <div className="flex flex-col items-center gap-2 px-6 py-14 text-center">
              <p className="text-[14px] text-slate-600">Không tải được thông báo.</p>
              <button
                type="button"
                onClick={() => setReloadKey((k) => k + 1)}
                className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-blue-600 hover:bg-blue-50"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Thử lại
              </button>
            </div>
          ) : loading ? (
            <ul aria-busy="true">
              {Array.from({ length: 6 }, (_, i) => (
                <NotificationRowSkeleton key={i} />
              ))}
            </ul>
          ) : visible.length === 0 ? (
            <div className="flex flex-col items-center gap-2 px-6 py-16 text-center">
              <span className="grid h-16 w-16 place-items-center rounded-full bg-slate-100 text-slate-400">
                {hasFilter || q ? <Inbox className="h-7 w-7" /> : <BellOff className="h-7 w-7" />}
              </span>
              <p className="text-[15px] font-semibold text-slate-700">
                {q
                  ? "Không có thông báo nào khớp từ khóa"
                  : filters.status === "unread" && !filters.type && !filters.courseId
                    ? "Bạn đã đọc hết thông báo"
                    : hasFilter
                      ? "Không có thông báo nào theo bộ lọc này"
                      : "Chưa có thông báo nào"}
              </p>
              {!hasFilter && !q && (
                <p className="max-w-sm text-[13px] text-slate-500">
                  {NOTIFICATION_COPY[audience].empty}
                </p>
              )}
              {hasFilter && (
                <button
                  type="button"
                  onClick={() => setFilters({ status: "all", type: null, courseId: null })}
                  className="mt-1 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-blue-600 hover:bg-blue-50"
                >
                  Xóa bộ lọc
                </button>
              )}
            </div>
          ) : (
            <>
              {groups.map(([label, list]) => (
                <div key={label} className="mb-1">
                  <h2 className="px-3 pb-2 pt-4 text-[14px] font-bold text-slate-800">{label}</h2>
                  <ul className="space-y-1">
                    {list.map((item) => (
                      <NotificationRow
                        key={item.id}
                        item={item}
                        audience={audience}
                        now={now}
                        onOpen={openNotification}
                        allowRemove
                        showTypeChip
                      />
                    ))}
                  </ul>
                </div>
              ))}
              {nextCursor && (
                <div className="px-3 pb-2 pt-1">
                  <button
                    type="button"
                    onClick={loadMore}
                    disabled={loadingMore}
                    className="flex w-full items-center justify-center gap-2 rounded-lg bg-slate-100 py-2.5 text-[13.5px] font-semibold text-slate-700 transition hover:bg-slate-200 disabled:opacity-70"
                  >
                    {loadingMore && <Loader2 className="h-4 w-4 animate-spin" />}
                    {loadingMore ? "Đang tải…" : "Xem thông báo cũ hơn"}
                  </button>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      {/* ===== Thanh bên ===== */}
      <aside ref={asideRef} style={{ top: asideTop }} className="min-w-0 space-y-5 xl:sticky xl:self-start">
        <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
          <h2 className="text-[15px] font-extrabold text-slate-900">Tổng quan</h2>
          <div className="mt-4 grid grid-cols-3 gap-2.5">
            {[
              { label: "Tổng số", value: total, Icon: Inbox, tone: "text-slate-600" },
              { label: "Chưa đọc", value: unreadCount, Icon: Mail, tone: "text-blue-600" },
              { label: "Đã đọc", value: Math.max(0, total - unreadCount), Icon: MailOpen, tone: "text-emerald-600" },
            ].map(({ label, value, Icon, tone }) => (
              <div key={label} className="rounded-xl bg-slate-50 px-2 py-3 text-center">
                <Icon className={`mx-auto h-[18px] w-[18px] ${tone}`} />
                <b className="mt-1 block text-[19px] leading-none text-slate-900">{summary ? value : "–"}</b>
                <span className="mt-1 block text-[11.5px] text-slate-500">{label}</span>
              </div>
            ))}
          </div>
          <button
            type="button"
            onClick={handleMarkAll}
            disabled={unreadCount === 0}
            className="mt-4 flex w-full items-center justify-center gap-1.5 rounded-lg py-2.5 text-[13px] font-semibold text-blue-600 ring-1 ring-blue-200 transition hover:bg-blue-50 disabled:cursor-default disabled:text-slate-300 disabled:ring-slate-200 disabled:hover:bg-transparent"
          >
            <CheckCheck className="h-4 w-4" /> Đánh dấu tất cả là đã đọc
          </button>
        </section>

        <section className="rounded-2xl border border-slate-200/70 bg-white p-5 shadow-[0_1px_2px_rgba(15,23,42,0.05)]">
          <h2 className="text-[15px] font-extrabold text-slate-900">Theo khóa học</h2>
          {!summary ? (
            <ul className="mt-4 space-y-2" aria-busy="true">
              {Array.from({ length: 3 }, (_, i) => (
                <li key={i} className="h-11 animate-pulse rounded-lg bg-slate-100" />
              ))}
            </ul>
          ) : summary.byCourse.length === 0 ? (
            <p className="mt-2 text-[13px] text-slate-500">Chưa có thông báo từ khóa học nào.</p>
          ) : (
            <ul className="-mx-2 mt-3 space-y-1">
              {visibleCourses.map((c) => {
                const active = filters.courseId === c.course.id;
                return (
                  <li key={c.course.id}>
                    <button
                      type="button"
                      onClick={() => setFilter({ courseId: active ? null : c.course.id })}
                      aria-pressed={active}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2 py-2 text-left transition ${
                        active ? "bg-blue-50 ring-1 ring-blue-200" : "hover:bg-slate-50"
                      }`}
                    >
                      <span
                        className="block h-9 w-[88px] shrink-0 truncate rounded-lg bg-blue-50 px-1.5 text-center text-[11px] font-bold leading-9 tracking-tight text-blue-700"
                        title={c.course.courseCode ?? c.course.name}
                      >
                        {c.course.courseCode ?? c.course.name}
                      </span>
                      <span className="min-w-0 flex-1">
                        <b className="block truncate text-[13px] text-slate-800">{c.course.name}</b>
                        <span className="block text-[11.5px] text-slate-500">
                          {c.unreadCount > 0 ? `${c.unreadCount} chưa đọc · ` : ""}
                          {c.latestAt ? formatRelativeTime(c.latestAt, now) : `${c.count} thông báo`}
                        </span>
                      </span>
                      {c.unreadCount > 0 && <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-brand" aria-hidden />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {summary && summary.byCourse.length > COURSE_PREVIEW && (
            <button
              type="button"
              onClick={() => setShowAllCourses((v) => !v)}
              aria-expanded={showAllCourses}
              className="mt-3 w-full border-t border-slate-100 pt-3 text-[12.5px] font-semibold text-blue-600 transition hover:text-blue-700"
            >
              {showAllCourses ? "Thu gọn" : `Xem thêm ${summary.byCourse.length - COURSE_PREVIEW} khóa học`}
            </button>
          )}
        </section>
      </aside>
    </div>
  );
}
