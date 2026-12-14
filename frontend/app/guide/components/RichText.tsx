import { Fragment } from "react";

/**
 * Hiển thị đoạn văn hướng dẫn có đánh dấu **in đậm** (tên nút, tên mục trên giao diện).
 * Chỉ hỗ trợ đúng cú pháp này — nội dung do nhóm phát triển viết, không nhận HTML.
 */
export default function RichText({ text, strongClassName = "font-semibold text-slate-900" }: { text: string; strongClassName?: string }) {
  const parts = text.split(/\*\*(.+?)\*\*/g);
  return (
    <>
      {parts.map((part, i) =>
        i % 2 === 1 ? (
          <strong key={i} className={strongClassName}>
            {part}
          </strong>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </>
  );
}

/** Bỏ dấu ** để dùng trong thuộc tính alt, tìm kiếm, mô tả SEO */
export function plainText(text: string): string {
  return text.replace(/\*\*(.+?)\*\*/g, "$1");
}
