"use client";

import { AreaError } from "@/app/components/common/AreaFallbacks";

/** CS-56: lỗi trong khu học viên chỉ thay phần nội dung, thanh bên vẫn còn */
export default function StudentAreaError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <AreaError area="student" error={error} reset={reset} />;
}
