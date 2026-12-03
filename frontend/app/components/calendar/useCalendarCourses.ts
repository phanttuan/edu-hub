"use client";

import { useQuery } from "@tanstack/react-query";
import type { CalendarCourseRef } from "@/lib/types/calendar";
import { fetchAllMyCourses } from "@/lib/api/course-api";
import { queryKeys } from "@/lib/query/keys";

const EMPTY: CalendarCourseRef[] = [];

/**
 * Khóa học dùng cho trang Lịch (bộ lọc + form tạo sự kiện), dùng chung cho giáo viên và học viên:
 *  - lấy đủ mọi trang (không bị cắt ở 20 khóa đầu),
 *  - bỏ khóa đã lưu trữ (không còn hoạt động, không tạo được sự kiện).
 * NC-C4: qua TanStack Query — lỗi thì coi như chưa có khóa nào (như trước).
 */
export function useCalendarCourses() {
  const query = useQuery({
    queryKey: queryKeys.course.list({ view: "calendar", all: true }),
    queryFn: async (): Promise<CalendarCourseRef[]> => {
      const list = await fetchAllMyCourses();
      return list
        .filter((c) => c.status !== "ARCHIVED")
        .map((c) => ({ id: c.id, name: c.name, courseCode: c.courseCode ?? "" }));
    },
  });
  return { courses: query.data ?? EMPTY, isLoading: query.isPending && query.fetchStatus !== "idle" };
}
