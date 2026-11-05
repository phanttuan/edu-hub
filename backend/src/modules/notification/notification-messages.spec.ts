import { describe, it, expect, vi, afterEach } from 'vitest';
import { NotificationMessages } from './notification-messages.js';
import { buildNotificationEventKey, formatVnDateTime } from './notification.constants.js';

describe('NotificationMessages', () => {
  afterEach(() => vi.useRealTimers());

  it('formatVnDateTime dùng giờ Việt Nam (UTC+7)', () => {
    expect(formatVnDateTime(new Date('2026-11-12T16:59:00.000Z'))).toBe('23:59 12/11/2026');
  });

  it('bài tập mới: hạn nộp + mô tả dạng chữ thuần, khóa sự kiện theo id bài tập', () => {
    const m = NotificationMessages.assignmentPublished({
      id: 7n,
      title: 'Lab 1',
      dueAt: new Date('2026-11-12T16:59:00.000Z'),
      description: '<p>Làm <b>bài 1</b></p>',
    });
    expect(m).toMatchObject({
      type: 'ASSIGNMENT_NEW',
      title: 'Bài tập mới: Lab 1',
      message: 'Hạn nộp 23:59 12/11/2026 · Làm bài 1',
      targetType: 'ASSIGNMENT',
      targetId: 7n,
      eventKey: buildNotificationEventKey('assignment:new:7'),
    });
  });

  it('đề kiểm tra: chưa tới giờ mở thì báo giờ mở, đã mở thì báo "Đã mở làm bài"', () => {
    vi.useFakeTimers().setSystemTime(new Date('2026-11-05T00:00:00.000Z'));
    const base = { id: 3n, title: 'Giữa kỳ', dueAt: new Date('2026-11-10T03:00:00.000Z'), durationMinutes: 45 };

    const later = NotificationMessages.quizPublished({ ...base, openAt: new Date('2026-11-06T01:00:00.000Z') });
    expect(later.message).toBe('Mở lúc 08:00 06/11/2026 · Đóng lúc 10:00 10/11/2026 · Thời gian làm bài 45 phút');

    const open = NotificationMessages.quizPublished({ ...base, openAt: new Date('2026-11-04T00:00:00.000Z'), durationMinutes: null });
    expect(open.message).toBe('Đã mở làm bài · Đóng lúc 10:00 10/11/2026');
  });

  it('bài học không có mô tả → nhắc tên chủ đề; tiêu đề theo loại học liệu', () => {
    const m = NotificationMessages.lessonPublished({ id: 4n, type: 'PAGE', title: 'HTML cơ bản', description: null, moduleTitle: 'Tuần 1' });
    expect(m.title).toBe('Bài học mới: HTML cơ bản');
    expect(m.message).toBe('Giáo viên vừa đăng bài học mới trong chủ đề “Tuần 1”');
    expect(m.type).toBe('LESSON_NEW');

    expect(NotificationMessages.lessonPublished({ id: 5n, type: 'FILE', title: 'Slide tuần 1' }).title).toBe('Tài liệu mới: Slide tuần 1');
    expect(NotificationMessages.lessonPublished({ id: 6n, type: 'FOLDER', title: 'Đề cũ' }).title).toBe('Thư mục tài liệu mới: Đề cũ');
    const url = NotificationMessages.lessonPublished({ id: 7n, type: 'URL', title: 'MDN', moduleTitle: 'Tuần 2' });
    expect(url.title).toBe('Liên kết mới: MDN');
    expect(url.message).toBe('Giáo viên vừa đăng liên kết mới trong chủ đề “Tuần 2”');
  });

  it('sự kiện: khoảng thời gian và địa điểm', () => {
    const m = NotificationMessages.courseEventCreated({
      id: 9n,
      title: 'Seminar',
      startAt: new Date('2026-11-07T01:00:00.000Z'),
      endAt: new Date('2026-11-07T03:00:00.000Z'),
      location: 'A1-101',
    });
    expect(m.message).toBe('08:00 07/11/2026 – 10:00 07/11/2026 · Địa điểm: A1-101');
    expect(m.targetType).toBe('CALENDAR_EVENT');
  });

  it('điểm: chấm lần đầu và cập nhật có tiêu đề khác nhau, mỗi lần đổi điểm một khóa riêng', () => {
    const base = {
      activity: { kind: 'QUIZ' as const, id: 3n, title: 'Giữa kỳ' },
      score: '8.50',
      maxScore: '10.00',
      feedback: null,
    };
    const first = NotificationMessages.gradePosted({ ...base, gradeHistoryId: 1n, isUpdate: false });
    const again = NotificationMessages.gradePosted({ ...base, gradeHistoryId: 2n, isUpdate: true });

    expect(first.title).toBe('Đã có điểm: Giữa kỳ');
    expect(again.title).toBe('Điểm đã được cập nhật: Giữa kỳ');
    expect(first.message).toBe('Đề kiểm tra · Điểm của bạn: 8.5/10');
    expect(first.targetType).toBe('QUIZ');
    expect(first.eventKey).not.toBe(again.eventKey);
  });
});
