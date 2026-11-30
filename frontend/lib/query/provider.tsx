"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { getQueryClient } from "./client";

/**
 * Gắn QueryClient dùng chung vào cây React (đặt một lần trong `app/layout.tsx`).
 * Dùng `getQueryClient()` (không `useState(new QueryClient())`) để http-client và mã ngoài React cùng một bộ đệm.
 */
export function QueryProvider({ children }: { children: React.ReactNode }) {
  return <QueryClientProvider client={getQueryClient()}>{children}</QueryClientProvider>;
}
