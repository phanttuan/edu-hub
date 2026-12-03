import type { PageMeta, PageQuery } from "./types/pagination";

/** Giới hạn của backend (PaginationQueryDto): trang từ 1, tối đa 100 dòng / trang */
export const MAX_PAGE_LIMIT = 100;
export const DEFAULT_PAGE_LIMIT = 20;

/** Phần tử của dãy nút phân trang: số trang, hoặc dấu "…" (khóa khác nhau để làm `key` React) */
export type PageWindowItem = number | "gap-start" | "gap-end";

/**
 * Dãy trang cần hiện quanh trang hiện tại, luôn giữ trang đầu và trang cuối:
 *   pageWindow(1, 3)   → [1, 2, 3]
 *   pageWindow(6, 12)  → [1, "gap-start", 5, 6, 7, "gap-end", 12]
 * `siblings` = số trang mỗi bên trang hiện tại.
 */
export function pageWindow(page: number, totalPages: number, siblings = 1): PageWindowItem[] {
  const total = Math.max(0, Math.floor(totalPages));
  if (total === 0) return [];
  const current = Math.min(Math.max(1, Math.floor(page)), total);
  // Đủ ít trang để hiện hết: đầu + cuối + hiện tại + 2*siblings + 2 dấu "…"
  if (total <= siblings * 2 + 5) return Array.from({ length: total }, (_, i) => i + 1);

  const start = Math.max(2, current - siblings);
  const end = Math.min(total - 1, current + siblings);
  const items: PageWindowItem[] = [1];
  // Khoảng trống chỉ 1 trang thì hiện luôn số trang đó thay vì "…"
  if (start === 3) items.push(2);
  else if (start > 3) items.push("gap-start");
  for (let p = start; p <= end; p++) items.push(p);
  if (end === total - 2) items.push(total - 1);
  else if (end < total - 2) items.push("gap-end");
  items.push(total);
  return items;
}

/** Thứ tự dòng đầu / cuối đang xem (đánh số từ 1) — `{ from: 0, to: 0 }` khi không có dòng nào */
export function pageRange(meta: Pick<PageMeta, "page" | "limit" | "total">): { from: number; to: number } {
  if (meta.total <= 0) return { from: 0, to: 0 };
  const from = (meta.page - 1) * meta.limit + 1;
  return { from: Math.min(from, meta.total), to: Math.min(meta.page * meta.limit, meta.total) };
}

/**
 * Chuẩn hóa tham số phân trang trước khi gửi lên máy chủ (trang ≥ 1, 1 ≤ limit ≤ 100) và
 * dựng chuỗi truy vấn: `toPageSearchParams({ page: 2 }, { status: "GRADED" })` → `page=2&limit=20&status=GRADED`.
 * Giá trị rỗng / undefined trong `extra` bị bỏ qua.
 */
export function toPageSearchParams(query: PageQuery = {}, extra: Record<string, string | number | boolean | null | undefined> = {}): URLSearchParams {
  const page = Math.max(1, Math.floor(Number(query.page) || 1));
  const limit = Math.min(MAX_PAGE_LIMIT, Math.max(1, Math.floor(Number(query.limit) || DEFAULT_PAGE_LIMIT)));
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  for (const [key, value] of Object.entries(extra)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  return params;
}
