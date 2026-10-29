"use client";

import { Suspense } from "react";
import { useParams, useSearchParams } from "next/navigation";
import CourseDetailView from "@/app/components/course-view/CourseDetailView";

function TeacherCourseDetail() {
  const params = useParams();
  const search = useSearchParams();
  const courseId = String(params?.id || "1");
  // ?tab=grades: mở thẳng Sổ điểm (vd. từ nút "Sửa trong Sổ điểm" ở trang đề kiểm tra)
  const initialTab = search.get("tab") === "grades" ? "grades" : "course";

  return (
    <CourseDetailView
      courseId={courseId}
      role="TEACHER"
      backHref="/teacher/content/courses"
      initialTab={initialTab}
    />
  );
}

export default function TeacherCourseDetailPage() {
  return (
    <Suspense fallback={null}>
      <TeacherCourseDetail />
    </Suspense>
  );
}
