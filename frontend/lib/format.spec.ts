import { afterEach, describe, expect, it } from "vitest";
import { setLocale } from "./i18n";
import {
  formatCountdown,
  formatDate,
  formatDateAndTime,
  formatDateTime,
  formatDateTimeLong,
  formatDuration,
  formatLongDate,
  formatRelative,
  formatTime,
  formatTimeAndDate,
} from "./format-date";
import { formatFileSize, formatNumber, formatPercent, formatScore, formatScoreOf } from "./format-number";
import * as assignmentUtils from "./assignment-utils";
import { formatCountdown as quizCountdown } from "./quiz-utils";
import { formatDate as richDate } from "./rich-html";
import { dateLabel, dateTimeLabel, scoreLabel } from "./dashboard/use-dashboard";
import { formatFullTime } from "./notifications/notification-meta";

/** Giờ địa phương cố định để kết quả không phụ thuộc múi giờ máy chạy kiểm thử */
const local = (y: number, mo: number, d: number, h = 0, mi = 0) => new Date(y, mo - 1, d, h, mi);

afterEach(() => setLocale("vi"));

describe("format-date", () => {
  const at = local(2026, 3, 5, 9, 7);

  it("ngày / giờ dạng số, rỗng hoặc sai → giá trị dự phòng", () => {
    expect(formatDate(at)).toBe("05/03/2026");
    expect(formatTime(at)).toBe("09:07");
    expect(formatDateTime(at)).toBe("09:07 05/03/2026");
    expect(formatDate(null)).toBe("—");
    expect(formatDate("không phải ngày", "")).toBe("");
  });

  it("formatDateAndTime / formatTimeAndDate giữ đúng thứ tự", () => {
    expect(formatDateAndTime(at)).toBe("05/03/2026 09:07");
    expect(formatTimeAndDate(at)).toBe("09:07, 05/03/2026");
    expect(formatTimeAndDate("", "")).toBe("");
  });

  it("ngày dài có thứ viết hoa theo ngôn ngữ", () => {
    expect(formatLongDate(at)).toMatch(/^Thứ Năm, 05\/03\/2026$/);
    expect(formatDateTimeLong(at)).toMatch(/^Thứ Năm, 05\/03\/2026 09:07$/);
    setLocale("en");
    expect(formatLongDate(at)).toBe("Thursday, 05/03/2026");
  });

  it("thời gian tương đối", () => {
    const now = local(2026, 3, 5, 12, 0);
    expect(formatRelative(local(2026, 3, 5, 11, 59), now)).toMatch(/phút|vừa/i);
    expect(formatRelative(local(2026, 3, 3, 12, 0), now)).toMatch(/2 ngày|hôm kia/i);
  });

  it("thời lượng và đồng hồ đếm ngược", () => {
    expect(formatDuration(45 * 60_000)).toMatch(/45/);
    expect(formatDuration(-(2 * 24 + 3) * 3_600_000)).toMatch(/2.*3/);
    expect(formatDuration(10_000)).toMatch(/1/);
    expect(formatCountdown(65_000)).toBe("01:05");
    expect(formatCountdown(3_725_000)).toBe("1:02:05");
    expect(formatCountdown(-5)).toBe("00:00");
  });
});

describe("format-number", () => {
  it("điểm: tối đa 2 chữ số thập phân, bỏ số 0 thừa", () => {
    expect(formatScore("8.50")).toBe("8.5");
    expect(formatScore(10)).toBe("10");
    expect(formatScore(7.256)).toBe("7.26");
    expect(formatScore(null)).toBe("—");
    expect(formatScore("", "")).toBe("");
    expect(formatScore("abc")).toBe("abc");
    expect(formatScoreOf("8.5", "10")).toBe("8.5/10");
    expect(formatScoreOf(null, 10)).toBe("—");
    expect(formatScoreOf(7, null)).toBe("7");
  });

  it("dung lượng tệp", () => {
    expect(formatFileSize(0)).toBe("");
    expect(formatFileSize(undefined)).toBe("");
    expect(formatFileSize("abc")).toBe("");
    expect(formatFileSize(512)).toBe("512 B");
    expect(formatFileSize(1536)).toBe("1.5 KB");
    expect(formatFileSize("5242880")).toBe("5.0 MB");
    expect(formatFileSize(3 * 1024 ** 3)).toBe("3.0 GB");
  });

  it("số và phần trăm theo ngôn ngữ", () => {
    expect(formatNumber(12345.6)).toBe("12.345,6");
    expect(formatNumber(null)).toBe("—");
    expect(formatPercent(0.85)).toMatch(/85\s?%/);
    setLocale("en");
    expect(formatNumber(12345.6)).toBe("12,345.6");
  });
});

describe("tên cũ vẫn dùng được (re-export sau khi gộp — NC-C6)", () => {
  it("assignment-utils", () => {
    expect(assignmentUtils.formatDateTime(local(2026, 1, 2, 3, 4).toISOString())).toBe("02/01/2026 03:04");
    expect(assignmentUtils.formatDateTime(null)).toBe("—");
    expect(assignmentUtils.formatDateTime("sai")).toBe("sai");
    expect(assignmentUtils.formatScore("9.10")).toBe("9.1");
    expect(assignmentUtils.formatDuration(60_000)).toBe(formatDuration(60_000));
  });

  it("quiz-utils, rich-html, dashboard, notification-meta", () => {
    expect(quizCountdown(1000)).toBe("00:01");
    expect(richDate(null)).toBe("");
    expect(richDate(local(2026, 12, 31).toISOString())).toBe("31/12/2026");
    expect(dateLabel(local(2026, 1, 9).toISOString())).toBe("09/01/2026");
    expect(dateTimeLabel(local(2026, 1, 9, 8, 30).toISOString())).toBe("08:30, 09/01/2026");
    expect(dateTimeLabel("sai")).toBe("");
    expect(scoreLabel("7.500")).toBe("7.5");
    expect(formatFullTime(local(2026, 1, 9, 8, 30).toISOString())).toBe("08:30, 09/01/2026");
  });
});
