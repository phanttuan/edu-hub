"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { fetchAssignmentSubmissions } from "@/lib/api/submission-api";
import { queryKeys } from "@/lib/query/keys";
import { absolutePosition, findNextUngraded, neighborPosition, pageScanOrder } from "@/lib/assignment-utils";
import type { SubmissionDto, TeacherSubmissionListResponse } from "@/lib/types/submission";

/** Trang chấm tải danh sách "đã nộp" 100 dòng / trang (tối đa máy chủ cho) — lớp thường nằm gọn trong một trang */
export const GRADING_PAGE_SIZE = 100;

/** Trang chứa bài đang chấm gần nhất theo bài tập — chuyển bài trước / sau không phải dò lại từ trang 1 */
const pageHints = new Map<string, number>();

const submissionsOf = (data: TeacherSubmissionListResponse | undefined): SubmissionDto[] =>
  (data?.items ?? []).flatMap((r) => (r.submission ? [r.submission] : []));

/**
 * NC-A2: điều hướng trên danh sách bài đã nộp phân trang (`filter=submitted`) của trang chấm bài:
 * tìm trang chứa bài đang xem, bài trước / sau vượt ranh giới trang, bài chưa chấm kế tiếp, danh sách ở cột phải.
 */
export function useGradingNavigation(courseId: string, assignmentId: string, submissionId: string) {
  const queryClient = useQueryClient();
  const keyOf = useCallback(
    (page: number) => queryKeys.assignment.submissions(assignmentId, { page, limit: GRADING_PAGE_SIZE, filter: "submitted" }),
    [assignmentId],
  );
  const queryFnOf = useCallback(
    (page: number) =>
      ({ signal }: { signal?: AbortSignal }) =>
        fetchAssignmentSubmissions(courseId, assignmentId, { page, limit: GRADING_PAGE_SIZE, filter: "submitted" }, signal),
    [courseId, assignmentId],
  );
  const fetchPage = useCallback(
    (page: number) => queryClient.fetchQuery({ queryKey: keyOf(page), queryFn: queryFnOf(page), staleTime: 15_000 }),
    [queryClient, keyOf, queryFnOf],
  );

  // Trang chứa bài đang chấm: thử trang gợi ý trước, không thấy thì quét các trang còn lại
  const [located, setLocated] = useState<{ submissionId: string; page: number } | null>(null);
  const [listPage, setListPage] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    const hint = pageHints.get(assignmentId) ?? 1;
    (async () => {
      const first = await fetchPage(hint);
      let page = submissionsOf(first).some((s) => s.id === submissionId) ? hint : 0;
      for (const p of page ? [] : pageScanOrder(hint, first.meta.totalPages).slice(1)) {
        if (submissionsOf(await fetchPage(p)).some((s) => s.id === submissionId)) {
          page = p;
          break;
        }
      }
      if (!active) return;
      const found = page || Math.min(hint, Math.max(1, first.meta.totalPages));
      pageHints.set(assignmentId, found);
      setLocated({ submissionId, page: found });
      setListPage(null);
    })().catch(() => active && setLocated({ submissionId, page: 1 }));
    return () => {
      active = false;
    };
  }, [assignmentId, submissionId, fetchPage]);

  const page = located?.page ?? null;
  const current = useQuery({
    queryKey: keyOf(page ?? 1),
    queryFn: queryFnOf(page ?? 1),
    enabled: page !== null,
    placeholderData: keepPreviousData,
  });
  const sidebarPage = listPage ?? page ?? 1;
  const sidebar = useQuery({
    queryKey: keyOf(sidebarPage),
    queryFn: queryFnOf(sidebarPage),
    enabled: page !== null,
    placeholderData: keepPreviousData,
  });

  const items = useMemo(() => submissionsOf(current.data), [current.data]);
  const index = items.findIndex((s) => s.id === submissionId);
  const total = current.data?.meta.total ?? 0;
  const position = page !== null && index >= 0 ? absolutePosition(page, GRADING_PAGE_SIZE, index) : -1;
  const summary = current.data?.summary;

  /** Mã bài liền trước / sau (có thể phải tải trang kề); null khi ở đầu / cuối */
  const neighborId = async (dir: -1 | 1): Promise<string | null> => {
    const target = neighborPosition(position, total, GRADING_PAGE_SIZE, dir);
    if (!target) return null;
    const list = target.page === page ? items : submissionsOf(await fetchPage(target.page));
    const hit = list[target.index];
    if (hit) pageHints.set(assignmentId, target.page);
    return hit?.id ?? null;
  };

  /** Bài chưa chấm kế tiếp sau bài vừa lưu (vòng lại đầu danh sách), bỏ qua `excludeId` */
  const nextUngradedId = async (excludeId: string): Promise<string | null> => {
    if (page === null) return null;
    const order = pageScanOrder(page, current.data?.meta.totalPages ?? 1);
    const pages: SubmissionDto[][] = [];
    for (const p of order) pages.push(p === page ? items : submissionsOf(await fetchPage(p)));
    const hit = findNextUngraded(pages, index, excludeId);
    if (hit) {
      const at = order.find((p, i) => pages[i].some((s) => s.id === hit.id));
      if (at) pageHints.set(assignmentId, at);
    }
    return hit?.id ?? null;
  };

  const currentUngraded = index >= 0 && items[index].status !== "GRADED";
  return {
    summary,
    /** Vị trí 1-based của bài đang xem / tổng số bài đã nộp (0 khi chưa xác định) */
    ordinal: position >= 0 ? position + 1 : 0,
    total,
    hasPrev: position > 0,
    hasNext: position >= 0 && position < total - 1,
    /** Còn bài chưa chấm khác (để hiện nút "Lưu & chấm bài tiếp") */
    hasOtherUngraded: (summary?.ungraded ?? 0) - (currentUngraded ? 1 : 0) > 0,
    neighborId,
    nextUngradedId,
    sidebar: {
      data: sidebar.data,
      items: submissionsOf(sidebar.data),
      page: sidebarPage,
      offset: (sidebarPage - 1) * GRADING_PAGE_SIZE,
      setPage: (p: number) => setListPage(p),
      isFetching: sidebar.isFetching,
      /** Ghi nhớ trang khi mở một bài từ danh sách cột phải */
      rememberPage: () => pageHints.set(assignmentId, sidebarPage),
    },
    /** Danh sách bài nộp đổi (chấm / bỏ chấm) → nạp lại mọi bảng bài nộp của bài tập */
    invalidate: () => queryClient.invalidateQueries({ queryKey: queryKeys.assignment.submissions(assignmentId) }),
  };
}

export type GradingNavigation = ReturnType<typeof useGradingNavigation>;
