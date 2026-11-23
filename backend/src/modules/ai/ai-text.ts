/** Cách gọi người học thống nhất trong toàn hệ thống — chèn vào mọi lời nhắc có nói về người học */
export const LEARNER_TERM_RULE = 'Gọi người học là "học viên"; không dùng "học sinh" hay "sinh viên".';

/**
 * Văn bản AI trả về được hiển thị dạng chữ thuần (React tự escape), nên nhắc tên thẻ như `<main>`, `<form>`
 * trong môn lập trình web là hợp lệ. Chỉ loại khi AI chèn markup thật: thẻ nguy hiểm, thẻ có thuộc tính
 * hoặc đường dẫn javascript:.
 */
export function hasUnsafeMarkup(value: string): boolean {
  return (
    /<\s*\/?\s*(script|style|iframe|object|embed|link|meta|svg|img)\b/i.test(value) ||
    /<[a-z][\w-]*\s+[^>]*[\w-]+\s*=/i.test(value) ||
    /javascript\s*:/i.test(value)
  );
}
