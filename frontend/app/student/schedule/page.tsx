"use client";

import { Suspense, useState } from "react";
import StudentShell from "../components/StudentShell";
import GoogleCalendarView from "../../components/calendar/GoogleCalendarView";
import { useCalendarCourses } from "../../components/calendar/useCalendarCourses";
import { useFocusEventParam } from "../../components/calendar/useFocusEventParam";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";

function ScheduleCalendar({ searchValue }: { searchValue: string }) {
  const { courses, isLoading } = useCalendarCourses();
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
  const { t } = useI18n();
  usePageTitle(t("calendar.pageTitle"));
  const [searchValue, setSearchValue] = useState("");

  return (
    <StudentShell
      activeId="schedule"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder={t("calendar.studentSearchPlaceholder")}
    >
      <Suspense fallback={null}>
        <ScheduleCalendar searchValue={searchValue} />
      </Suspense>
    </StudentShell>
  );
}
