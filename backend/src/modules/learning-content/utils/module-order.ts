import type { Prisma } from '../../../generated/prisma/client.js';
import { ACTIVE } from '../../../common/soft-delete.js';

type OrderClient = Pick<Prisma.TransactionClient, 'lesson' | 'assignment' | 'quiz'>;

/**
 * Vị trí kế tiếp trong một chủ đề (CS-25): bài học, bài tập và đề kiểm tra dùng CHUNG một dãy `orderIndex`
 * (xếp xen kẽ trên trang khóa học) → mục mới phải đứng sau mục cuối của cả ba bảng.
 * Mục trong thùng rác (NC-A5) không giữ chỗ. Mọi module tạo / chuyển / khôi phục mục đều gọi hàm này.
 */
export async function nextModuleItemOrder(db: OrderClient, moduleId: bigint): Promise<number> {
  const where = { moduleId, ...ACTIVE };
  // Tuần tự: `db` có thể là client giao dịch (một kết nối không chạy song song nhiều câu lệnh)
  const lesson = await db.lesson.aggregate({ where, _max: { orderIndex: true } });
  const assignment = await db.assignment.aggregate({ where, _max: { orderIndex: true } });
  const quiz = await db.quiz.aggregate({ where, _max: { orderIndex: true } });
  return Math.max(lesson._max.orderIndex ?? 0, assignment._max.orderIndex ?? 0, quiz._max.orderIndex ?? 0) + 1;
}
