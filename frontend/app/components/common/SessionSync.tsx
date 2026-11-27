"use client";

import { useEffect } from "react";
import { installSessionSync } from "@/lib/auth/session-sync";

/** Gắn bộ đồng bộ đăng xuất giữa các tab (CS-57) — đặt một lần trong layout gốc */
export default function SessionSync() {
  useEffect(() => installSessionSync(), []);
  return null;
}
