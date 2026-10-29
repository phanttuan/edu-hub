"use client";

import { useState } from "react";
import TeacherShell from "../components/TeacherShell";
import GoogleCalendarView from "../../components/calendar/GoogleCalendarView";
import { useCalendarCourses } from "../../components/calendar/useCalendarCourses";

export default function TeacherSchedulePage() {
  const [searchValue, setSearchValue] = useState("");
  const { courses, isLoading } = useCalendarCourses();

  return (
    <TeacherShell
      activeId="schedule"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder="Tìm kiếm sự kiện, khóa học..."
    >
      <GoogleCalendarView role="TEACHER" courses={courses} isLoadingCourses={isLoading} externalSearchQuery={searchValue} />
    </TeacherShell>
  );
}
