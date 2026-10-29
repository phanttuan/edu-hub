"use client";

import { useState } from "react";
import StudentShell from "../components/StudentShell";
import GoogleCalendarView from "../../components/calendar/GoogleCalendarView";
import { useCalendarCourses } from "../../components/calendar/useCalendarCourses";

export default function StudentSchedulePage() {
  const [searchValue, setSearchValue] = useState("");
  const { courses, isLoading } = useCalendarCourses();

  return (
    <StudentShell
      activeId="schedule"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder="Tìm kiếm sự kiện, môn học..."
    >
      <GoogleCalendarView role="STUDENT" courses={courses} isLoadingCourses={isLoading} externalSearchQuery={searchValue} />
    </StudentShell>
  );
}
