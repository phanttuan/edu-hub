import { AreaLoading } from "@/app/components/common/AreaFallbacks";

/** CS-56: khung chờ giữ thanh bên + thanh trên trong lúc trang đang tải */
export default function StudentAreaLoading() {
  return <AreaLoading area="student" />;
}
