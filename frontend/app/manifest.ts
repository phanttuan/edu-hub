import type { MetadataRoute } from "next";
import vi from "@/lib/i18n/vi.json";
import { SITE_NAME, THEME_COLOR } from "@/lib/seo";

/** Thông tin cài đặt như ứng dụng (Android / máy tính) và nguồn icon dự phòng cho trình duyệt, máy tìm kiếm */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: `${SITE_NAME} – ${vi.seo.tagline}`,
    short_name: SITE_NAME,
    description: vi.seo.home.description,
    lang: "vi",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: THEME_COLOR,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
