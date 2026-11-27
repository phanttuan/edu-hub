"use client";

import { useEffect } from "react";

const APP_NAME = "EduHub";

/**
 * Đặt tiêu đề tab trình duyệt theo nội dung đang mở (CS-56), ví dụ
 * `usePageTitle(["Bài 1: Tổng quan IPv4", "Mạng máy tính"])` → "Bài 1: Tổng quan IPv4 · Mạng máy tính | EduHub".
 * Phần tử rỗng / chưa tải xong được bỏ qua; khi rời trang, tiêu đề trả về giá trị trước đó.
 */
export function usePageTitle(parts: string | ReadonlyArray<string | null | undefined> | null | undefined): void {
  const list = (Array.isArray(parts) ? parts : [parts]).map((p) => (p ?? "").trim()).filter(Boolean);
  const title = list.length > 0 ? `${list.join(" · ")} | ${APP_NAME}` : "";

  useEffect(() => {
    if (!title) return;
    const previous = document.title;
    document.title = title;
    return () => {
      document.title = previous;
    };
  }, [title]);
}
