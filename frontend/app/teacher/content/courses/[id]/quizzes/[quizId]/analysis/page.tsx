"use client";

import { useParams } from "next/navigation";
import QuizAnalysisView from "@/app/components/course-view/QuizAnalysisView";

/** Phân tích đề kiểm tra: độ khó, độ phân biệt, phương án nhiễu (CH-160); độ tin cậy, phân bố điểm, tương quan điểm–câu (NC-B18) */
export default function TeacherQuizAnalysisPage() {
  const params = useParams();
  return <QuizAnalysisView courseId={String(params.id)} quizId={String(params.quizId)} />;
}
