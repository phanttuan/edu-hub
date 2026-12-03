import { describe, expect, it } from "vitest";
import type { NotificationItem } from "../types/notification";
import { isNotificationTargetGone, notificationHref } from "./notification-meta";

const base = {
  id: "1",
  type: "ASSIGNMENT_NEW",
  targetAvailable: true,
  targetType: "ASSIGNMENT",
  targetId: "7",
  course: { id: "3", name: "Lập trình", courseCode: null },
} as unknown as NotificationItem;

describe("isNotificationTargetGone", () => {
  it("mục đích đã vào thùng rác → không liên kết, có chú thích", () => {
    const gone = { ...base, targetAvailable: false };
    expect(isNotificationTargetGone(gone)).toBe(true);
    expect(notificationHref(gone, "student")).toBeNull();
  });

  it("thông báo hệ thống không gắn mục nào không bị coi là 'không còn khả dụng'", () => {
    expect(isNotificationTargetGone({ ...base, targetType: null, targetId: null, targetAvailable: false })).toBe(false);
  });

  it("sự kiện bị hủy vẫn dẫn tới trang lịch", () => {
    const cancelled = { ...base, type: "EVENT_CANCELLED", targetType: "CALENDAR_EVENT", targetAvailable: false } as NotificationItem;
    expect(isNotificationTargetGone(cancelled)).toBe(false);
    expect(notificationHref(cancelled, "teacher")).toBe("/teacher/schedule");
  });

  it("mục còn khả dụng giữ liên kết bình thường", () => {
    expect(isNotificationTargetGone(base)).toBe(false);
    expect(notificationHref(base, "student")).toBe("/student/content/courses/3/assignments/7");
  });
});
