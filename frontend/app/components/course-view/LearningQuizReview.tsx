"use client";

import QuestionContent from "@/components/content/QuestionContent";
import Link from "next/link";
import { useEffect, useState } from "react";
import { fetchQuizAttemptResult } from "@/lib/api/quiz-api";
import type { AttemptResultDto } from "@/lib/types/quiz";

export type QuizReview = { quizId: string; attempts: { id: string; number: number }[] };

export default function LearningQuizReview({ courseId, review }: { courseId: string; review: QuizReview }) {
  const [requested, setRequested] = useState(false);
  const [selected, setSelected] = useState("");
  const [retry, setRetry] = useState(0);
  const [response, setResponse] = useState<{ key: string; result?: AttemptResultDto; error?: string }>();
  // Mặc định lượt gần nhất (xem tình trạng hiện tại); lượt đầu — căn cứ của số liệu phân tích — được đánh dấu để chọn
  const attemptId = review.attempts.find(({ id }) => id === selected)?.id
    ?? review.attempts[review.attempts.length - 1]?.id;
  const key = `${courseId}/${review.quizId}/${attemptId}/${retry}`;

  useEffect(() => {
    if (!requested || !attemptId) return;
    let active = true;
    fetchQuizAttemptResult(courseId, review.quizId, attemptId)
      .then((result) => { if (active) setResponse({ key, result }); })
      .catch((error: unknown) => {
        if (active) setResponse({ key, error: error instanceof Error ? error.message : "Không tải được chi tiết lượt làm." });
      });
    return () => { active = false; };
  }, [requested, courseId, review.quizId, attemptId, key]);

  const current = response?.key === key ? response : undefined;
  const result = current?.result;
  const incorrect = result?.questions.filter((question) => !question.isCorrect);
  if (!attemptId) return null;

  return (
    <details className="mt-2 rounded-lg border border-slate-200 bg-slate-50 text-sm"
      onToggle={(event) => { if (event.currentTarget.open) setRequested(true); }}>
      <summary className="cursor-pointer px-3 py-2 font-semibold text-blue-800">Xem câu làm sai</summary>
      <div className="space-y-3 border-t border-slate-200 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="flex items-center gap-2 font-medium text-slate-700">
            Lượt đã chấm
            <select className="rounded-md border border-slate-300 bg-white px-2 py-1"
              value={attemptId} onChange={(event) => setSelected(event.target.value)}>
              {review.attempts.map(({ id, number }, index) => (
                <option key={id} value={id}>Lượt {number}{index === 0 && review.attempts.length > 1 ? " (căn cứ phân tích)" : ""}</option>
              ))}
            </select>
          </label>
          <Link className="font-medium text-blue-800 underline underline-offset-2"
            href={`/teacher/content/courses/${courseId}/quizzes/${review.quizId}/attempts/${attemptId}`}>
            Xem toàn bộ bài làm
          </Link>
        </div>
        {requested && !current && <p role="status" className="text-slate-600">Đang tải câu trả lời…</p>}
        {current?.error && <div className="space-y-1">
          <p role="alert" className="text-red-800">{current.error}</p>
          <button type="button" className="font-semibold text-blue-800 underline" onClick={() => setRetry(retry + 1)}>Thử lại</button>
        </div>}
        {result && !result.answersRevealed && <p className="text-slate-600">Chi tiết đáp án chưa hiện cho lượt này.</p>}
        {result?.answersRevealed && !incorrect?.length && <p className="text-emerald-800">Lượt này không có câu sai hoặc bỏ trống.</p>}
        {result?.answersRevealed && !!incorrect?.length && <ul aria-label="Câu sai hoặc bỏ trống" className="grid gap-2">
          {incorrect.map((question) => {
            const selectedIds = new Set(question.selectedChoiceIds);
            const correctIds = new Set(question.correctChoiceIds ?? []);
            const selectedChoices = question.snapshot.choices.filter(({ id }) => selectedIds.has(id));
            const correctChoices = question.snapshot.choices.filter(({ id }) => correctIds.has(id));
            return <li key={question.id} className="rounded-lg border border-slate-200 bg-white p-3">
              <p className="mb-1 font-semibold text-slate-950">Câu {question.orderIndex}</p>
              <QuestionContent content={question.snapshot.content} className="mb-2 text-slate-950" />
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-md bg-rose-50 p-2 text-rose-900">
                  <p className="mb-1 text-xs font-semibold">Học viên đã chọn</p>
                  {selectedChoices.length
                    ? <ul className="list-inside list-disc">{selectedChoices.map(({ id, content }) => <li key={id}>{content}</li>)}</ul>
                    : <p>Bỏ trống</p>}
                </div>
                <div className="rounded-md bg-emerald-50 p-2 text-emerald-900">
                  <p className="mb-1 text-xs font-semibold">Đáp án đúng</p>
                  {correctChoices.length
                    ? <ul className="list-inside list-disc">{correctChoices.map(({ id, content }) => <li key={id}>{content}</li>)}</ul>
                    : <p>Chưa có dữ liệu đáp án.</p>}
                </div>
              </div>
            </li>;
          })}
        </ul>}
      </div>
    </details>
  );
}
