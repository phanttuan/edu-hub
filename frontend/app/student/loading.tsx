import { AreaLoading } from "@/app/components/common/AreaFallbacks";

/** CS-56 / NC-C1: khung chờ của nội dung — thanh bên + thanh đầu do layout giữ nguyên trong lúc trang đang tải */
export default function StudentAreaLoading() {
  return <AreaLoading area="student" />;
}
