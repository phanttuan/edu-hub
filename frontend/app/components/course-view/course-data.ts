"use client";

import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient, type QueryKey } from "@tanstack/react-query";
import type { CourseContentDto } from "@/lib/types/learning-content";
import type { AssignmentDto } from "@/lib/types/assignment";
import type { QuizDto } from "@/lib/types/quiz";
import { fetchCourseContent } from "@/lib/api/learning-content-api";
import { fetchCourseAssignments } from "@/lib/api/assignment-api";
import { fetchCourseQuizzes } from "@/lib/api/quiz-api";
import { isForbiddenError } from "@/lib/api/http-client";
import { queryKeys } from "@/lib/query/keys";
import { translate } from "@/lib/i18n";

/**
 * NC-C4: dữ liệu cây nội dung của một khóa học qua TanStack Query.
 * Mọi trang trong khóa (chi tiết khóa, học liệu, bài tập, đề kiểm tra, mục lục CourseShell…) dùng chung một bản đệm
 * theo `queryKeys.content.course(courseId)` → chuyển trang không tải lại, sửa xong chỉ cần xóa đệm một khóa.
 */

type Updater<T> = T | ((prev: T) => T);

/** Mảng rỗng cố định — tránh tạo mảng mới mỗi lần render khi chưa có dữ liệu */
const NO_ASSIGNMENTS: AssignmentDto[] = [];
const NO_QUIZZES: QuizDto[] = [];

/** `setQueryData` theo kiểu `setState` (`key` phải ổn định — tạo bằng `useMemo`) — cho cập nhật lạc quan (kéo thả, đánh dấu hoàn thành…) */
function useQuerySetter<T>(key: QueryKey) {
  const queryClient = useQueryClient();
  return useCallback(
    (updater: Updater<T>) => {
      queryClient.setQueryData<T>(key, (prev) => {
        if (prev === undefined) return prev;
        return typeof updater === "function" ? (updater as (p: T) => T)(prev) : updater;
      });
    },
    [queryClient, key],
  );
}

export function useCourseContent(courseId: string) {
  const key = useMemo(() => queryKeys.content.course(courseId), [courseId]);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchCourseContent(courseId, signal),
    enabled: Boolean(courseId),
  });
  const setData = useQuerySetter<CourseContentDto>(key);
  const { refetch } = query;

  /** Giữ chữ ký cũ (`setCourse(prev => …)`); trả `null` thì bỏ qua */
  const setCourse = useCallback(
    (updater: Updater<CourseContentDto | null>) =>
      setData((prev) => (typeof updater === "function" ? updater(prev) : updater) ?? prev),
    [setData],
  );
  const reload = useCallback(async () => {
    const res = await refetch();
    return res.data ?? null;
  }, [refetch]);

  const error = query.error ? (query.error as Error).message || translate("courseShell.loadCourseFailed") : "";
  return {
    course: query.data ?? null,
    setCourse,
    loading: query.isLoading,
    error,
    forbidden: isForbiddenError(query.error),
    reload,
  };
}

/** Bài tập của khóa trong cây nội dung (khóa con của `content.course`) */
export function useCourseAssignments(courseId: string | undefined) {
  const key = useMemo(() => queryKeys.content.courseAssignments(courseId ?? ""), [courseId]);
  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchCourseAssignments(courseId!),
    enabled: Boolean(courseId),
  });
  const setAssignments = useQuerySetter<AssignmentDto[]>(key);
  return {
    assignments: query.data ?? NO_ASSIGNMENTS,
    error: query.error ? (query.error as Error).message || translate("courseDetail.errLoadAssignments") : "",
    setAssignments,
    refresh: query.refetch,
  };
}

/** Đề kiểm tra của khóa trong cây nội dung (khóa con của `content.course`) */
export function useCourseQuizzes(courseId: string | undefined) {
  const key = useMemo(() => queryKeys.content.courseQuizzes(courseId ?? ""), [courseId]);
  const query = useQuery({
    queryKey: key,
    queryFn: () => fetchCourseQuizzes(courseId!),
    enabled: Boolean(courseId),
  });
  const setQuizzes = useQuerySetter<QuizDto[]>(key);
  return {
    quizzes: query.data ?? NO_QUIZZES,
    error: query.error ? (query.error as Error).message || translate("courseDetail.errLoadQuizzes") : "",
    setQuizzes,
    refresh: query.refetch,
  };
}
