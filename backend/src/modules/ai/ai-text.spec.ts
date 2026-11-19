import { describe, expect, it } from 'vitest';
import { hasUnsafeMarkup } from './ai-text.js';
import { itemAdviceOperation } from '../quiz/item-analysis/item-advice.operation.js';

describe('hasUnsafeMarkup', () => {
  it('lets AI text mention HTML tag names, which web-programming courses need', () => {
    expect(hasUnsafeMarkup('Nhiều học viên chọn <section> thay vì <main>; nên ôn lại thẻ ngữ nghĩa.')).toBe(false);
    expect(hasUnsafeMarkup('Thẻ </form> đóng biểu mẫu, so sánh a < b > c.')).toBe(false);
  });

  it('rejects real markup: dangerous tags, tags with attributes and javascript: links', () => {
    expect(hasUnsafeMarkup('<script>alert(1)</script>')).toBe(true);
    expect(hasUnsafeMarkup('Xem <a href="https://x.vn">đây</a>')).toBe(true);
    expect(hasUnsafeMarkup('<img src=x onerror=alert(1)>')).toBe(true);
    expect(hasUnsafeMarkup('mở javascript:alert(1)')).toBe(true);
  });

  it('keeps item advice that talks about HTML tags', () => {
    const op = itemAdviceOperation(['5']);
    const advice = 'Phần lớn học viên chọn <section> nên đáp án <main> có thể chưa được dạy rõ; nên kiểm tra lại đáp án.';
    expect(op.validateOutput({ advice: [{ questionId: '5', advice }] })).toEqual([{ questionId: '5', advice }]);
  });
});
