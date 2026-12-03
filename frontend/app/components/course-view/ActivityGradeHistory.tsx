"use client";

import { useState } from "react";
import Link from "next/link";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, ClipboardList, History, Info, Loader2, Pencil } from "lucide-react";
import type { GradeCategoryType, GradeHistoryEntryDto, MyCourseGradeItemDto } from "@/lib/types/gradebook";
import { fetchGradeHistory, fetchMyCourseGrades } from "@/lib/api/gradebook-api";
import { formatScore } from "@/lib/format-number";
import { translate, useI18n } from "@/lib/i18n";
import { queryKeys } from "@/lib/query/keys";
import { GradeItemModal } from "./grades/GradeItemModal";
import { GradeModal, HistoryTimeline } from "./grades/GradeModal";
import { computeGradeWeights } from "./grades/student-grades-logic";

/**
 * Lịch sử điểm ngay tại trang bài tập / đề kiểm tra (dùng lại popup của tab Điểm số và Sổ điểm,
 * để mọi nơi hiển thị cùng một dòng thời gian).
 */

type HistoryDetail = { item: MyCourseGradeItemDto; weight: { weight: number } | null; now: number };

/** Học viên: tải điểm của mình rồi mở popup chi tiết đầu điểm ở tab Lịch sử */
function useStudentGradeHistory(courseId: string, category: GradeCategoryType, sourceId: string) {
  const client = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [detail, setDetail] = useState<HistoryDetail | null>(null);

  const open = async () => {
    setLoading(true);
    setError("");
    try {
      // Dùng chung bộ đệm với tab Điểm số (NC-C4); luôn lấy mới vì điểm có thể vừa được sửa
      const data = await client.fetchQuery({
        queryKey: queryKeys.gradebook.mineByCourse(courseId),
        queryFn: ({ signal }) => fetchMyCourseGrades(courseId, signal),
        staleTime: 0,
      });
      const item = data.items.find((i) => i.category === category && i.sourceId === sourceId);
      if (!item) throw new Error(translate("gradeHistory.itemNotFound"));
      setDetail({ item, weight: computeGradeWeights(data).map.get(item.id) ?? null, now: Date.now() });
    } catch (err) {
      setError(err instanceof Error ? err.message : translate("gradeHistory.loadFailed"));
    } finally {
      setLoading(false);
    }
  };

  const modal = detail && (
    <GradeItemModal item={detail.item} initialTab="history" weight={detail.weight} now={detail.now} onClose={() => setDetail(null)} />
  );
  return { open, loading, error, modal };
}

/** Học viên: nút nhỏ "Lịch sử điểm" đặt cạnh điểm của mình */
export function StudentGradeHistoryButton({
  courseId,
  category,
  sourceId,
}: {
  courseId: string;
  category: GradeCategoryType;
  sourceId: string;
}) {
  const { t } = useI18n();
  const { open, loading, error, modal } = useStudentGradeHistory(courseId, category, sourceId);
  return (
    <>
      <button
        type="button"
        onClick={() => void open()}
        disabled={loading}
        className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[12.5px] font-semibold text-brand transition hover:bg-brand-soft disabled:opacity-60"
      >
        {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <History className="h-3.5 w-3.5" aria-hidden />}
        {t("gradeHistory.viewHistoryBtn")}
      </button>
      {error && <span role="alert" className="ml-1 text-[12px] text-danger">{error}</span>}
      {modal}
    </>
  );
}

/**
 * Học viên — điểm ghi sổ của đề đã được giáo viên điều chỉnh:
 * giải thích vì sao khác điểm các lượt làm + mở lịch sử điểm ngay tại trang đề.
 */
export function StudentAdjustedGradeNotice({
  courseId,
  quizId,
  gradeScore,
  maxScore,
}: {
  courseId: string;
  quizId: string;
  gradeScore: string;
  maxScore: string;
}) {
  const { t } = useI18n();
  const { open, loading, error, modal } = useStudentGradeHistory(courseId, "QUIZ", quizId);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-[13px] text-amber-900">
        <Info className="h-4 w-4 shrink-0 text-amber-600" aria-hidden />
        <p className="min-w-0 flex-1">
          {t("gradeHistory.adjustedNotice", { score: formatScore(gradeScore), max: formatScore(maxScore) })}
          {error && <span role="alert" className="ml-1 text-danger">{error}</span>}
        </p>
        <button
          type="button"
          onClick={() => void open()}
          disabled={loading}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-[12.5px] font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden /> : <History className="h-3.5 w-3.5" aria-hidden />}
          {t("gradeHistory.viewHistoryBtn")}
        </button>
      </div>
      {modal}
    </>
  );
}

/**
 * Giáo viên — lịch sử điểm sổ của một học viên ngay tại trang bài tập / đề kiểm tra (chỉ xem);
 * muốn sửa tiếp thì sang Sổ điểm hoặc trang chấm bài.
 */
export function TeacherGradeHistoryModal({
  courseId,
  gradeItemId,
  category,
  student,
  activityTitle,
  editHref,
  editLabel,
  onClose,
}: {
  courseId: string;
  gradeItemId: string;
  category: GradeCategoryType;
  student: { id: string; fullName: string };
  activityTitle: string;
  /** Bỏ trống khi đang đứng ở chính nơi sửa điểm (vd. trang chấm bài) */
  editHref?: string;
  editLabel?: string;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const historyQuery = useQuery({
    queryKey: queryKeys.gradebook.history(courseId, gradeItemId, student.id),
    queryFn: ({ signal }) => fetchGradeHistory(courseId, gradeItemId, student.id, signal),
    staleTime: 0,
  });
  const entries: GradeHistoryEntryDto[] | null = historyQuery.data?.history ?? null;
  const error = historyQuery.error ? historyQuery.error.message || t("gradeHistory.loadFailed") : "";

  const isQuiz = category === "QUIZ";
  return (
    <GradeModal
      icon={isQuiz ? CheckSquare : ClipboardList}
      iconCls={isQuiz ? "bg-violet-50 text-violet-600" : "bg-pink-50 text-pink-600"}
      title={t("gradeHistory.modalTitle", { name: student.fullName })}
      subtitle={activityTitle}
      onClose={onClose}
      footer={
        editHref && (
          <Link
            href={editHref}
            className="mr-auto inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-semibold text-brand transition hover:bg-brand-soft"
          >
            <Pencil className="h-4 w-4" aria-hidden /> {editLabel ?? t("gradeHistory.editInGradebook")}
          </Link>
        )
      }
    >
      {error ? (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-[13px] font-medium text-danger">{error}</p>
      ) : entries === null ? (
        <p className="flex items-center justify-center gap-2 py-6 text-[13px] text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin text-brand" aria-hidden /> {t("gradeHistory.loading")}
        </p>
      ) : (
        <HistoryTimeline entries={entries} />
      )}
    </GradeModal>
  );
}
