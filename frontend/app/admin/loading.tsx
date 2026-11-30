import { AreaLoading } from "@/app/components/common/AreaFallbacks";

/** CS-56 / NC-C1: khung chờ của khu quản trị — thanh bên + thanh đầu do layout giữ nguyên */
export default function AdminAreaLoading() {
  return <AreaLoading area="admin" />;
}
