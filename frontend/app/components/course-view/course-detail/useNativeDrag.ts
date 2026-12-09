"use client";

import { useCallback, useEffect, useRef } from "react";

export interface NativeDragHandlers {
  onDragStart?: (e: DragEvent) => void;
  onDragOver?: (e: DragEvent) => void;
  onDrop?: (e: DragEvent) => void;
}

/**
 * Gắn kéo thả chuột (HTML5 drag & drop) vào một khối nội dung qua ref, thay cho `onDragStart`/`onDrop` trên `<div>`.
 * Kéo thả bằng chuột chỉ là cách thao tác nhanh; người dùng bàn phím / trình đọc màn hình sắp xếp bằng nút tay nắm
 * (`useKeyboardReorder`) và mục "Lên / Xuống" trong menu — nên khối chứa không cần giả làm phần tử tương tác (NC-C8).
 * Trình xử lý luôn là bản mới nhất (không phải gắn lại listener mỗi lần render).
 */
export function useNativeDrag<T extends HTMLElement>(handlers: NativeDragHandlers, enabled = true) {
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  return useCallback(
    (node: T | null) => {
      if (!node || !enabled) return;
      const onDragStart = (e: DragEvent) => latest.current.onDragStart?.(e);
      const onDragOver = (e: DragEvent) => latest.current.onDragOver?.(e);
      const onDrop = (e: DragEvent) => latest.current.onDrop?.(e);
      node.addEventListener("dragstart", onDragStart);
      node.addEventListener("dragover", onDragOver);
      node.addEventListener("drop", onDrop);
      return () => {
        node.removeEventListener("dragstart", onDragStart);
        node.removeEventListener("dragover", onDragOver);
        node.removeEventListener("drop", onDrop);
      };
    },
    [enabled],
  );
}
