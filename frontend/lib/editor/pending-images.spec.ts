import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolvePendingImages, stagePendingImage } from "./pending-images";

describe("pending-images — chỉ tải ảnh lên khi submit", () => {
  let counter = 0;

  beforeEach(() => {
    counter = 0;
    vi.stubGlobal("URL", {
      createObjectURL: vi.fn(() => `blob:http://localhost:3000/img-${++counter}`),
      revokeObjectURL: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("chỉ tải các ảnh còn nằm trong HTML và thay thế bằng URL từ Cloudinary", async () => {
    const kept = new File(["a"], "kept.png", { type: "image/png" });
    const removed = new File(["b"], "removed.png", { type: "image/png" });
    const keptUrl = stagePendingImage(kept);
    const removedUrl = stagePendingImage(removed);

    const uploader = vi.fn(async (f: File) => `https://res.cloudinary.com/demo/${f.name}`);
    const html = `<p>Nhận xét</p><img src="${keptUrl}" alt="kept.png" />`;
    const resolved = await resolvePendingImages(html, uploader);

    expect(uploader).toHaveBeenCalledTimes(1);
    expect(uploader).toHaveBeenCalledWith(kept);
    expect(resolved).toBe(`<p>Nhận xét</p><img src="https://res.cloudinary.com/demo/kept.png" alt="kept.png" />`);
    expect(resolved).not.toContain(removedUrl);
  });

  it("thử lại sau lỗi không tải trùng ảnh đã tải thành công trước đó", async () => {
    const f1 = new File(["1"], "one.png", { type: "image/png" });
    const f2 = new File(["2"], "two.png", { type: "image/png" });
    const u1 = stagePendingImage(f1);
    const u2 = stagePendingImage(f2);

    let failSecond = true;
    const uploader = vi.fn(async (f: File) => {
      if (f === f2 && failSecond) {
        failSecond = false;
        throw new Error("Network error");
      }
      return `https://res.cloudinary.com/demo/${f.name}`;
    });

    const html = `<img src="${u1}" /><img src="${u2}" />`;
    await expect(resolvePendingImages(html, uploader)).rejects.toThrow("Network error");

    const retried = await resolvePendingImages(html, uploader);
    expect(retried).toBe(`<img src="https://res.cloudinary.com/demo/one.png" /><img src="https://res.cloudinary.com/demo/two.png" />`);
    // f1 dùng lại cache từ lần đầu, f2 được gọi lại 1 lần → tổng 3 lần thay vì 4
    expect(uploader).toHaveBeenCalledTimes(3);
  });

  it("từ chối ngay định dạng không hợp lệ hoặc ảnh quá 10 MB", () => {
    const badType = new File(["x"], "doc.pdf", { type: "application/pdf" });
    expect(() => stagePendingImage(badType)).toThrow();

    const tooBig = new File(["x"], "huge.png", { type: "image/png" });
    Object.defineProperty(tooBig, "size", { value: 11 * 1024 * 1024 });
    expect(() => stagePendingImage(tooBig)).toThrow();
  });
});
