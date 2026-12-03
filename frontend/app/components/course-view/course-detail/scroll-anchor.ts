/**
 * Neo vị trí cuộn khi bố cục đổi chiều cao (vd. bật / tắt "Chỉnh sửa" thêm nút "Thêm nội dung", khối mục tiêu
 * vào mỗi chủ đề): ghi lại một phần tử đang hiển thị gần đầu màn hình và vị trí của nó, sau khi React cập nhật
 * DOM thì cuộn bù đúng độ lệch → nội dung người dùng đang nhìn đứng yên, không bị "giật" đi vài trăm pixel.
 */
export interface ScrollAnchor {
  node: Element;
  top: number;
}

/** Bỏ qua phần tử dính / cố định (thanh trên, nút mở mục lục) — chúng không di chuyển theo nội dung */
function isPinned(el: Element): boolean {
  for (let cur: Element | null = el; cur && cur !== document.body; cur = cur.parentElement) {
    const position = getComputedStyle(cur).position;
    if (position === "fixed" || position === "sticky") return true;
  }
  return false;
}

export function captureScrollAnchor(): ScrollAnchor | null {
  if (typeof window === "undefined") return null;
  const x = Math.round(document.documentElement.clientWidth / 2);
  // Mắt người dùng thường ở khoảng 40% chiều cao màn hình: dò từ đó lan dần lên / xuống, lấy phần tử nội dung gần nhất
  const center = Math.round(window.innerHeight * 0.4);
  for (let step = 0; step < 12; step++) {
    const y = center + (step % 2 === 0 ? 1 : -1) * Math.ceil(step / 2) * 40;
    if (y < 80 || y > window.innerHeight - 20) continue;
    const el = document.elementFromPoint(x, y);
    if (!el || el === document.body || el === document.documentElement || isPinned(el)) continue;
    const rect = el.getBoundingClientRect();
    if (rect.height === 0) continue;
    return { node: el, top: rect.top };
  }
  return null;
}

/** Gọi trong `useLayoutEffect` sau khi DOM đã đổi: cuộn bù để phần tử neo trở về đúng chỗ cũ */
export function restoreScrollAnchor(anchor: ScrollAnchor | null): void {
  if (!anchor || !anchor.node.isConnected) return;
  const delta = anchor.node.getBoundingClientRect().top - anchor.top;
  if (Math.abs(delta) > 1) window.scrollBy({ top: delta, behavior: "instant" as ScrollBehavior });
}
