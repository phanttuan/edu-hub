"use client";

/**
 * NC-C10: bộ nạp ảnh cho `next/image` (khai báo ở next.config.ts → images.loaderFile).
 *
 * - Ảnh Cloudinary (`res.cloudinary.com/<cloud>/image/upload/…`): chèn phép biến đổi `f_auto,q_auto,w_<rộng>`
 *   → Cloudinary trả ảnh đúng bề rộng màn hình cần, định dạng nhẹ nhất trình duyệt hỗ trợ (AVIF / WebP). Giảm mạnh
 *   dung lượng ảnh bìa khóa học, ảnh đại diện trên di động.
 * - Ảnh khác (ảnh tĩnh trong /public, Google, …): giữ nguyên URL như khi tắt tối ưu ảnh trước đây. Thêm `#w=<rộng>`
 *   vào cuối chỉ để Next không cảnh báo "loader không dùng width" trong lúc phát triển — phần `#…` không được
 *   trình duyệt gửi lên máy chủ nên không đổi tệp tải về, không tách bộ đệm.
 */

const CLOUDINARY_UPLOAD = /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;

export interface ImageLoaderParams {
  src: string;
  width: number;
  quality?: number;
}

export default function cloudinaryImageLoader({ src, width, quality }: ImageLoaderParams): string {
  const match = CLOUDINARY_UPLOAD.exec(src);
  if (match) {
    const q = quality ? `q_${quality}` : "q_auto";
    return `${match[1]}f_auto,${q},c_limit,w_${width}/${match[2]}`;
  }
  if (src.startsWith("data:") || src.startsWith("blob:")) return src;
  const hash = src.indexOf("#");
  return `${hash >= 0 ? src.slice(0, hash) : src}#w=${width}`;
}
