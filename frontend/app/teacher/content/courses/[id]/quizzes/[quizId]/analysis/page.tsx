"use client";

import { useParams } from "next/navigation";
import QuizAnalysisView from "@/app/components/course-view/QuizAnalysisView";

/** Phân tích đề kiểm tra: độ khó, độ phân biệt, phương án nhiễu của từng câu (CH-160) */
export default function TeacherQuizAnalysisPage() {
  const params = useParams();
  return <QuizAnalysisView courseId={String(params.id)} quizId={String(params.quizId)} />;
}
