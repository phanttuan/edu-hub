import { describe, expect, it } from "vitest";
import { pageRange, pageWindow, toPageSearchParams } from "./pagination";
import { DEFAULT_STALE_TIME, makeQueryClient, shouldRetryQuery } from "./query/client";
import { queryKeys } from "./query/keys";
import cloudinaryImageLoader from "./image-loader";
import { moveItem } from "./use-keyboard-reorder";

describe("pagination", () => {
  it("dãy trang luôn giữ trang đầu / cuối, thay khoảng trống bằng …", () => {
    expect(pageWindow(1, 0)).toEqual([]);
    expect(pageWindow(1, 3)).toEqual([1, 2, 3]);
    expect(pageWindow(6, 12)).toEqual([1, "gap-start", 5, 6, 7, "gap-end", 12]);
    expect(pageWindow(1, 12)).toEqual([1, 2, "gap-end", 12]);
    expect(pageWindow(12, 12)).toEqual([1, "gap-start", 11, 12]);
    // Khoảng trống chỉ một trang → hiện luôn số trang
    expect(pageWindow(4, 12)).toEqual([1, 2, 3, 4, 5, "gap-end", 12]);
    // Trang ngoài phạm vi được kẹp lại
    expect(pageWindow(99, 7)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("thứ tự dòng đang xem", () => {
    expect(pageRange({ page: 2, limit: 20, total: 45 })).toEqual({ from: 21, to: 40 });
    expect(pageRange({ page: 3, limit: 20, total: 45 })).toEqual({ from: 41, to: 45 });
    expect(pageRange({ page: 1, limit: 20, total: 0 })).toEqual({ from: 0, to: 0 });
  });

  it("chuỗi truy vấn: chuẩn hóa trang / giới hạn, bỏ giá trị rỗng", () => {
    expect(toPageSearchParams({ page: 2 }, { status: "GRADED", q: "", courseId: undefined }).toString()).toBe("page=2&limit=20&status=GRADED");
    expect(toPageSearchParams({ page: -1, limit: 500 }).toString()).toBe("page=1&limit=100");
  });
});

describe("TanStack Query", () => {
  it("không thử lại lỗi 4xx / yêu cầu bị hủy; lỗi mạng / 5xx tối đa 2 lần", () => {
    expect(shouldRetryQuery(0, { status: 404 })).toBe(false);
    expect(shouldRetryQuery(0, { status: 403 })).toBe(false);
    expect(shouldRetryQuery(0, { name: "AbortError" })).toBe(false);
    expect(shouldRetryQuery(0, { status: 503 })).toBe(true);
    expect(shouldRetryQuery(1, new TypeError("Failed to fetch"))).toBe(true);
    expect(shouldRetryQuery(2, { status: 500 })).toBe(false);
  });

  it("cấu hình mặc định", () => {
    const defaults = makeQueryClient().getDefaultOptions();
    expect(defaults.queries?.staleTime).toBe(DEFAULT_STALE_TIME);
    expect(defaults.queries?.refetchOnWindowFocus).toBe(false);
    expect(defaults.mutations?.retry).toBe(false);
  });

  it("khóa truy vấn đi từ rộng tới hẹp (xóa đệm theo tiền tố được)", () => {
    const detail = queryKeys.assignment.detail("5");
    const subs = queryKeys.assignment.submissions("5", { page: 2 });
    expect(subs.slice(0, detail.length)).toEqual([...detail]);
    expect(queryKeys.quiz.all).toEqual(["quiz"]);
    expect(queryKeys.course.list()).toEqual(["course", "list", {}]);
    expect(queryKeys.jobs.detail("9")).toEqual(["jobs", "9"]);
  });
});

describe("bộ nạp ảnh Cloudinary (NC-C10)", () => {
  it("chèn f_auto,q_auto,w_<rộng> cho ảnh Cloudinary", () => {
    const src = "https://res.cloudinary.com/demo/image/upload/v1700/courses/cover.jpg";
    expect(cloudinaryImageLoader({ src, width: 640 })).toBe(
      "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_640/v1700/courses/cover.jpg",
    );
    expect(cloudinaryImageLoader({ src, width: 320, quality: 75 })).toContain("q_75,c_limit,w_320/");
  });

  it("ảnh khác giữ nguyên tệp (chỉ thêm #w để Next không cảnh báo)", () => {
    expect(cloudinaryImageLoader({ src: "/images/logo.webp", width: 160 })).toBe("/images/logo.webp#w=160");
    expect(cloudinaryImageLoader({ src: "https://lh3.googleusercontent.com/a/x", width: 80 })).toBe("https://lh3.googleusercontent.com/a/x#w=80");
    expect(cloudinaryImageLoader({ src: "https://res.cloudinary.com/demo/raw/upload/a.pdf", width: 80 })).toBe("https://res.cloudinary.com/demo/raw/upload/a.pdf#w=80");
    expect(cloudinaryImageLoader({ src: "data:image/png;base64,AAA", width: 80 })).toBe("data:image/png;base64,AAA");
  });
});

describe("sắp xếp bằng bàn phím (NC-C8)", () => {
  it("moveItem chuyển phần tử, không đổi mảng gốc, kẹp chỉ số", () => {
    const list = ["a", "b", "c", "d"];
    expect(moveItem(list, 0, 2)).toEqual(["b", "c", "a", "d"]);
    expect(moveItem(list, 3, 0)).toEqual(["d", "a", "b", "c"]);
    expect(moveItem(list, 1, 99)).toEqual(["a", "c", "d", "b"]);
    expect(moveItem(list, 9, 0)).toEqual(list);
    expect(list).toEqual(["a", "b", "c", "d"]);
  });
});
