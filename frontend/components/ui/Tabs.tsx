"use client";

import { useId, useRef, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "./cn";

export interface TabItem<K extends string = string> {
  key: K;
  label: ReactNode;
  /** Số đếm nhỏ cạnh nhãn (vd. số bài chưa chấm) */
  badge?: ReactNode;
  disabled?: boolean;
}

export interface TabsProps<K extends string = string> {
  items: TabItem<K>[];
  value: K;
  onChange: (key: K) => void;
  /** Nhãn cho cả nhóm tab (trình đọc màn hình) */
  label: string;
  /** Tiền tố id để nối tab ↔ vùng nội dung: `tabPanelId(idBase, key)` — mặc định tự sinh */
  idBase?: string;
  className?: string;
}

/** Id của vùng nội dung ứng với một tab — đặt cho <TabPanel> */
export function tabPanelId(idBase: string, key: string) {
  return `${idBase}-panel-${key}`;
}
function tabId(idBase: string, key: string) {
  return `${idBase}-tab-${key}`;
}

/**
 * Thanh tab theo mẫu WAI-ARIA Tabs (NC-C2): `role="tablist"`, chỉ tab đang chọn nằm trong thứ tự Tab,
 * ← → (và Home / End) chuyển tab và kích hoạt luôn (tự động kích hoạt — hợp với tab đổi nội dung nhanh).
 * Trạng thái do nơi gọi giữ (vd. đồng bộ `?tab=` trên URL).
 *
 *   const base = useId();
 *   <Tabs label="Khu khóa học" idBase={base} items={[{ key: "content", label: "Nội dung" }, …]} value={tab} onChange={setTab} />
 *   <TabPanel idBase={base} tabKey="content" active={tab === "content"}>…</TabPanel>
 */
export function Tabs<K extends string = string>({ items, value, onChange, label, idBase, className }: TabsProps<K>) {
  const autoId = useId();
  const base = idBase ?? autoId;
  const listRef = useRef<HTMLDivElement>(null);

  // Phím mũi tên đặt trên từng tab (phần tử nhận tiêu điểm), không đặt trên tablist
  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const enabled = items.filter((i) => !i.disabled);
    if (enabled.length === 0) return;
    const index = enabled.findIndex((i) => i.key === value);
    let next: TabItem<K> | undefined;
    if (e.key === "ArrowRight") next = enabled[(index + 1) % enabled.length];
    else if (e.key === "ArrowLeft") next = enabled[(index - 1 + enabled.length) % enabled.length];
    else if (e.key === "Home") next = enabled[0];
    else if (e.key === "End") next = enabled[enabled.length - 1];
    if (!next) return;
    e.preventDefault();
    onChange(next.key);
    listRef.current?.querySelector<HTMLElement>(`#${CSS.escape(tabId(base, next.key))}`)?.focus();
  };

  return (
    <div
      ref={listRef}
      role="tablist"
      aria-label={label}
      // pb-px: tab dùng -mb-px để gạch chân đè lên viền dưới; thiếu khoảng này danh sách tràn 1px theo chiều dọc
      // và trình duyệt hiện thanh cuộn dọc thừa
      className={cn("flex gap-1 overflow-x-auto overflow-y-hidden border-b border-line pb-px", className)}
    >
      {items.map((item) => {
        const selected = item.key === value;
        return (
          <button
            key={item.key}
            id={tabId(base, item.key)}
            type="button"
            role="tab"
            aria-selected={selected}
            aria-controls={tabPanelId(base, item.key)}
            tabIndex={selected ? 0 : -1}
            disabled={item.disabled}
            onClick={() => onChange(item.key)}
            onKeyDown={onKeyDown}
            className={cn(
              "-mb-px inline-flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-[14px] font-semibold transition",
              "focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-soft disabled:opacity-50",
              selected ? "border-brand text-brand" : "border-transparent text-slate-600 hover:text-slate-900",
            )}
          >
            {item.label}
            {item.badge !== undefined && item.badge !== null && (
              <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", selected ? "bg-brand-soft text-brand" : "bg-slate-100 text-slate-600")}>
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Vùng nội dung của một tab; tab không chọn → không dựng nội dung (giữ `keepMounted` nếu cần giữ trạng thái) */
export function TabPanel({
  idBase,
  tabKey,
  active,
  keepMounted = false,
  children,
  className,
}: {
  idBase: string;
  tabKey: string;
  active: boolean;
  keepMounted?: boolean;
  children: ReactNode;
  className?: string;
}) {
  if (!active && !keepMounted) return null;
  return (
    <div
      id={tabPanelId(idBase, tabKey)}
      role="tabpanel"
      aria-labelledby={tabId(idBase, tabKey)}
      hidden={!active}
      className={cn("focus-visible:outline-none", className)}
    >
      {children}
    </div>
  );
}
