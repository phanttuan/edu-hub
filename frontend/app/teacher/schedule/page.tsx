"use client";

import { useEffect, useState } from "react";
import TeacherShell from "../components/TeacherShell";
import GoogleCalendarView from "../../components/calendar/GoogleCalendarView";
import type { CalendarCourseRef } from "@/lib/types/calendar";
import { fetchTeacherCourses } from "@/lib/api/course-api";

export default function TeacherSchedulePage() {
  const [searchValue, setSearchValue] = useState("");
  const [courses, setCourses] = useState<CalendarCourseRef[]>([]);
  const [isLoadingCourses, setIsLoadingCourses] = useState(false);

  useEffect(() => {
    let mounted = true;
    setIsLoadingCourses(true);
    fetchTeacherCourses()
      .then((res) => {
        if (!mounted) return;
        const mapped: CalendarCourseRef[] = (res.items || []).map((c) => ({
          id: c.id,
          name: c.name,
          courseCode: c.courseCode,
        }));
        setCourses(mapped);
      })
      .catch((err) => {
        console.error("Failed to fetch teacher courses:", err);
      })
      .finally(() => {
        if (mounted) setIsLoadingCourses(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  return (
    <TeacherShell
      activeId="schedule"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder="Tìm kiếm sự kiện, khóa học..."
    >
      <GoogleCalendarView
        role="TEACHER"
        courses={courses}
        isLoadingCourses={isLoadingCourses}
        externalSearchQuery={searchValue}
      />
    </TeacherShell>
  );
}
