"use client";

import AppSidebar from "@/app/components/common/AppSidebar";

/** Thanh bên khu giáo viên — dùng chung AppSidebar (CS-57); menu khai báo ở app/components/common/app-nav.ts */
export default function TeacherSidebar(props: {
  mobileOpen: boolean;
  onClose: () => void;
  activeId?: string;
  /** Giữ để tương thích; mục đang chọn tự dò theo đường dẫn khi activeId không khớp */
  activeHref?: string;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
}) {
  const { activeHref: _activeHref, ...rest } = props;
  void _activeHref;
  return <AppSidebar area="teacher" {...rest} />;
}
