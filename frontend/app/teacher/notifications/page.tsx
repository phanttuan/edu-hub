"use client";

import { useState } from "react";
import TeacherShell from "../components/TeacherShell";
import NotificationCenter from "../../components/notifications/NotificationCenter";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";

export default function TeacherNotificationsPage() {
  const { t } = useI18n();
  usePageTitle(t("notificationsCenter.pageTitle"));
  const [search, setSearch] = useState("");

  return (
    <TeacherShell
      activeId="notifs"
      searchPlaceholder={t("notificationsCenter.searchPlaceholder")}
      searchValue={search}
      onSearchChange={setSearch}
    >
      <NotificationCenter audience="teacher" searchQuery={search} />
    </TeacherShell>
  );
}
