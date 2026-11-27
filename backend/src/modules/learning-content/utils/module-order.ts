import type { Prisma } from '../../../generated/prisma/client.js';

type OrderClient = Pick<Prisma.TransactionClient, 'lesson' | 'assignment' | 'quiz'>;

/**
 * Vị trí kế tiếp trong một chủ đề (CS-25): bài học, bài tập và đề kiểm tra dùng CHUNG một dãy `orderIndex`
 * (xếp xen kẽ trên trang khóa học) → mục mới phải đứng sau mục cuối của cả ba bảng.
 * Module bài tập / đề kiểm tra nên gọi hàm này khi tạo mới hoặc chuyển chủ đề.
 */
export async function nextModuleItemOrder(db: OrderClient, moduleId: bigint): Promise<number> {
  // Tuần tự: `db` có thể là client giao dịch (một kết nối không chạy song song nhiều câu lệnh)
  const lesson = await db.lesson.aggregate({ where: { moduleId }, _max: { orderIndex: true } });
  const assignment = await db.assignment.aggregate({ where: { moduleId }, _max: { orderIndex: true } });
  const quiz = await db.quiz.aggregate({ where: { moduleId }, _max: { orderIndex: true } });
  return Math.max(lesson._max.orderIndex ?? 0, assignment._max.orderIndex ?? 0, quiz._max.orderIndex ?? 0) + 1;
}
