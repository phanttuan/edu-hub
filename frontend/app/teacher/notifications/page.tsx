"use client";

import { useState } from "react";
import TeacherShell from "../components/TeacherShell";
import NotificationCenter from "../../components/notifications/NotificationCenter";

export default function TeacherNotificationsPage() {
  const [search, setSearch] = useState("");

  return (
    <TeacherShell
      activeId="notifs"
      searchPlaceholder="Tìm trong thông báo..."
      searchValue={search}
      onSearchChange={setSearch}
    >
      <NotificationCenter audience="teacher" searchQuery={search} />
    </TeacherShell>
  );
}
