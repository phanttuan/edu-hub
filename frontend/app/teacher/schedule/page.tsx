"use client";

import { Suspense, useState } from "react";
import TeacherShell from "../components/TeacherShell";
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
  const { t } = useI18n();
  usePageTitle(t("calendar.pageTitle"));
  const [searchValue, setSearchValue] = useState("");

  return (
    <TeacherShell
      activeId="schedule"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder={t("calendar.teacherSearchPlaceholder")}
    >
      <Suspense fallback={null}>
        <ScheduleCalendar searchValue={searchValue} />
      </Suspense>
    </TeacherShell>
  );
}
