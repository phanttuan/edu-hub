import { escapeHtml } from './otp-email.template.js';

export interface NoticeEmailParams {
  fullName: string;
  heading: string;
  /** Các đoạn văn bản thuần (được escape) */
  paragraphs: string[];
  /** Khối nổi bật (vd. mật khẩu tạm) — văn bản thuần, được escape */
  highlight?: { label: string; value: string };
  /** Dòng nhắc bảo mật cuối email */
  securityNote?: string;
  previewText?: string;
  logoUrl?: string;
}

/**
 * Email thông báo tài khoản (đổi / đặt lại mật khẩu, bị khóa, được mời, có người dùng email để đăng ký...).
 * Mọi nội dung động đều escape — họ tên, lý do khóa do người dùng / quản trị viên nhập.
 */
export function generateNoticeEmailHtml({
  fullName,
  heading,
  paragraphs,
  highlight,
  securityNote,
  previewText,
  logoUrl = 'https://files.catbox.moe/27b245.png',
}: NoticeEmailParams): string {
  const body = paragraphs
    .map(
      (p) =>
        `<p style="margin: 0 0 16px; font-size: 15px; color: #475569; line-height: 1.68;">${escapeHtml(p)}</p>`,
    )
    .join('\n');
  const highlightBlock = highlight
    ? `<div style="background-color: #eff6ff; border: 1.5px solid #bfdbfe; border-radius: 14px; padding: 18px 20px; text-align: center; margin: 20px 0;">
          <div style="font-size: 12px; font-weight: 700; letter-spacing: 1px; text-transform: uppercase; color: #1d4ed8; margin-bottom: 6px;">${escapeHtml(highlight.label)}</div>
          <div style="font-size: 22px; font-weight: 800; color: #0f6cbf; font-family: 'Courier New', monospace; word-break: break-all;">${escapeHtml(highlight.value)}</div>
        </div>`
    : '';
  const securityBlock = securityNote
    ? `<div style="background-color: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; padding: 14px 18px; border-radius: 12px; margin-top: 20px; font-size: 13.5px; color: #78350f; line-height: 1.6;">${escapeHtml(securityNote)}</div>`
    : '';

  return `
<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b;">
  <div style="display: none; max-height: 0px; overflow: hidden; font-size: 1px; line-height: 1px; opacity: 0;">${escapeHtml(previewText ?? heading)}</div>
  <div style="width: 100%; background-color: #f1f5f9; padding: 32px 12px; box-sizing: border-box;">
    <div style="max-width: 640px; margin: 0 auto; background-color: #ffffff; border-radius: 20px; overflow: hidden; border: 1px solid #e2e8f0;">
      <div style="padding: 32px 36px 8px; text-align: center;">
        <img src="${escapeHtml(logoUrl)}" alt="EduHub" width="160" style="display: inline-block; width: 160px; max-width: 100%; height: auto; border: 0;" />
      </div>
      <div style="padding: 16px 36px 32px;">
        <h2 style="margin: 0 0 18px; font-size: 22px; font-weight: 800; color: #0f6cbf; text-align: center;">${escapeHtml(heading)}</h2>
        <p style="margin: 0 0 14px; font-size: 15.5px; color: #334155; line-height: 1.65;">Xin chào <strong>${escapeHtml(fullName)}</strong>,</p>
        ${body}
        ${highlightBlock}
        ${securityBlock}
      </div>
      <div style="background-color: #f8fafc; border-top: 1px solid #f1f5f9; padding: 20px 28px; text-align: center; font-size: 12.5px; color: #94a3b8; line-height: 1.6;">
        © 2026 <strong style="color: #0f6cbf;">EduHub</strong> · Email tự động từ hệ thống, vui lòng không phản hồi thư này.
      </div>
    </div>
  </div>
</body>
</html>
  `.trim();
}
