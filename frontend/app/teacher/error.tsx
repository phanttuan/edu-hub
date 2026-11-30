"use client";

import { AreaError } from "@/app/components/common/AreaFallbacks";

/** CS-56: lỗi trong khu giáo viên chỉ thay phần nội dung, thanh bên vẫn còn */
export default function TeacherAreaError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <AreaError area="teacher" error={error} reset={reset} />;
}
