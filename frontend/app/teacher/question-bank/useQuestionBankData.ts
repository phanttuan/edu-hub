"use client";

import { useCallback, useEffect, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  fetchAiQuestionDrafts,
  fetchQuestionBankPage,
  fetchQuestionObjectives,
  fetchQuestionSets,
} from "@/lib/api/quiz-api";
import { queryKeys } from "@/lib/query/keys";
import { BANK_PAGE_SIZE, bankFiltersFor, type FilterKey } from "./question-bank-utils";
import type { QuestionTypeKey } from "@/lib/types/quiz";

/** Trì hoãn giá trị (ô tìm kiếm) — tránh gọi API mỗi lần gõ phím */
function useDebounced<T>(value: T, ms: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), ms);
    return () => window.clearTimeout(timer);
  }, [value, ms]);
  return debounced;
}

/**
 * Dữ liệu trang ngân hàng câu hỏi (NC-C4): bộ câu hỏi, số đếm thanh bên, một trang câu hỏi, câu AI chờ duyệt,
 * mục tiêu học tập — đều qua TanStack Query. `refresh()` xóa đệm cả nhóm sau mỗi thao tác ghi.
 */
export function useQuestionBankData(params: {
  selectedKey: FilterKey;
  search: string;
  typeFilter: "ALL" | QuestionTypeKey;
  page: number;
}) {
  const client = useQueryClient();
  const search = useDebounced(params.search.trim(), 250);
  const reviewing = params.selectedKey === "ai-pending";

  const sets = useQuery({
    queryKey: queryKeys.quiz.bankSets(),
    queryFn: () => fetchQuestionSets(),
  });

  // Số câu "chưa phân bộ" và "đã ẩn": chỉ cần `meta.total` → xin trang 1 dòng
  const counts = useQuery({
    queryKey: queryKeys.quiz.bankCounts(),
    queryFn: async ({ signal }) => {
      const [unfiled, hidden] = await Promise.all([
        fetchQuestionBankPage(undefined, undefined, { unfiled: true }, 1, 1, signal),
        fetchQuestionBankPage(undefined, undefined, { status: "HIDDEN" }, 1, 1, signal),
      ]);
      return { unfiled: unfiled.meta.total, hidden: hidden.meta.total };
    },
  });

  const listParams = {
    key: params.selectedKey,
    search,
    type: params.typeFilter,
    page: params.page,
    limit: BANK_PAGE_SIZE,
  };
  const list = useQuery({
    queryKey: queryKeys.quiz.bank(listParams),
    queryFn: ({ signal }) =>
      fetchQuestionBankPage(
        search,
        params.typeFilter === "ALL" ? undefined : params.typeFilter,
        bankFiltersFor(params.selectedKey),
        params.page,
        BANK_PAGE_SIZE,
        signal,
      ),
    enabled: !reviewing,
    placeholderData: keepPreviousData,
  });

  const drafts = useQuery({
    queryKey: queryKeys.quiz.aiDrafts("PENDING"),
    queryFn: () => fetchAiQuestionDrafts("PENDING"),
  });

  const objectives = useQuery({
    queryKey: queryKeys.quiz.bankObjectives(),
    queryFn: () => fetchQuestionObjectives(),
    staleTime: 5 * 60_000,
  });

  /** Sau khi tạo / sửa / ẩn / khôi phục câu hỏi hoặc bộ câu hỏi */
  const refresh = useCallback(async () => {
    await Promise.all([
      client.invalidateQueries({ queryKey: queryKeys.quiz.bankSets() }),
      client.invalidateQueries({ queryKey: queryKeys.quiz.bankCounts() }),
      client.invalidateQueries({ queryKey: queryKeys.quiz.bank().slice(0, 2) }),
    ]);
  }, [client]);

  const refreshDrafts = useCallback(
    () => client.invalidateQueries({ queryKey: queryKeys.quiz.aiDrafts("PENDING") }),
    [client],
  );

  /** Gỡ ngay một câu nháp đã duyệt khỏi danh sách (không chờ tải lại) */
  const removeDraft = useCallback(
    (draftId: string) =>
      client.setQueryData(queryKeys.quiz.aiDrafts("PENDING"), (prev: Awaited<ReturnType<typeof fetchAiQuestionDrafts>> | undefined) =>
        prev?.filter((d) => d.id !== draftId),
      ),
    [client],
  );

  return { sets, counts, list, drafts, objectives, refresh, refreshDrafts, removeDraft, debouncedSearch: search };
}
