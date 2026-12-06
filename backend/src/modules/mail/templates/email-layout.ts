/**
 * Khung chung cho mọi email EduHub (OTP + thông báo tài khoản) để hai loại email đồng bộ:
 * cùng logo, tiêu đề, khối nổi bật, hộp lưu ý bảo mật và chân trang.
 *
 * Viết theo kiểu "email-safe": bố cục bằng bảng + CSS inline (Gmail / Outlook bỏ qua flex, grid, max-width trên div),
 * khung rộng 600px, có bảng "ma" cho Outlook desktop; <style> chỉ dùng để tinh chỉnh mobile và dark mode
 * (client không hỗ trợ vẫn hiển thị đúng nhờ style inline).
 * Mọi chuỗi truyền vào các hàm dưới đây phải là HTML ĐÃ escape (nơi gọi chịu trách nhiệm).
 */

export const BRAND_COLOR = '#0f6cbf';
/**
 * Logo trong email: file tĩnh trên chính tên miền của hệ thống (frontend/public/email/eduhub-logo.png, 320px cho màn
 * hình 2×, ~8 KB). Không dùng dịch vụ chia sẻ ảnh bên ngoài: Gmail tải ảnh qua máy chủ proxy của Google, các dịch vụ
 * miễn phí hay chặn / lỗi với proxy đó nên logo bị vỡ. Đổi tên miền → đặt APP_LOGO_URL.
 */
export const DEFAULT_LOGO_URL = 'https://eduhubs.app/email/eduhub-logo.png';

const FONT_STACK = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const MONO_STACK = "'SFMono-Regular', Consolas, 'Liberation Mono', 'Courier New', monospace";

/**
 * Nối từ cuối với từ liền trước bằng &nbsp; để dòng cuối của đoạn / tiêu đề không còn một chữ trơ trọi
 * (email client không hỗ trợ text-wrap: balance / pretty). Chỉ tác động khi đuôi chuỗi là văn bản, không phải thẻ.
 */
export const noOrphan = (html: string) => html.replace(/ ([^\s<>]+)$/, '&nbsp;$1');

/** Chữ nhấn mạnh màu thương hiệu (vd. "EduHub", tên vai trò) */
export const brandStrong = (html: string) =>
  `<strong style="color: ${BRAND_COLOR}; font-weight: 700;">${html}</strong>`;

/** Lời chào đầu thư */
export const greeting = (fullNameHtml: string) =>
  `<p class="text-primary" style="margin: 0 0 16px; font-size: 16px; line-height: 1.6; color: #1e293b;">Xin chào <strong style="font-weight: 700; color: #0f172a;">${fullNameHtml}</strong>,</p>`;

/** Đoạn văn thân thư */
export const paragraph = (html: string) =>
  `<p class="text-secondary" style="margin: 0 0 16px; font-size: 15px; line-height: 1.65; color: #475569; text-wrap: pretty;">${noOrphan(html)}</p>`;

/**
 * Khối nổi bật ở giữa thư (mã OTP, mật khẩu tạm): nhãn nhỏ viết hoa, giá trị lớn đơn cách, dòng phụ tùy chọn.
 * `size: 'lg'` cho mã số ngắn (OTP), mặc định cho chuỗi dài hơn (mật khẩu tạm — được phép xuống dòng).
 */
export const highlightBox = ({
  labelHtml,
  valueHtml,
  noteHtml,
  size = 'md',
}: {
  labelHtml: string;
  valueHtml: string;
  noteHtml?: string;
  size?: 'md' | 'lg';
}) => {
  const valueStyle =
    size === 'lg'
      ? 'font-size: 36px; letter-spacing: 8px; white-space: nowrap;'
      : 'font-size: 24px; letter-spacing: 2px; word-break: break-all;';
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: separate; margin: 8px 0 24px;">
  <tr>
    <td class="highlight-box" align="center" style="background-color: #eff6ff; border: 1px solid #bfdbfe; border-radius: 14px; padding: 22px 16px; text-align: center;">
      <div class="highlight-label" style="font-size: 12px; font-weight: 700; letter-spacing: 1.5px; text-transform: uppercase; color: ${BRAND_COLOR}; line-height: 1.4;">${labelHtml}</div>
      <div class="highlight-value${size === 'lg' ? ' highlight-value-lg' : ''}" style="${valueStyle} font-weight: 800; color: ${BRAND_COLOR}; font-family: ${MONO_STACK}; line-height: 1.25; padding: 10px 0 0;">${valueHtml}</div>
      ${noteHtml ? `<div class="highlight-note" style="font-size: 13px; color: #475569; line-height: 1.5; padding-top: 10px;">${noteHtml}</div>` : ''}
    </td>
  </tr>
</table>`;
};

/** Hộp "Lưu ý bảo mật" (viền trái vàng) — cùng một kiểu cho mọi email */
export const securityBox = (html: string, titleHtml = 'Lưu ý bảo mật') =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse: separate; margin: 8px 0 0;">
  <tr>
    <td class="security-box" style="background-color: #fffbeb; border: 1px solid #fde68a; border-left: 4px solid #f59e0b; border-radius: 10px; padding: 14px 18px;">
      <div class="security-title" style="font-size: 13.5px; font-weight: 700; color: #92400e; line-height: 1.5; padding-bottom: 4px;">${titleHtml}</div>
      <div class="security-desc" style="font-size: 13.5px; color: #78350f; line-height: 1.6; text-wrap: pretty;">${noOrphan(html)}</div>
    </td>
  </tr>
</table>`;

/** Khung thư hoàn chỉnh: preheader, logo, tiêu đề, nội dung, chân trang */
export function renderEmailLayout({
  titleHtml,
  previewHtml,
  logoUrlHtml,
  contentHtml,
}: {
  titleHtml: string;
  previewHtml: string;
  logoUrlHtml: string;
  contentHtml: string;
}): string {
  return `
<!DOCTYPE html>
<html lang="vi" xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="X-UA-Compatible" content="IE=edge">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <title>${titleHtml}</title>
  <style>
    :root { color-scheme: light dark; supported-color-schemes: light dark; }
    body { margin: 0; padding: 0; -webkit-text-size-adjust: 100%; -ms-text-size-adjust: 100%; }
    table { border-collapse: collapse; mso-table-lspace: 0pt; mso-table-rspace: 0pt; }
    img { border: 0; outline: none; text-decoration: none; -ms-interpolation-mode: bicubic; }

    /* Mobile (~375px): thu hẹp lề để chữ có đủ chỗ */
    @media only screen and (max-width: 620px) {
      .outer-cell { padding: 16px 10px !important; }
      .header-cell { padding: 28px 20px 4px !important; }
      .content-cell { padding: 16px 20px 28px !important; }
      .footer-cell { padding: 18px 20px !important; }
      .heading-title { font-size: 21px !important; }
      .highlight-value-lg { font-size: 32px !important; letter-spacing: 6px !important; }
    }

    /* Dark mode (Apple Mail, Outlook iOS/macOS...) */
    @media (prefers-color-scheme: dark) {
      body, .outer-cell { background-color: #0b1120 !important; }
      .email-card, .header-cell, .content-cell { background-color: #1e293b !important; border-color: #334155 !important; }
      .heading-title, .highlight-label, .highlight-value { color: #60a5fa !important; }
      .text-primary, .text-primary strong { color: #f1f5f9 !important; }
      .text-secondary { color: #cbd5e1 !important; }
      .highlight-box { background-color: #0f172a !important; border-color: #2563eb !important; }
      .highlight-note { color: #94a3b8 !important; }
      .security-box { background-color: #2d1802 !important; border-color: #78350f !important; border-left-color: #f59e0b !important; }
      .security-title { color: #fde68a !important; }
      .security-desc { color: #fef3c7 !important; }
      .footer-cell { background-color: #0f172a !important; border-top-color: #334155 !important; color: #64748b !important; }
    }
  </style>
</head>
<body style="margin: 0; padding: 0; background-color: #f1f5f9; font-family: ${FONT_STACK}; color: #1e293b; -webkit-font-smoothing: antialiased;">
  <div style="display: none; max-height: 0px; max-width: 0px; overflow: hidden; mso-hide: all; font-size: 1px; line-height: 1px; opacity: 0; color: #f1f5f9;">
    ${previewHtml}
    &#847;&zwnj;&nbsp;&#8199;&shy;&#847;&zwnj;&nbsp;&#8199;&shy;&#847;&zwnj;&nbsp;&#8199;&shy;&#847;&zwnj;&nbsp;&#8199;&shy;&#847;&zwnj;&nbsp;&#8199;&shy;&#847;&zwnj;&nbsp;&#8199;&shy;
  </div>

  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f1f5f9;">
    <tr>
      <td class="outer-cell" align="center" style="padding: 40px 16px; background-color: #f1f5f9;">
        <!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0" align="center"><tr><td><![endif]-->
        <table role="presentation" class="email-card" width="100%" cellpadding="0" cellspacing="0" border="0" align="center" style="width: 100%; max-width: 600px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 18px; border-collapse: separate; overflow: hidden;">
          <tr>
            <td class="header-cell" align="center" style="padding: 36px 40px 4px; text-align: center; background-color: #ffffff; border-radius: 18px 18px 0 0;">
              <img src="${logoUrlHtml}" alt="EduHub" width="160" style="display: inline-block; width: 160px; max-width: 100%; height: auto; border: 0;" />
            </td>
          </tr>
          <tr>
            <td class="content-cell" style="padding: 20px 40px 32px; background-color: #ffffff; font-family: ${FONT_STACK};">
              <h1 class="heading-title" style="margin: 0 0 24px; font-size: 23px; line-height: 1.35; font-weight: 800; color: ${BRAND_COLOR}; text-align: center; letter-spacing: -0.3px; text-wrap: balance;">${noOrphan(titleHtml)}</h1>
              ${contentHtml}
            </td>
          </tr>
          <tr>
            <td class="footer-cell" align="center" style="padding: 20px 32px; background-color: #f8fafc; border-top: 1px solid #e2e8f0; border-radius: 0 0 18px 18px; text-align: center; font-family: ${FONT_STACK}; font-size: 12.5px; line-height: 1.6; color: #94a3b8;">
              © 2026 <strong style="color: ${BRAND_COLOR};">EduHub</strong> · <span style="white-space: nowrap;">Nền tảng quản lý &amp; tổ chức</span> <span style="white-space: nowrap;">đào tạo trực tuyến</span><br>
              Đây là email tự động từ hệ thống, <span style="white-space: nowrap;">vui lòng không phản hồi thư này.</span>
            </td>
          </tr>
        </table>
        <!--[if mso]></td></tr></table><![endif]-->
      </td>
    </tr>
  </table>
</body>
</html>
  `.trim();
}
