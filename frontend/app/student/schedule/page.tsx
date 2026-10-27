"use client";

import { useEffect, useState } from "react";
import StudentShell from "../components/StudentShell";
import GoogleCalendarView from "../../components/calendar/GoogleCalendarView";
import type { CalendarCourseRef } from "@/lib/types/calendar";
import { fetchStudentCourses } from "@/lib/api/course-api";

export default function StudentSchedulePage() {
  const [searchValue, setSearchValue] = useState("");
  const [courses, setCourses] = useState<CalendarCourseRef[]>([]);
  const [isLoadingCourses, setIsLoadingCourses] = useState(false);

  useEffect(() => {
    let mounted = true;
    setIsLoadingCourses(true);
    fetchStudentCourses()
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
        console.error("Failed to fetch student courses:", err);
      })
      .finally(() => {
        if (mounted) setIsLoadingCourses(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  return (
    <StudentShell
      activeId="schedule"
      searchValue={searchValue}
      onSearchChange={setSearchValue}
      searchPlaceholder="Tìm kiếm sự kiện, môn học..."
    >
      <GoogleCalendarView
        role="STUDENT"
        courses={courses}
        isLoadingCourses={isLoadingCourses}
        externalSearchQuery={searchValue}
      />
    </StudentShell>
  );
}
