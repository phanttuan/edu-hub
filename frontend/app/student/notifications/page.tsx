"use client";

import { useState } from "react";
import StudentShell from "../components/StudentShell";
import NotificationCenter from "../../components/notifications/NotificationCenter";

export default function StudentNotificationsPage() {
  const [search, setSearch] = useState("");

  return (
    <StudentShell
      activeId="notifs"
      searchPlaceholder="Tìm trong thông báo..."
      searchValue={search}
      onSearchChange={setSearch}
    >
      <NotificationCenter audience="student" searchQuery={search} />
    </StudentShell>
  );
}
