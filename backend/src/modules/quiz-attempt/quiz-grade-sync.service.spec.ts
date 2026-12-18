import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Prisma } from '../../generated/prisma/client.js';
import { AttemptGradingMethod, GradingMethod, NotificationType } from '../../generated/prisma/enums.js';
import type { PrismaService } from '../../database/prisma.service.js';
import type { NotificationService } from '../notification/notification.service.js';
import { QuizGradeSyncService, emptyQuizGradeChanges } from './quiz-grade-sync.service.js';

const dec = (value: number) => new Prisma.Decimal(value);

describe('QuizGradeSyncService — thông báo điểm đề kiểm tra (GRADE_POSTED)', () => {
  let db: {
    quiz: { findUnique: ReturnType<typeof vi.fn> };
    quizAttempt: { findMany: ReturnType<typeof vi.fn> };
    grade: {
      findUnique: ReturnType<typeof vi.fn>;
      updateMany: ReturnType<typeof vi.fn>;
      createMany: ReturnType<typeof vi.fn>;
      findUniqueOrThrow: ReturnType<typeof vi.fn>;
      deleteMany: ReturnType<typeof vi.fn>;
    };
    gradeHistory: { create: ReturnType<typeof vi.fn> };
    $transaction: ReturnType<typeof vi.fn>;
  };
  let notifications: { retract: ReturnType<typeof vi.fn>; createMany: ReturnType<typeof vi.fn> };
  let service: QuizGradeSyncService;

  const quiz = { id: 100n, title: 'Đề giữa kỳ', courseId: 1n };

  beforeEach(() => {
    db = {
      quiz: {
        findUnique: vi.fn().mockResolvedValue({
          attemptGrading: AttemptGradingMethod.HIGHEST,
          gradeItem: { id: 7n, maxScore: dec(10) },
        }),
      },
      quizAttempt: { findMany: vi.fn().mockResolvedValue([{ attemptNumber: 1, totalScore: dec(8) }]) },
      grade: {
        findUnique: vi.fn().mockResolvedValue(null),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
        createMany: vi.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: vi.fn().mockResolvedValue({ id: 55n }),
        deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      gradeHistory: { create: vi.fn().mockResolvedValue({ id: 900n }) },
      $transaction: vi.fn(),
    };
    db.$transaction.mockImplementation(async (fn: (tx: unknown) => unknown) => fn(db));
    notifications = { retract: vi.fn().mockResolvedValue(0), createMany: vi.fn().mockResolvedValue(1) };
    service = new QuizGradeSyncService(
      db as unknown as PrismaService,
      undefined,
      notifications as unknown as NotificationService,
    );
  });

  describe('syncStudentGrade gom thay đổi điểm', () => {
    it('điểm mới lần đầu → ghi nhận "đã có điểm" kèm mã lịch sử điểm', async () => {
      const changes = emptyQuizGradeChanges();
      await service.syncStudentGrade(100n, 20n, db as never, { changes });

      expect(changes.posted).toEqual([
        { studentId: 20n, gradeHistoryId: 900n, score: dec(8), maxScore: dec(10), isUpdate: false },
      ]);
      expect(changes.removed).toEqual([]);
    });

    it('điểm tự động đổi → ghi nhận "cập nhật điểm"', async () => {
      db.grade.findUnique.mockResolvedValue({ id: 55n, score: dec(6), feedback: null, gradingMethod: GradingMethod.AUTO });
      const changes = emptyQuizGradeChanges();
      await service.syncStudentGrade(100n, 20n, db as never, { changes });

      expect(changes.posted).toMatchObject([{ studentId: 20n, score: dec(8), isUpdate: true }]);
    });

    it('điểm không đổi hoặc giáo viên đã sửa tay → không có gì để báo', async () => {
      const changes = emptyQuizGradeChanges();
      db.grade.findUnique.mockResolvedValueOnce({ id: 55n, score: dec(8), feedback: null, gradingMethod: GradingMethod.AUTO });
      await service.syncStudentGrade(100n, 20n, db as never, { changes });
      db.grade.findUnique.mockResolvedValueOnce({ id: 55n, score: dec(3), feedback: null, gradingMethod: GradingMethod.MANUAL });
      await service.syncStudentGrade(100n, 20n, db as never, { changes });

      expect(changes).toEqual({ posted: [], removed: [] });
      expect(db.gradeHistory.create).not.toHaveBeenCalled();
    });

    it('hủy lượt cuối cùng → điểm tự động bị xóa được ghi nhận để thu hồi thông báo', async () => {
      db.quizAttempt.findMany.mockResolvedValue([]);
      db.grade.findUnique.mockResolvedValue({ id: 55n, score: dec(8), feedback: null, gradingMethod: GradingMethod.AUTO });
      const changes = emptyQuizGradeChanges();
      await service.syncStudentGrade(100n, 20n, db as never, { removeWhenEmpty: true, changes });

      expect(changes).toEqual({ posted: [], removed: [20n] });
    });

    it('không truyền bộ gom (học viên tự nộp) vẫn ghi điểm bình thường', async () => {
      await expect(service.syncStudentGrade(100n, 20n, db as never)).resolves.toBe(55n);
      expect(db.gradeHistory.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('notifyGradeChanges', () => {
    it('thu hồi thông báo cũ rồi gửi đúng MỘT thông báo mang điểm mới', async () => {
      await service.notifyGradeChanges(quiz, {
        posted: [{ studentId: 20n, gradeHistoryId: 900n, score: dec(7.5), maxScore: dec(10), isUpdate: true }],
        removed: [],
      });

      expect(notifications.retract).toHaveBeenCalledWith({
        recipientId: 20n,
        type: NotificationType.GRADE_POSTED,
        targetType: 'QUIZ',
        targetId: 100n,
      });
      expect(notifications.createMany).toHaveBeenCalledTimes(1);
      const sent = notifications.createMany.mock.calls[0][0];
      expect(sent).toMatchObject({
        recipientIds: [20n],
        courseId: 1n,
        type: NotificationType.GRADE_POSTED,
        title: 'Điểm đã được cập nhật: Đề giữa kỳ',
        targetId: 100n,
      });
      expect(sent.message).toContain('Đề kiểm tra · Điểm của bạn: 7.5/10');
    });

    it('điểm bị xóa → chỉ thu hồi, không gửi mới', async () => {
      await service.notifyGradeChanges(quiz, { posted: [], removed: [21n] });

      expect(notifications.retract).toHaveBeenCalledWith(expect.objectContaining({ recipientId: 21n, targetId: 100n }));
      expect(notifications.createMany).not.toHaveBeenCalled();
    });

    it('gửi thông báo lỗi không làm hỏng thao tác chấm', async () => {
      notifications.createMany.mockRejectedValue(new Error('db down'));
      await expect(
        service.notifyGradeChanges(quiz, {
          posted: [{ studentId: 20n, gradeHistoryId: 900n, score: dec(8), maxScore: dec(10), isUpdate: false }],
          removed: [],
        }),
      ).resolves.toBeUndefined();
    });
  });

  describe('resyncQuizGrades (đổi cách tính điểm nhiều lượt)', () => {
    it('báo cho đúng học viên có điểm sổ thay đổi', async () => {
      db.quizAttempt.findMany
        .mockResolvedValueOnce([{ studentId: 20n }, { studentId: 21n }]) // danh sách học viên
        .mockResolvedValueOnce([{ attemptNumber: 1, totalScore: dec(8) }]) // học viên 20: điểm đổi 6 → 8
        .mockResolvedValueOnce([{ attemptNumber: 1, totalScore: dec(5) }]); // học viên 21: điểm giữ nguyên
      db.grade.findUnique
        .mockResolvedValueOnce({ id: 55n, score: dec(6), feedback: null, gradingMethod: GradingMethod.AUTO })
        .mockResolvedValueOnce({ id: 56n, score: dec(5), feedback: null, gradingMethod: GradingMethod.AUTO });
      db.quiz.findUnique
        .mockResolvedValueOnce({ attemptGrading: AttemptGradingMethod.HIGHEST, gradeItem: { id: 7n, maxScore: dec(10) } })
        .mockResolvedValueOnce({ attemptGrading: AttemptGradingMethod.HIGHEST, gradeItem: { id: 7n, maxScore: dec(10) } })
        .mockResolvedValueOnce(quiz);

      expect(await service.resyncQuizGrades(100n)).toBe(2);

      expect(notifications.createMany).toHaveBeenCalledTimes(1);
      expect(notifications.createMany.mock.calls[0][0]).toMatchObject({ recipientIds: [20n] });
    });
  });
});
