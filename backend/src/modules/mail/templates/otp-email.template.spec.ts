import { describe, expect, it } from 'vitest';
import { escapeHtml, generateOtpEmailHtml } from './otp-email.template.js';

describe('generateOtpEmailHtml', () => {
  it('escape họ tên người dùng nhập để không chèn được HTML vào email', () => {
    const html = generateOtpEmailHtml({
      fullName: '<a href="https://evil.example">Bấm vào đây</a><script>x</script>',
      email: 'victim@example.com',
      otp: '123456',
      roleName: 'Học viên',
    });

    expect(html).not.toContain('<a href="https://evil.example">');
    expect(html).not.toContain('<script>x</script>');
    expect(html).toContain('&lt;a href=&quot;https://evil.example&quot;&gt;');
    expect(html).toContain('123456');
  });

  it('escapeHtml thay đủ 5 ký tự đặc biệt', () => {
    expect(escapeHtml(`&<>"'`)).toBe('&amp;&lt;&gt;&quot;&#39;');
    expect(escapeHtml('Nguyễn Văn A')).toBe('Nguyễn Văn A');
  });
});
