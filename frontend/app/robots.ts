import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/seo";

/**
 * Chặn khu vực cần đăng nhập (máy tìm kiếm chỉ thấy trang chuyển hướng về /login) và các trang tiện ích.
 * Không chặn 404 / 403 / đổi mật khẩu: các trang đó có thẻ noindex — nếu chặn bằng robots, Google không đọc được
 * noindex và URL vẫn có thể lên kết quả dạng "không có mô tả". Favicon, ảnh, manifest đều được phép đọc.
 */
export default function robots(): MetadataRoute.Robots {
  const site = getSiteUrl();
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/admin", "/teacher", "/student", "/api/", "/logout"],
    },
    sitemap: `${site}/sitemap.xml`,
  };
}
