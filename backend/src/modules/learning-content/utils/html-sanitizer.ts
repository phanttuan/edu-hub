import sanitizeHtml from 'sanitize-html';

/**
 * Làm sạch HTML do giáo viên soạn (Page / Label / mô tả) trước khi lưu,
 * vì nội dung này được render trực tiếp cho sinh viên → chống XSS.
 * Chỉ giữ các thẻ / thuộc tính mà trình soạn thảo (Tiptap) sinh ra.
 */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr', 'div', 'span',
    'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'sub', 'sup', 'mark', 'code', 'pre', 'kbd',
    'blockquote', 'ul', 'ol', 'li', 'label', 'input',
    'a', 'img', 'figure', 'figcaption', 'iframe',
    'table', 'colgroup', 'col', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
  ],
  allowedAttributes: {
    '*': ['style', 'data-type', 'data-checked'],
    div: ['data-youtube-video'],
    a: ['href', 'target', 'rel', 'title', 'download', 'class'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    iframe: ['src', 'width', 'height', 'allowfullscreen', 'frameborder', 'allow'],
    input: ['type', 'checked', 'disabled'],
    td: ['colspan', 'rowspan', 'colwidth'],
    th: ['colspan', 'rowspan', 'colwidth'],
    col: ['span', 'style'],
    ol: ['start', 'type'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['http', 'https', 'data'] },
  // Chỉ cho nhúng video từ các nền tảng tin cậy
  allowedIframeHostnames: ['www.youtube.com', 'www.youtube-nocookie.com', 'player.vimeo.com'],
  allowedStyles: {
    '*': {
      color: [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
      'background-color': [/^#[0-9a-f]{3,8}$/i, /^rgba?\([\d\s.,%]+\)$/i],
      'text-align': [/^(left|right|center|justify)$/],
      width: [/^\d+(\.\d+)?(px|%)$/],
      'min-width': [/^\d+(\.\d+)?(px|%)$/],
    },
  },
  transformTags: {
    // Link mở tab mới luôn kèm rel an toàn
    a: (tagName, attribs) => ({
      tagName,
      attribs: attribs.target === '_blank' ? { ...attribs, rel: 'noopener noreferrer nofollow' } : attribs,
    }),
  },
};

export function sanitizeRichHtml(html: string | null | undefined): string {
  if (!html) return '';
  return sanitizeHtml(html, OPTIONS).trim();
}

/** Thẻ khối / xuống dòng: thêm khoảng trắng phía sau để chữ của 2 đoạn liền kề không bị dính vào nhau */
const BLOCK_BOUNDARY = /<\/(p|div|li|h[1-6]|blockquote|pre|tr|td|th)>|<br\s*\/?>/gi;

/** sanitize-html mã hóa ký tự đặc biệt trong văn bản đầu ra (& → &amp;) → giải mã lại cho văn bản thuần */
const ENTITIES: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&nbsp;': ' ',
};

/**
 * Trích văn bản thuần (tiêu đề tự động cho LABEL, nội dung thông báo, kiểm tra nội dung rỗng…):
 * bỏ thẻ, giữ ranh giới giữa các đoạn bằng khoảng trắng, giải mã ký tự đặc biệt, gộp khoảng trắng.
 */
export function htmlToPlainText(html: string | null | undefined): string {
  if (!html) return '';
  return sanitizeHtml(html.replace(BLOCK_BOUNDARY, '$& '), { allowedTags: [], allowedAttributes: {} })
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (m) => ENTITIES[m] ?? m)
    .replace(/\s+/g, ' ')
    .trim();
}
