import { describe, expect, it } from "vitest";
import { absolutePosition, findNextUngraded, neighborPosition, pageOfPosition, pageScanOrder } from "./assignment-utils";

describe("điều hướng bài nộp phân trang", () => {
  it("đổi qua lại vị trí tuyệt đối và trang", () => {
    expect(absolutePosition(1, 20, 0)).toBe(0);
    expect(absolutePosition(3, 20, 5)).toBe(45);
    expect(pageOfPosition(45, 20)).toEqual({ page: 3, index: 5 });
    expect(pageOfPosition(0, 100)).toEqual({ page: 1, index: 0 });
  });

  it("bài liền trước / sau vượt ranh giới trang", () => {
    // Cuối trang 1 → đầu trang 2
    expect(neighborPosition(19, 45, 20, 1)).toEqual({ page: 2, index: 0 });
    // Đầu trang 2 → cuối trang 1
    expect(neighborPosition(20, 45, 20, -1)).toEqual({ page: 1, index: 19 });
  });

  it("không có bài trước ở đầu, không có bài sau ở cuối", () => {
    expect(neighborPosition(0, 45, 20, -1)).toBeNull();
    expect(neighborPosition(44, 45, 20, 1)).toBeNull();
    expect(neighborPosition(-1, 45, 20, 1)).toBeNull();
    expect(neighborPosition(0, 1, 20, 1)).toBeNull();
  });

  it("thứ tự quét trang vòng lại từ đầu", () => {
    expect(pageScanOrder(2, 4)).toEqual([2, 3, 4, 1]);
    expect(pageScanOrder(1, 1)).toEqual([1]);
    expect(pageScanOrder(9, 3)).toEqual([3, 1, 2]);
    expect(pageScanOrder(1, 0)).toEqual([]);
  });

  describe("findNextUngraded", () => {
    const s = (id: string, status = "SUBMITTED") => ({ id, status });

    it("ưu tiên bài chưa chấm phía sau trên cùng trang", () => {
      const page = [s("a"), s("b", "GRADED"), s("c"), s("d")];
      expect(findNextUngraded([page], 1, "b")?.id).toBe("c");
    });

    it("bỏ qua bài vừa lưu và sang trang sau", () => {
      const p1 = [s("a", "GRADED"), s("b")];
      const p2 = [s("c", "GRADED"), s("d")];
      expect(findNextUngraded([p1, p2], 1, "b")?.id).toBe("d");
    });

    it("vòng lại phần đầu trang hiện tại khi phía sau đã chấm hết", () => {
      const page = [s("a"), s("b", "GRADED"), s("c", "GRADED")];
      expect(findNextUngraded([page], 2, "c")?.id).toBe("a");
    });

    it("null khi mọi bài đã chấm", () => {
      expect(findNextUngraded([[s("a", "GRADED"), s("b")]], 1, "b")).toBeNull();
    });
  });
});
