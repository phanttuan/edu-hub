"use client";

import { useEffect, useState } from "react";
import { fetchUserProfile } from "@/lib/api/user-api";

/**
 * Họ tên người đang đăng nhập để hiển thị (lời chào trang tổng quan):
 * lấy ngay từ thông tin đã lưu lúc đăng nhập, rồi cập nhật theo /users/me (đã được http-client đệm nên
 * không sinh thêm request khi shell cũng gọi), và theo sự kiện "user-profile-updated" khi vừa sửa hồ sơ.
 * Trả về chuỗi rỗng cho tới khi biết tên — không bao giờ hiện một tên mẫu.
 */
export function useDisplayName(): string {
  const [name, setName] = useState("");

  useEffect(() => {
    let active = true;
    queueMicrotask(() => {
      try {
        const raw = localStorage.getItem("user");
        const stored = raw ? (JSON.parse(raw) as { fullName?: string }) : null;
        if (active && stored?.fullName) setName(stored.fullName);
      } catch {
        // localStorage bị chặn / dữ liệu hỏng → chờ /users/me
      }
    });

    fetchUserProfile()
      .then((profile) => {
        if (active && profile?.fullName) setName(profile.fullName);
      })
      .catch(() => undefined);

    const onUpdated = (e: Event) => {
      const detail = (e as CustomEvent<{ fullName?: string }>).detail;
      if (detail?.fullName) setName(detail.fullName);
    };
    window.addEventListener("user-profile-updated", onUpdated);
    return () => {
      active = false;
      window.removeEventListener("user-profile-updated", onUpdated);
    };
  }, []);

  return name;
}
