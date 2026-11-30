"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { Bell, BellOff, CheckCheck, RefreshCw, X } from "lucide-react";
import { toast } from "@/app/components/common/Toast";
import { fetchNotifications } from "@/lib/api/notification-api";
import { useI18n } from "@/lib/i18n";
import { groupByDay, NOTIFICATION_COPY, notificationsPageHref, useNow } from "@/lib/notifications/notification-meta";
import {
  markAllNotificationsAsRead,
  onNotificationEvent,
  reloadRecentNotifications,
  RECENT_LIMIT,
  startNotifications,
  useNotificationState,
} from "@/lib/notifications/notification-store";
import type { NotificationAudience, NotificationItem } from "@/lib/types/notification";
import NotificationRow, {
  NotificationIcon,
  NotificationRowSkeleton,
  useOpenNotification,
  usePrefetchNotification,
} from "./NotificationRow";

type Tab = "all" | "unread";
const LIVE_POPUP_MS = 6000;
const MAX_LIVE_POPUPS = 3;

export default function NotificationBell({ audience }: { audience: NotificationAudience }) {
  const { t } = useI18n();
  const { unreadCount, recent, loaded, error } = useNotificationState();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("all");
  const [unreadItems, setUnreadItems] = useState<NotificationItem[] | null>(null);
  const [unreadLoading, setUnreadLoading] = useState(false);
  const [live, setLive] = useState<NotificationItem[]>([]);
  const [announcement, setAnnouncement] = useState("");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Record<Tab, HTMLButtonElement | null>>({ all: null, unread: null });
  const panelId = useId();
  const now = useNow();
  const openNotification = useOpenNotification(audience);
  const prefetchNotification = usePrefetchNotification(audience);

  useEffect(() => {
    startNotifications();
  }, []);

  const loadUnread = useCallback(async () => {
    setUnreadLoading(true);
    try {
      const page = await fetchNotifications({ status: "unread", limit: RECENT_LIMIT });
      setUnreadItems(page.items);
    } catch {
      setUnreadItems([]);
    } finally {
      setUnreadLoading(false);
    }
  }, []);

  const unreadUsedRef = useRef(false);

  const selectTab = (next: Tab) => {
    setTab(next);
    if (next === "unread") {
      unreadUsedRef.current = true;
      void loadUnread();
    }
  };

  const toggleOpen = () => {
    const next = !open;
    setOpen(next);
    if (next && tab === "unread") void loadUnread();
    if (next) window.requestAnimationFrame(() => tabRefs.current[tab]?.focus());
    if (next) recent.slice(0, 6).forEach((item) => prefetchNotification(item, { data: false }));
  };

  const onTabKeyDown = (e: React.KeyboardEvent) => {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const next: Tab = e.key === "Home" ? "all" : e.key === "End" ? "unread" : tab === "all" ? "unread" : "all";
    selectTab(next);
    tabRefs.current[next]?.focus();
  };

  useEffect(
    () =>
      onNotificationEvent((event) => {
        switch (event.kind) {
          case "new":
            setUnreadItems((list) => (list ? [event.item, ...list.filter((n) => n.id !== event.item.id)] : list));
            setLive((list) => [event.item, ...list.filter((n) => n.id !== event.item.id)].slice(0, MAX_LIVE_POPUPS));
            setAnnouncement(t("notificationsCenter.newAnnouncementSr", { title: event.item.title }));
            window.setTimeout(() => setAnnouncement((text) => (text.endsWith(event.item.title) ? "" : text)), LIVE_POPUP_MS);
            window.setTimeout(() => setLive((list) => list.filter((n) => n.id !== event.item.id)), LIVE_POPUP_MS);
            break;
          case "update":
            setUnreadItems((list) => list && list.map((n) => (n.id === event.item.id ? event.item : n)));
            setLive((list) => (event.item.isRead ? list.filter((n) => n.id !== event.item.id) : list));
            break;
          case "remove":
            setUnreadItems((list) => list && list.filter((n) => n.id !== event.id));
            break;
          case "all-read":
            setUnreadItems((list) => list && list.map((n) => ({ ...n, isRead: true })));
            setLive([]);
            break;
          case "resync":
            if (unreadUsedRef.current) void loadUnread();
            break;
        }
      }),
    [loadUnread, t],
  );

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const handleOpenItem = (item: NotificationItem) => {
    setOpen(false);
    setLive((list) => list.filter((n) => n.id !== item.id));
    openNotification(item);
  };

  const handleMarkAll = async () => {
    try {
      await markAllNotificationsAsRead();
    } catch {
      toast.error(t("notificationsCenter.markAllFailedTitle"), t("notificationsCenter.tryAgainMsg"));
    }
  };

  const items = tab === "all" ? recent : (unreadItems ?? []);
  const shownLive = live.filter((n) => recent.some((r) => r.id === n.id));
  const listLoading = tab === "all" ? !loaded : unreadItems === null || (unreadLoading && unreadItems.length === 0);
  const badge = unreadCount > 99 ? "99+" : String(unreadCount);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={toggleOpen}
        aria-label={unreadCount > 0 ? t("notificationsCenter.bellUnreadAria", { count: unreadCount }) : t("nav.notifications")}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={`relative grid h-10 w-10 place-items-center rounded-full transition ${
          open ? "bg-blue-50 text-blue-600" : "text-slate-500 hover:bg-slate-100 hover:text-slate-700"
        }`}
      >
        <Bell className="h-5 w-5" />
        {unreadCount > 0 && (
          <span className="absolute -right-0.5 -top-0.5 grid h-[18px] min-w-[18px] place-items-center rounded-full bg-red-500 px-1 text-[10.5px] font-bold leading-none text-white ring-2 ring-white">
            {badge}
          </span>
        )}
      </button>

      {open && (
        <div
          ref={dialogRef}
          role="dialog"
          aria-label={t("nav.notifications")}
          className="fixed inset-x-2 top-[72px] z-50 flex max-h-[calc(100dvh-88px)] flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-slate-900/15 sm:absolute sm:inset-x-auto sm:right-0 sm:top-[calc(100%+10px)] sm:w-[400px] sm:max-h-[min(640px,calc(100dvh-96px))]"
        >
          <div className="flex items-center justify-between gap-2 px-4 pb-2 pt-3.5">
            <h2 className="text-[20px] font-extrabold tracking-tight text-slate-900">{t("nav.notifications")}</h2>
            <button
              type="button"
              onClick={handleMarkAll}
              disabled={unreadCount === 0}
              title={t("notificationsCenter.markAllTitle")}
              className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold text-blue-600 transition hover:bg-blue-50 disabled:cursor-default disabled:text-slate-300 disabled:hover:bg-transparent"
            >
              <CheckCheck className="h-4 w-4" />
              <span className="hidden sm:inline">{t("notificationsCenter.markAllBtn")}</span>
            </button>
          </div>

          <div className="flex gap-1.5 px-4 pb-2" role="tablist" aria-label={t("notificationsCenter.filterAria")} onKeyDown={onTabKeyDown}>
            {(
              [
                ["all", t("notificationsCenter.tabAll")],
                ["unread", unreadCount > 0 ? t("notificationsCenter.tabUnreadCount", { count: badge }) : t("notificationsCenter.tabUnread")],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                ref={(el) => {
                  tabRefs.current[id] = el;
                }}
                type="button"
                role="tab"
                aria-selected={tab === id}
                aria-controls={panelId}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => selectTab(id)}
                className={`rounded-full px-3.5 py-1.5 text-[13px] font-semibold transition ${
                  tab === id ? "bg-blue-100/80 text-blue-700" : "text-slate-600 hover:bg-slate-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            id={panelId}
            role="tabpanel"
            data-notification-scroll
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-1.5 pb-1.5"
          >
            {tab === "all" && error ? (
              <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
                <p className="text-[13px] text-slate-500">{t("notificationsCenter.loadFailed")}</p>
                <button
                  type="button"
                  onClick={() => void reloadRecentNotifications()}
                  className="flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-semibold text-blue-600 hover:bg-blue-50"
                >
                  <RefreshCw className="h-3.5 w-3.5" /> {t("common.retry")}
                </button>
              </div>
            ) : listLoading ? (
              <ul aria-busy="true">
                {Array.from({ length: 4 }, (_, i) => (
                  <NotificationRowSkeleton key={i} />
                ))}
              </ul>
            ) : items.length === 0 ? (
              <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
                <span className="grid h-14 w-14 place-items-center rounded-full bg-slate-100 text-slate-400">
                  <BellOff className="h-6 w-6" />
                </span>
                <p className="text-[14px] font-semibold text-slate-700">
                  {tab === "unread" ? t("notificationsCenter.emptyUnreadTitle") : t("notificationsCenter.emptyAllTitle")}
                </p>
                <p className="text-[12.5px] text-slate-500">
                  {tab === "unread" ? t("notificationsCenter.emptyUnreadHint") : NOTIFICATION_COPY[audience].empty}
                </p>
              </div>
            ) : (
              groupByDay(items, now).map(([label, list]) => (
                <section key={label} aria-label={label}>
                  <h3 className="sticky top-0 z-[1] bg-white px-3 pb-1.5 pt-3 text-[12.5px] font-bold text-slate-500">
                    {label}
                  </h3>
                  <ul className="space-y-0.5">
                    {list.map((item) => (
                      <NotificationRow key={item.id} item={item} audience={audience} now={now} onOpen={handleOpenItem} />
                    ))}
                  </ul>
                </section>
              ))
            )}
          </div>

          <div className="border-t border-slate-100 p-1.5">
            <Link
              href={notificationsPageHref(audience)}
              onClick={() => setOpen(false)}
              className="block rounded-lg py-2 text-center text-[13.5px] font-semibold text-blue-600 transition hover:bg-slate-50"
            >
              {t("notificationsCenter.viewAllLink")}
            </Link>
          </div>
        </div>
      )}

      <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>

      {shownLive.length > 0 &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="pointer-events-none fixed bottom-4 left-4 z-[90] flex w-[min(360px,calc(100vw-32px))] flex-col-reverse gap-2 transition-[left] duration-300 ease-in-out lg:left-[calc(var(--sidebar-w,0px)+16px)]">
            {shownLive.map((item) => (
              <div
                key={item.id}
                data-notification-popup
                className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-2xl shadow-slate-900/15 animate-[confirmPop_.22s_ease-out]"
              >
                <button
                  type="button"
                  onClick={() => handleOpenItem(item)}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left"
                >
                  <NotificationIcon item={item} size="sm" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-[11px] font-semibold uppercase tracking-wide text-blue-600">
                      {t("notificationsCenter.newPopupBadge")}
                    </span>
                    <span className="line-clamp-2 text-[13px] font-semibold leading-snug text-slate-900">
                      {item.title}
                    </span>
                    {item.message && (
                      <span className="line-clamp-1 text-[12px] text-slate-500">{item.message}</span>
                    )}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={t("common.close")}
                  onClick={() => setLive((list) => list.filter((n) => n.id !== item.id))}
                  className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-600"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
