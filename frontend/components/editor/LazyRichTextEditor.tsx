"use client";

import { lazy, Suspense } from "react";
import { Loader2 } from "lucide-react";
import type { RichTextEditorProps } from "./RichTextEditor";

/**
 * Trình soạn thảo TipTap tải khi cần (NC-C10): bộ TipTap + ProseMirror nặng hàng trăm kB, trước đây nằm trong gói JS
 * tải lần đầu của mọi trang có ô soạn thảo (kể cả trang khóa học chỉ để soạn thông báo). Khung chờ dùng đúng
 * `minHeight` của ô soạn thảo → không nhảy bố cục khi tải xong.
 */
const RichTextEditorImpl = lazy(() => import("./RichTextEditor"));

export default function LazyRichTextEditor(props: RichTextEditorProps) {
  return (
    <Suspense
      fallback={
        <div
          className="grid place-items-center rounded-xl border border-slate-300 bg-white"
          style={{ minHeight: props.minHeight ?? 320 }}
        >
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" aria-hidden />
        </div>
      }
    >
      <RichTextEditorImpl {...props} />
    </Suspense>
  );
}

export type { RichTextEditorProps };
