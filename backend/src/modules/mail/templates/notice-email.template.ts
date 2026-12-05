import { escapeHtml } from './otp-email.template.js';
import { DEFAULT_LOGO_URL, greeting, highlightBox, paragraph, renderEmailLayout, securityBox } from './email-layout.js';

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
  logoUrl = DEFAULT_LOGO_URL,
}: NoticeEmailParams): string {
  const content = [
    greeting(escapeHtml(fullName)),
    ...paragraphs.map((p) => paragraph(escapeHtml(p))),
    highlight ? highlightBox({ labelHtml: escapeHtml(highlight.label), valueHtml: escapeHtml(highlight.value) }) : '',
    securityNote ? securityBox(escapeHtml(securityNote)) : '',
  ]
    .filter(Boolean)
    .join('\n');

  return renderEmailLayout({
    titleHtml: escapeHtml(heading),
    previewHtml: escapeHtml(previewText ?? heading),
    logoUrlHtml: escapeHtml(logoUrl),
    contentHtml: content,
  });
}
