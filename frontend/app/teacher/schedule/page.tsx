"use client";

import { Suspense, useState } from "react";
import TeacherShell from "../components/TeacherShell";
import GoogleCalendarView from "../../components/calendar/GoogleCalendarView";
import { useCalendarCourses } from "../../components/calendar/useCalendarCourses";
import { useFocusEventParam } from "../../components/calendar/useFocusEventParam";

function ScheduleCalendar({ searchValue }: { searchValue: string }) {
  const { courses, isLoading } = useCalendarCourses();
  // ?event=<id>: mở thẳng sự kiện khi bấm từ thông báo
  const [focusEventId, clearFocus] = useFocusEventParam();

  return (
    <GoogleCalendarView
      role="TEACHER"
      courses={courses}
      isLoadingCourses={isLoading}
      externalSearchQuery={searchValue}
      focusEventId={focusEventId}
      onFocusHandled={clearFocus}
    />
  );
}

export default function TeacherSchedulePage() {
  const [searchValue, setSearchValue] = useState("");

  return (
    <TeacherShell
      activeId="schedule"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder="Tìm kiếm sự kiện, khóa học..."
    >
      <Suspense fallback={null}>
        <ScheduleCalendar searchValue={searchValue} />
      </Suspense>
    </TeacherShell>
  );
}
