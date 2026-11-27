"use client";

import { useEffect, useState } from "react";
import type { CalendarCourseRef } from "@/lib/types/calendar";
import { fetchAllMyCourses } from "@/lib/api/course-api";

/**
 * Khóa học dùng cho trang Lịch (bộ lọc + form tạo sự kiện), dùng chung cho giáo viên và học viên:
 *  - lấy đủ mọi trang (không bị cắt ở 20 khóa đầu),
 *  - bỏ khóa đã lưu trữ (không còn hoạt động, không tạo được sự kiện).
 */
export function useCalendarCourses() {
  const [courses, setCourses] = useState<CalendarCourseRef[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetchAllMyCourses()
      .then((list) => {
        if (!active) return;
        setCourses(
          list
            .filter((c) => c.status !== "ARCHIVED")
            .map((c) => ({ id: c.id, name: c.name, courseCode: c.courseCode ?? "" })),
        );
      })
      .catch(() => {
        if (active) setCourses([]);
      })
      .finally(() => {
        if (active) setIsLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  return { courses, isLoading };
}
