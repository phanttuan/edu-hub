"use client";

import { Suspense, useEffect } from "react";
import { useParams, usePathname, useRouter, useSearchParams } from "next/navigation";
import CourseDetailView from "@/app/components/course-view/CourseDetailView";

function TeacherCourseDetail() {
  const params = useParams();
  const search = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const courseId = String(params?.id || "1");
  // ?tab=grades: mở thẳng Sổ điểm (vd. từ nút "Sửa trong Sổ điểm" ở trang đề kiểm tra)
  const tabParam = search.get("tab");
  const initialTab = tabParam === "grades" ? "grades" : "course";

  // Áp dụng xong thì xóa ?tab khỏi URL: tải lại trang không bị kéo về tab cũ,
  // và lần bấm link ?tab=grades kế tiếp vẫn chuyển được tab
  useEffect(() => {
    if (tabParam) router.replace(pathname, { scroll: false });
  }, [tabParam, router, pathname]);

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
