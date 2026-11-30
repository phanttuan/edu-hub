"use client";

import { CourseAreaError } from "@/app/components/common/AreaFallbacks";

/** CS-56: lỗi bên trong khóa học — giữ thanh trên và lối về trang khóa học / danh sách khóa học */
export default function TeacherCourseError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <CourseAreaError area="teacher" error={error} reset={reset} />;
}
