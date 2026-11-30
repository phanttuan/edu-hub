"use client";

import { useCallback, useId, useState, type KeyboardEvent } from "react";
import { translate } from "./i18n";

/**
 * NC-C8: sắp xếp lại danh sách bằng bàn phím — bổ sung cho kéo thả bằng chuột (HTML5 drag & drop) hiện có:
 *   Space nhấc mục đang chọn → ↑ ↓ (hoặc ← →) di chuyển → Enter / Space thả → Esc hủy, trả về chỗ cũ.
 * Mỗi bước được đọc qua vùng `aria-live` để người dùng trình đọc màn hình biết vị trí hiện tại.
 *
 *   const reorder = useKeyboardReorder({ items: modules, getId: (m) => m.id, getLabel: (m) => m.title,
 *                                        onReorder: (from, to) => moveModule(from, to) });
 *   <p id={reorder.instructionsId} className="sr-only">{reorder.instructions}</p>
 *   <div aria-live="assertive" className="sr-only">{reorder.announcement}</div>
 *   {reorder.preview(modules).map((m, i) => <li key={m.id} {...reorder.itemProps(m, i)}>…</li>)}
 */

/** Chuyển phần tử ở `from` sang vị trí `to` (không đổi mảng gốc); chỉ số ngoài phạm vi được kẹp lại */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = list.slice();
  if (from < 0 || from >= next.length) return next;
  const target = Math.min(Math.max(0, to), next.length - 1);
  const [item] = next.splice(from, 1);
  next.splice(target, 0, item);
  return next;
}

export interface KeyboardReorderOptions<T> {
  items: readonly T[];
  getId: (item: T) => string;
  getLabel: (item: T) => string;
  /** Gọi khi thả ở vị trí khác vị trí ban đầu (chỉ số theo danh sách gốc) */
  onReorder: (from: number, to: number) => void;
  /** Tắt (vd. đang tìm kiếm, không có quyền sửa) */
  disabled?: boolean;
}

interface Lifted {
  id: string;
  from: number;
  current: number;
}

export function useKeyboardReorder<T>({ items, getId, getLabel, onReorder, disabled = false }: KeyboardReorderOptions<T>) {
  const instructionsId = useId();
  const [lifted, setLifted] = useState<Lifted | null>(null);
  const [announcement, setAnnouncement] = useState("");

  const total = items.length;
  const labelOf = useCallback(
    (id: string) => {
      const item = items.find((i) => getId(i) === id);
      return item ? getLabel(item) : "";
    },
    [items, getId, getLabel],
  );

  /** Danh sách để vẽ: khi đang nhấc, mục được nhấc nằm ở vị trí tạm thời */
  const preview = useCallback(
    (list: readonly T[]): T[] => (lifted ? moveItem(list, lifted.from, lifted.current) : list.slice()),
    [lifted],
  );

  const onKeyDown = useCallback(
    (item: T, index: number, e: KeyboardEvent<HTMLElement>) => {
      if (disabled || e.target !== e.currentTarget) return;
      const id = getId(item);
      const label = getLabel(item);
      if (!lifted) {
        if (e.key !== " " && e.key !== "Spacebar") return;
        e.preventDefault();
        setLifted({ id, from: index, current: index });
        setAnnouncement(translate("ui.reorder.lifted", { item: label, position: index + 1, total }));
        return;
      }
      if (lifted.id !== id) return;
      const step = e.key === "ArrowUp" || e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : 0;
      if (step !== 0) {
        e.preventDefault();
        const current = Math.min(Math.max(0, lifted.current + step), total - 1);
        setLifted({ ...lifted, current });
        setAnnouncement(translate("ui.reorder.moved", { item: label, position: current + 1, total }));
        return;
      }
      if (e.key === "Enter" || e.key === " " || e.key === "Spacebar") {
        e.preventDefault();
        setLifted(null);
        setAnnouncement(translate("ui.reorder.dropped", { item: label, position: lifted.current + 1, total }));
        if (lifted.current !== lifted.from) onReorder(lifted.from, lifted.current);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        setLifted(null);
        setAnnouncement(translate("ui.reorder.cancelled", { item: labelOf(id), position: lifted.from + 1 }));
      }
    },
    [disabled, getId, getLabel, labelOf, lifted, onReorder, total],
  );

  /** Thuộc tính gắn lên phần tử của từng mục (dùng chỉ số trong danh sách đang vẽ — kết quả của `preview`) */
  const itemProps = useCallback(
    (item: T, index: number) => ({
      tabIndex: disabled ? undefined : 0,
      "aria-roledescription": translate("ui.reorder.roleDescription"),
      "aria-describedby": disabled ? undefined : instructionsId,
      "aria-pressed": lifted ? lifted.id === getId(item) : undefined,
      "data-lifted": lifted?.id === getId(item) ? "true" : undefined,
      onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
        // Khi đang nhấc, chỉ số trong danh sách gốc là `from`; các mục khác không phản hồi
        const sourceIndex = lifted && lifted.id === getId(item) ? lifted.from : index;
        onKeyDown(item, sourceIndex, e);
      },
    }),
    [disabled, getId, instructionsId, lifted, onKeyDown],
  );

  return {
    itemProps,
    preview,
    /** Đang nhấc mục nào (id) */
    liftedId: lifted?.id ?? null,
    announcement,
    instructionsId,
    instructions: translate("ui.reorder.instructions"),
  };
}
