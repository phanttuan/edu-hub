/** Số dòng xóa mỗi lượt (NC-A5): mỗi câu DELETE ngắn, không giữ khóa bảng lâu khi dọn lần đầu một lượng lớn dữ liệu cũ */
export const RETENTION_BATCH_SIZE = 5_000;
/** Trần số lượt mỗi lần chạy — phần còn lại để lần chạy sau */
export const RETENTION_MAX_BATCHES = 200;

/**
 * Xóa theo lô cho các tác vụ dọn dữ liệu theo thời hạn lưu (thông báo, OTP, token làm mới, nhật ký kiểm toán).
 * `findIds(take)` trả tối đa `take` id còn khớp điều kiện; `deleteIds(ids)` xóa đúng các id đó (trả số dòng đã xóa).
 * Xóa là thao tác lặp lại an toàn: lỗi giữa chừng thì lần chạy sau làm tiếp.
 */
export async function deleteInBatches(
  findIds: (take: number) => Promise<bigint[]>,
  deleteIds: (ids: bigint[]) => Promise<number>,
  options: { batchSize?: number; maxBatches?: number } = {},
): Promise<number> {
  const batchSize = options.batchSize ?? RETENTION_BATCH_SIZE;
  const maxBatches = options.maxBatches ?? RETENTION_MAX_BATCHES;
  let removed = 0;
  for (let batch = 0; batch < maxBatches; batch++) {
    const ids = await findIds(batchSize);
    if (ids.length === 0) break;
    removed += await deleteIds(ids);
    if (ids.length < batchSize) break;
  }
  return removed;
}
