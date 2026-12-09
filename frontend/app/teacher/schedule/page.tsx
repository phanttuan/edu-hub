"use client";

import { Suspense, useState } from "react";
import GoogleCalendarView from "../../components/calendar/GoogleCalendarView";
import { useCalendarCourses } from "../../components/calendar/useCalendarCourses";
import { useFocusEventParam } from "../../components/calendar/useFocusEventParam";
import { useI18n } from "@/lib/i18n";
import { usePageTitle } from "@/lib/use-page-title";
import { useShellPage } from "@/app/components/common/AppShell";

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

  // NC-C1: khung (thanh bên, thanh đầu) nằm ở layout khu vực — trang chỉ khai báo mục menu và ô tìm kiếm
  useShellPage({
    activeId: "schedule",
    searchValue: searchValue,
    onSearchChange: setSearchValue,
    searchPlaceholder: t("calendar.teacherSearchPlaceholder"),
  });

  return (
    <>
      <Suspense fallback={null}>
        <ScheduleCalendar searchValue={searchValue} />
      </Suspense>
    </>
  );
}
