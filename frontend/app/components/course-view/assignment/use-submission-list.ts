"use client";

import { useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchAssignmentSubmissions } from "@/lib/api/submission-api";
import { queryKeys } from "@/lib/query/keys";
import type { SubmissionListFilter } from "@/lib/types/submission";

/** Số học viên mỗi trang bảng bài nộp (máy chủ cho tối đa 100) */
export const SUBMISSION_PAGE_SIZE = 20;
const SEARCH_DEBOUNCE_MS = 300;

/**
 * NC-A2 / NC-C4: bảng bài nộp của giáo viên — phân trang, lọc và tìm ở máy chủ (`GET …/submissions`),
 * giữ trang cũ trên màn hình trong lúc tải trang mới (`keepPreviousData`). Ô tìm kiếm chờ 300 ms mới gọi API.
 */
export function useSubmissionList(courseId: string, assignmentId: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const [page, setPage] = useState(1);
  const [filter, setFilterState] = useState<SubmissionListFilter>("all");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");

  useEffect(() => {
    const trimmed = searchInput.trim();
    if (trimmed === search) return;
    const id = window.setTimeout(() => {
      setSearch(trimmed);
      setPage(1);
    }, SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(id);
  }, [searchInput, search]);

  const params = { page, limit: SUBMISSION_PAGE_SIZE, filter, search: search || undefined };
  const query = useQuery({
    queryKey: queryKeys.assignment.submissions(assignmentId, params),
    queryFn: ({ signal }) => fetchAssignmentSubmissions(courseId, assignmentId, params, signal),
    enabled,
    placeholderData: keepPreviousData,
  });

  return {
    query,
    page,
    setPage,
    filter,
    setFilter: (next: SubmissionListFilter) => {
      setFilterState(next);
      setPage(1);
    },
    searchInput,
    setSearchInput,
    /** Nạp lại mọi trang / bộ lọc của bảng bài nộp (sau khi chấm, đặt hạn riêng…) */
    invalidate: () => queryClient.invalidateQueries({ queryKey: queryKeys.assignment.submissions(assignmentId) }),
  };
}

export type SubmissionListState = ReturnType<typeof useSubmissionList>;
