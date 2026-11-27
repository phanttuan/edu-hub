import Link from "next/link";
import { Eye } from "lucide-react";

/**
 * Băng "Chế độ chỉ xem" (CS-55): quản trị viên mở khu giáo viên / học viên chỉ để xem — mọi thao tác ghi bị
 * máy chủ chặn (403). Báo trước để không ai mất công nhập rồi mới biết.
 */
export default function ReadOnlyBanner({ areaLabel }: { areaLabel: string }) {
  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-[13px] text-amber-900"
    >
      <span className="inline-flex items-center gap-1.5 font-semibold">
        <Eye className="h-4 w-4" aria-hidden />
        Chế độ chỉ xem
      </span>
      <span>
        Bạn đang xem {areaLabel} bằng tài khoản quản trị viên; các thao tác thay đổi dữ liệu sẽ bị từ chối.
      </span>
      <Link href="/admin" className="font-semibold text-amber-900 underline underline-offset-2 hover:text-amber-950">
        Về trang quản trị
      </Link>
    </div>
  );
}
