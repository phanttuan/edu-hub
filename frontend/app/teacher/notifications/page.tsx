"use client";

import { useState } from "react";
import NotificationCenter from "../../components/notifications/NotificationCenter";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

export default function TeacherNotificationsPage() {
  const { t } = useI18n();
  usePageTitle(t("notificationsCenter.pageTitle"));
  const [search, setSearch] = useState("");

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({
    activeId: "notifs",
    searchPlaceholder: t("notificationsCenter.searchPlaceholder"),
    searchValue: search,
    onSearchChange: setSearch,
  });

  return (
    <>
      <NotificationCenter audience="teacher" searchQuery={search} />
    </>
  );
}
