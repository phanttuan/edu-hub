"use client";

import AdminShell from "./components/AdminShell";
import { ErrorCard } from "@/app/components/common/AreaFallbacks";

/** CS-56: lỗi trong khu quản trị chỉ thay phần nội dung, thanh bên vẫn còn */
export default function AdminAreaError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <AdminShell activeId="">
      <ErrorCard error={error} reset={reset} backHref="/admin" backLabel="Về trang tổng quan" />
    </AdminShell>
  );
}
