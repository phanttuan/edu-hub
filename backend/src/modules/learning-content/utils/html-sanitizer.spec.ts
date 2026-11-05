import { describe, it, expect } from 'vitest';
import { htmlToPlainText } from './html-sanitizer.js';

describe('htmlToPlainText', () => {
  it('giữ khoảng trắng giữa các đoạn / mục danh sách / xuống dòng (không dính chữ)', () => {
    expect(htmlToPlainText('<p>Chào các bạn,</p><p>Do Trường tổ chức</p><ul><li>Một</li><li>Hai</li></ul>Dòng<br>mới')).toBe(
      'Chào các bạn, Do Trường tổ chức Một Hai Dòng mới',
    );
  });

  it('giải mã ký tự đặc biệt (không hiện "&amp;" trong thông báo)', () => {
    expect(htmlToPlainText('<p>Q&amp;A về &lt;API&gt; &quot;REST&quot;&nbsp;nhé</p>')).toBe('Q&A về <API> "REST" nhé');
  });

  it('nội dung chỉ có khoảng trắng / thẻ rỗng vẫn là chuỗi rỗng', () => {
    expect(htmlToPlainText('<p> </p><p><br></p>')).toBe('');
    expect(htmlToPlainText(null)).toBe('');
  });
});
