"use client";

import { useState } from "react";
import StudentShell from "../components/StudentShell";
import NotificationCenter from "../../components/notifications/NotificationCenter";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";

export default function StudentNotificationsPage() {
  const { t } = useI18n();
  usePageTitle(t("notificationsCenter.pageTitle"));
  const [search, setSearch] = useState("");

  return (
    <StudentShell
      activeId="notifs"
      searchPlaceholder={t("notificationsCenter.searchPlaceholder")}
      searchValue={search}
      onSearchChange={setSearch}
    >
      <NotificationCenter audience="student" searchQuery={search} />
    </StudentShell>
  );
}
