"use client";

import { Suspense } from "react";
import { notFound, useParams } from "next/navigation";
import CourseDetailView from "@/app/components/course-view/CourseDetailView";

/**
 * CS-53: tab đang mở nằm trên địa chỉ trang (?tab=grades | members | learning-analysis | competency) và do
 * CourseDetailView đọc trực tiếp — trang này không còn xóa ?tab khỏi URL (tải lại vẫn giữ đúng tab).
 */
function CourseDetail() {
  const params = useParams();
  // Route [id] luôn có tham số; thiếu (URL lạ) thì báo 404 thay vì lặng lẽ mở khóa học số 1
  const courseId = typeof params?.id === "string" ? params.id : "";
  if (!courseId) notFound();

  return <CourseDetailView courseId={courseId} role="TEACHER" backHref="/teacher/content/courses" />;
}

export default function CourseDetailPage() {
  return (
    <Suspense fallback={null}>
      <CourseDetail />
    </Suspense>
  );
}
