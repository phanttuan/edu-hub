"use client";

import { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import ImageLightbox from "@/components/ui/ImageLightbox";

/**
 * Hiển thị HTML do giáo viên soạn (Trang / Văn bản và phương tiện / mô tả / nhận xét).
 * HTML đã được backend làm sạch (sanitize-html) trước khi lưu. Hỗ trợ bấm vào ảnh để xem phóng to chi tiết.
 */

/** Tham số gọn giao diện trình phát YouTube. */
const YT_UI_PARAMS: Record<string, string> = {
  rel: "0", // gợi ý cuối video chỉ hiện cùng kênh
  modestbranding: "1", // logo YouTube gọn lại
  iv_load_policy: "3", // tắt chú thích nổi trên video
  playsinline: "1", // phát trong trang trên iOS
};

/**
 * Chuẩn hóa iframe YouTube đã lưu trước đây: chuyển sang domain nocookie
 * và gắn tham số gọn UI. Chạy bằng regex chuỗi nên an toàn cả SSR.
 */
function normalizeYoutubeEmbeds(html: string): string {
  return html.replace(
    /https:\/\/(?:www\.youtube\.com|www\.youtube-nocookie\.com)\/embed\/([A-Za-z0-9_-]{6,})([^"'<>\s]*)/g,
    (src, id: string, query: string) => {
      void src;
      // HTML đã lưu mã hóa "&" trong thuộc tính thành "&amp;" → giải mã trước, nếu không sẽ ra khóa "amp;rel"
      const rawQuery = (query.startsWith("?") ? query.slice(1) : query).replace(/&amp;/g, "&");
      const params = new URLSearchParams(rawQuery);
      for (const [key, value] of Object.entries(YT_UI_PARAMS)) {
        if (!params.has(key)) params.set(key, value);
      }
      return `https://www.youtube-nocookie.com/embed/${id}?${params.toString().replace(/&/g, "&amp;")}`;
    },
  );
}

export default function RichContent({ html, className = "" }: { html?: string | null; className?: string }) {
  const { t } = useI18n();
  const containerRef = useRef<HTMLDivElement>(null);
  const [lightbox, setLightbox] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const onClick = (e: MouseEvent) => {
      if (e.target instanceof HTMLImageElement) {
        const src = e.target.currentSrc || e.target.src;
        if (src) setLightbox({ src, alt: e.target.alt || "" });
      }
    };
    root.addEventListener("click", onClick);
    return () => root.removeEventListener("click", onClick);
  }, [html]);

  if (!html) return null;

  return (
    <>
      <div
        ref={containerRef}
        className={`rich-content ${className}`}
        dangerouslySetInnerHTML={{ __html: normalizeYoutubeEmbeds(html) }}
      />
      <ImageLightbox
        src={lightbox?.src ?? null}
        alt={lightbox?.alt}
        closeLabel={t("richEditor.closeImagePreview")}
        onClose={() => setLightbox(null)}
      />
    </>
  );
}
