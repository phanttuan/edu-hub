"use client";

import { useEffect } from "react";
import Link from "next/link";
import { BellOff } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import {
  formatRelativeTime,
  isNotificationTargetGone,
  notificationHref,
  notificationsPageHref,
  useNow,
} from "@/lib/notifications/notification-meta";
import { startNotifications, useNotificationState } from "@/lib/notifications/notification-store";
import type { NotificationAudience } from "@/lib/types/notification";
import { NotificationIcon, useOpenNotification, usePrefetchNotification } from "./NotificationRow";

export default function RecentNotificationsCard({
  audience,
  limit = 4,
  title,
}: {
  audience: NotificationAudience;
  limit?: number;
  title?: string;
}) {
  const { t } = useI18n();
  const { recent, loaded, unreadCount } = useNotificationState();
  const now = useNow();
  const openNotification = useOpenNotification(audience);
  const prefetchNotification = usePrefetchNotification(audience);
  const items = recent.slice(0, limit);

  useEffect(() => {
    startNotifications();
  }, []);

  return (
    <section className="flex flex-col rounded-2xl border border-slate-200/70 bg-white p-4 sm:p-5">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[16px] font-extrabold tracking-tight text-slate-900">
          {title ?? t("notificationsCenter.recentCardTitle")}
          {unreadCount > 0 && (
            <span className="rounded-full bg-danger px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </h2>
        <Link
          href={notificationsPageHref(audience)}
          className="shrink-0 text-[13px] font-semibold text-blue-600 hover:text-blue-700"
        >
          {t("dashboard.viewAll")} <span aria-hidden>→</span>
        </Link>
      </div>

      {!loaded ? (
        <ul className="space-y-3" aria-busy="true">
          {Array.from({ length: 3 }, (_, i) => (
            <li key={i} className="flex gap-3">
              <span className="h-10 w-10 shrink-0 animate-pulse rounded-full bg-slate-200" />
              <span className="flex-1 space-y-2 pt-1">
                <span className="block h-3 w-3/4 animate-pulse rounded bg-slate-200" />
                <span className="block h-3 w-1/2 animate-pulse rounded bg-slate-100" />
              </span>
            </li>
          ))}
        </ul>
      ) : items.length === 0 ? (
        // Cùng kiểu trạng thái rỗng với các ô khác của trang tổng quan; căn giữa theo chiều cao ô bên cạnh
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 py-8 text-center">
          <span className="grid h-11 w-11 place-items-center rounded-full bg-slate-100 text-slate-400">
            <BellOff className="h-5 w-5" aria-hidden />
          </span>
          <p className="mt-1 text-[13.5px] font-semibold text-slate-700">{t("notificationsCenter.recentEmpty")}</p>
        </div>
      ) : (
        <ul className="-mx-2 space-y-0.5">
          {items.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => openNotification(item)}
                onPointerEnter={() => prefetchNotification(item)}
                onFocus={() => prefetchNotification(item)}
                className={`flex w-full items-start gap-3 rounded-lg px-2 py-2 text-left transition hover:bg-slate-50 ${
                  notificationHref(item, audience) ? "" : "cursor-default"
                }`}
              >
                <NotificationIcon item={item} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="flex items-start justify-between gap-2">
                    <span
                      className={`line-clamp-2 text-[13px] leading-snug ${
                        item.isRead ? "font-medium text-slate-700" : "font-bold text-slate-900"
                      }`}
                    >
                      {item.title}
                    </span>
                    <span className={`shrink-0 text-[11px] ${item.isRead ? "text-slate-500" : "font-semibold text-blue-600"}`}>
                      {formatRelativeTime(item.createdAt, now)}
                    </span>
                  </span>
                  <span className="mt-0.5 line-clamp-1 text-[12.5px] text-slate-500">
                    {item.course ? `${item.course.courseCode ?? item.course.name} · ` : ""}
                    {item.message}
                  </span>
                  {isNotificationTargetGone(item) && (
                    <span className="mt-0.5 block text-[11.5px] italic text-slate-500">
                      {t("notificationsCenter.unavailableInline")}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
