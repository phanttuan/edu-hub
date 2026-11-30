"use client";

import { AreaError } from "@/app/components/common/AreaFallbacks";

/** CS-56 / NC-C1: lỗi trong khu quản trị chỉ thay phần nội dung, khung (thanh bên, thanh đầu) vẫn giữ */
export default function AdminAreaError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <AreaError area="admin" error={error} reset={reset} />;
}
