"use client";

import { useCallback, useEffect, useRef } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchCourseGradebook } from "@/lib/api/gradebook-api";
import { queryKeys } from "@/lib/query/keys";
import type { GradebookMatrixResponse, UpdateGradeResponse } from "@/lib/types/gradebook";

/** Gộp nhiều lần lưu nhanh liên tiếp thành một lần tải lại sổ điểm (điểm trung bình / tổng kết do máy chủ tính) */
const REFRESH_DEBOUNCE_MS = 900;

/**
 * Dữ liệu Sổ điểm giáo viên qua TanStack Query (NC-C4). Luôn lấy lại khi mở tab (`staleTime: 0`) vì điểm có thể vừa
 * đổi ở trang chấm bài / đề kiểm tra; dữ liệu cũ vẫn hiện ngay trong lúc tải.
 */
export function useGradebook(courseId: string) {
  const client = useQueryClient();
  const key = queryKeys.gradebook.byCourse(courseId);
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => fetchCourseGradebook(courseId, signal),
    staleTime: 0,
  });

  const refresh = useCallback(
    () => client.invalidateQueries({ queryKey: queryKeys.gradebook.byCourse(courseId) }),
    [client, courseId],
  );

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const scheduleRefresh = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      void refresh();
    }, REFRESH_DEBOUNCE_MS);
  }, [refresh]);

  /** Ghi ngay điểm vừa lưu vào ô (trước khi tải lại) để lưới không nhấp nháy giá trị cũ */
  const patchCell = useCallback(
    (saved: UpdateGradeResponse) => {
      client.setQueryData<GradebookMatrixResponse>(queryKeys.gradebook.byCourse(courseId), (old) => {
        if (!old) return old;
        return {
          ...old,
          rows: old.rows.map((r) =>
            r.student.id !== saved.studentId
              ? r
              : {
                  ...r,
                  grades: {
                    ...r.grades,
                    [saved.gradeItemId]: {
                      score: saved.score,
                      scoreOn10: saved.scoreOn10,
                      gradingMethod: saved.gradingMethod,
                      gradedAt: saved.gradedAt,
                    },
                  },
                  missingItemIds: r.missingItemIds.filter((id) => id !== saved.gradeItemId),
                },
          ),
        };
      });
    },
    [client, courseId],
  );

  return { ...query, refresh, scheduleRefresh, patchCell };
}
