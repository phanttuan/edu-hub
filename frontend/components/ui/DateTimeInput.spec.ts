import { describe, expect, it } from "vitest";
import { formatDateTimeText, parseDateTimeText } from "./DateTimeInput";

describe("DateTimeInput — hiển thị dd/mm/yyyy, giờ 24h", () => {
  it("giá trị máy → chữ hiển thị", () => {
    expect(formatDateTimeText("2026-12-05", "date")).toBe("05/12/2026");
    expect(formatDateTimeText("2026-12-05T14:30", "datetime-local")).toBe("05/12/2026 14:30");
    expect(formatDateTimeText("2026-12-05T14:30:00", "datetime-local")).toBe("05/12/2026 14:30");
    expect(formatDateTimeText("2026-12-05", "datetime-local")).toBe("05/12/2026 00:00");
    expect(formatDateTimeText("07:05", "time")).toBe("07:05");
    expect(formatDateTimeText("", "date")).toBe("");
    expect(formatDateTimeText("rác", "date")).toBe("");
  });

  it("chữ đã gõ → giá trị máy (bỏ qua dấu phân cách)", () => {
    expect(parseDateTimeText("05/12/2026", "date")).toBe("2026-12-05");
    expect(parseDateTimeText("05122026", "date")).toBe("2026-12-05");
    expect(parseDateTimeText("05/12/2026 14:30", "datetime-local")).toBe("2026-12-05T14:30");
    expect(parseDateTimeText("23:59", "time")).toBe("23:59");
  });

  it("chưa gõ xong hoặc sai → null", () => {
    expect(parseDateTimeText("05/12/20", "date")).toBeNull();
    expect(parseDateTimeText("05/12/2026 14", "datetime-local")).toBeNull();
    expect(parseDateTimeText("31/04/2026", "date")).toBeNull();
    expect(parseDateTimeText("29/02/2026", "date")).toBeNull();
    expect(parseDateTimeText("29/02/2028", "date")).toBe("2028-02-29");
    expect(parseDateTimeText("00/12/2026", "date")).toBeNull();
    expect(parseDateTimeText("05/13/2026", "date")).toBeNull();
    expect(parseDateTimeText("05/12/2026 24:00", "datetime-local")).toBeNull();
    expect(parseDateTimeText("12:60", "time")).toBeNull();
  });

  it("đi hai chiều không đổi giá trị", () => {
    for (const v of ["2026-01-31", "2027-02-28"]) expect(parseDateTimeText(formatDateTimeText(v, "date"), "date")).toBe(v);
    const dt = "2026-06-15T08:05";
    expect(parseDateTimeText(formatDateTimeText(dt, "datetime-local"), "datetime-local")).toBe(dt);
  });
});
