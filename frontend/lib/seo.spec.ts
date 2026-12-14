import { afterEach, describe, expect, it, vi } from "vitest";
import { isPublicSeoPath, localizedPath } from "./i18n/locale";
import { absoluteUrl, getSiteUrl, pageMetadata } from "./seo";

describe("localizedPath — URL riêng cho từng ngôn ngữ của trang công khai", () => {
  it("tiếng Việt giữ nguyên, tiếng Anh thêm ?lang=en (trước #neo)", () => {
    expect(localizedPath("/terms", "vi")).toBe("/terms");
    expect(localizedPath("/terms", "en")).toBe("/terms?lang=en");
    expect(localizedPath("/", "en")).toBe("/?lang=en");
    expect(localizedPath("/privacy#lien-he", "en")).toBe("/privacy?lang=en#lien-he");
    expect(localizedPath("/#features", "en")).toBe("/?lang=en#features");
  });

  it("đường dẫn ngoài danh sách SEO không đổi", () => {
    expect(localizedPath("/teacher", "en")).toBe("/teacher");
    expect(localizedPath("#roles", "en")).toBe("#roles");
    expect(isPublicSeoPath("/login")).toBe(true);
    expect(isPublicSeoPath("/change-password")).toBe(false);
  });

  it("trang hướng dẫn sử dụng (danh mục và từng tính năng) có URL tiếng Anh riêng", () => {
    expect(isPublicSeoPath("/guide")).toBe(true);
    expect(isPublicSeoPath("/guide/create-course")).toBe(true);
    expect(localizedPath("/guide/create-course", "en")).toBe("/guide/create-course?lang=en");
    expect(localizedPath("/guide/create-course#buoc-2", "vi")).toBe("/guide/create-course#buoc-2");
    expect(isPublicSeoPath("/guide/Bad_Slug")).toBe(false);
    expect(isPublicSeoPath("/guide/a/b")).toBe(false);
  });
});

describe("pageMetadata — canonical, hreflang, Open Graph", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("canonical theo ngôn ngữ đang hiện; hreflang đủ vi / en / x-default", () => {
    const meta = pageMetadata({ locale: "en", path: "/privacy", title: "Privacy", description: "d" });
    expect(meta.alternates?.canonical).toBe("/privacy?lang=en");
    expect(meta.alternates?.languages).toEqual({ vi: "/privacy", en: "/privacy?lang=en", "x-default": "/privacy" });
    expect(meta.title).toBe("Privacy");
    expect(meta.openGraph).toMatchObject({ url: "/privacy?lang=en", locale: "en_US", title: "Privacy | EduHub", type: "website" });
    expect(meta.robots).toEqual({ index: true, follow: true });
  });

  it("hỗ trợ ogType = article cho trang hướng dẫn chi tiết", () => {
    const meta = pageMetadata({ locale: "vi", path: "/guide/create-course", title: "Tạo khóa học", description: "d", ogType: "article" });
    expect(meta.openGraph).toMatchObject({ type: "article", url: "/guide/create-course", title: "Tạo khóa học | EduHub" });
  });

  it("tiêu đề đầy đủ (trang chủ) không gắn thêm hậu tố", () => {
    const meta = pageMetadata({ locale: "vi", path: "/", title: "EduHub | Nền tảng", description: "d", absoluteTitle: true });
    expect(meta.title).toEqual({ absolute: "EduHub | Nền tảng" });
    expect(meta.openGraph).toMatchObject({ title: "EduHub | Nền tảng", locale: "vi_VN", url: "/" });
  });

  it("SITE_URL cấu hình được, bỏ dấu / cuối", () => {
    vi.stubEnv("SITE_URL", "https://eduhubs.app/");
    expect(getSiteUrl()).toBe("https://eduhubs.app");
    expect(absoluteUrl("/login", "en")).toBe("https://eduhubs.app/login?lang=en");
  });
});
