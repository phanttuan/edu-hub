/**
 * Làm sạch HTML bảng tính do `XLSX.utils.sheet_to_html` sinh ra trước khi đưa vào `dangerouslySetInnerHTML`.
 *
 * Tệp Excel là dữ liệu do người dùng tải lên (bài nộp của sinh viên, tài liệu của giáo viên) và thư viện
 * xlsx KHÔNG lọc nội dung: liên kết trong ô giữ nguyên scheme (`javascript:...`) và phần "rich text" của ô
 * (`cell.h`) được chèn thẳng vào HTML. Mở xem trước một tệp như vậy sẽ chạy script trong phiên đăng nhập
 * của người xem (giáo viên đang chấm bài) → XSS lưu trữ.
 *
 * Cách làm: phân tích bằng DOMParser (tài liệu "trơ": không chạy script, không tải ảnh), chỉ giữ các thẻ
 * dựng bảng và định dạng chữ cơ bản, bỏ mọi thuộc tính trừ colspan / rowspan và `href` http(s) / mailto.
 */

/** Thẻ được giữ lại (cấu trúc bảng + định dạng chữ cơ bản) */
const ALLOWED_TAGS = new Set([
  "TABLE", "THEAD", "TBODY", "TFOOT", "TR", "TD", "TH", "COLGROUP", "COL", "CAPTION",
  "SPAN", "B", "I", "U", "S", "STRONG", "EM", "SUB", "SUP", "BR", "A",
]);

/** Thẻ bị gỡ cả nội dung bên trong (không chuyển thành chữ) */
const DROPPED_WITH_CONTENT = new Set([
  "SCRIPT", "STYLE", "IFRAME", "OBJECT", "EMBED", "SVG", "MATH", "TEMPLATE", "NOSCRIPT", "LINK", "META", "BASE", "FORM",
]);

const SAFE_HREF = /^(https?:|mailto:)/i;
const SPAN_VALUE = /^\d{1,4}$/;

function cleanChildren(parent: Element, doc: Document) {
  for (const child of Array.from(parent.children)) {
    const tag = child.tagName.toUpperCase();
    if (!ALLOWED_TAGS.has(tag)) {
      if (DROPPED_WITH_CONTENT.has(tag)) child.remove();
      else child.replaceWith(doc.createTextNode(child.textContent ?? ""));
      continue;
    }

    for (const attr of Array.from(child.attributes)) {
      const name = attr.name.toLowerCase();
      const keep =
        ((name === "colspan" || name === "rowspan") && SPAN_VALUE.test(attr.value)) ||
        (tag === "A" && name === "href" && SAFE_HREF.test(attr.value.trim()));
      if (!keep) child.removeAttribute(attr.name);
    }
    if (tag === "A") {
      child.setAttribute("target", "_blank");
      child.setAttribute("rel", "noopener noreferrer nofollow");
    }
    cleanChildren(child, doc);
  }
}

export function sanitizeSheetHtml(html: string): string {
  // Chỉ chạy ở trình duyệt (component xem trước là client component); không có DOMParser → không hiển thị gì
  if (!html || typeof DOMParser === "undefined") return "";
  const doc = new DOMParser().parseFromString(html, "text/html");
  cleanChildren(doc.body, doc);
  return doc.body.innerHTML;
}
