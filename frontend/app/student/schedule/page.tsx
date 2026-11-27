"use client";

import { Suspense, useState } from "react";
import StudentShell from "../components/StudentShell";
import GoogleCalendarView from "../../components/calendar/GoogleCalendarView";
import { useCalendarCourses } from "../../components/calendar/useCalendarCourses";
import { useFocusEventParam } from "../../components/calendar/useFocusEventParam";

function ScheduleCalendar({ searchValue }: { searchValue: string }) {
  const { courses, isLoading } = useCalendarCourses();
  // ?event=<id>: mở thẳng sự kiện khi bấm từ thông báo
  const [focusEventId, clearFocus] = useFocusEventParam();

  return (
    <GoogleCalendarView
      role="STUDENT"
      courses={courses}
      isLoadingCourses={isLoading}
      externalSearchQuery={searchValue}
      focusEventId={focusEventId}
      onFocusHandled={clearFocus}
    />
  );
}

export default function StudentSchedulePage() {
  const [searchValue, setSearchValue] = useState("");

  return (
    <StudentShell
      activeId="schedule"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder="Lọc sự kiện theo tên, khóa học..."
    >
      <Suspense fallback={null}>
        <ScheduleCalendar searchValue={searchValue} />
      </Suspense>
    </StudentShell>
  );
}
