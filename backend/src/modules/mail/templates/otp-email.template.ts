import { OtpType } from '../../../generated/prisma/enums.js';
import {
  DEFAULT_LOGO_URL,
  brandStrong,
  greeting,
  highlightBox,
  paragraph,
  renderEmailLayout,
  securityBox,
} from './email-layout.js';

export interface OtpEmailParams {
  fullName: string;
  email: string;
  otp: string;
  roleName?: string;
  expiresInMinutes?: number;
  type?: OtpType;
  previewText?: string;
  logoUrl?: string;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escape văn bản do người dùng nhập trước khi chèn vào HTML email */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}

export function generateOtpEmailHtml({
  fullName: rawFullName,
  otp,
  roleName: rawRoleName,
  expiresInMinutes = 5,
  type = OtpType.REGISTER_VERIFY,
  previewText,
  logoUrl = DEFAULT_LOGO_URL,
}: OtpEmailParams): string {
  // fullName do người đăng ký tự nhập (form /auth/register, chưa xác thực email) → bắt buộc escape,
  // nếu không ai cũng có thể chèn HTML / link tùy ý vào email mang thương hiệu EduHub gửi tới địa chỉ bất kỳ.
  const fullName = escapeHtml(rawFullName);
  const roleName = rawRoleName ? escapeHtml(rawRoleName) : rawRoleName;
  const eduhub = brandStrong('EduHub');
  // Xác định tiêu đề và lời nhắn dẫn dắt phù hợp với từng mục đích
  let headingTitle = 'Xác thực tài khoản EduHub';
  let leadMessage = `Cảm ơn bạn đã đăng ký tham gia nền tảng ${eduhub}${
    roleName ? ` với vai trò <span style="white-space: nowrap;">${brandStrong(roleName)}</span>` : ''
  }. Để hoàn tất kích hoạt tài khoản, vui lòng nhập mã xác thực dưới đây:`;

  if (type === OtpType.PASSWORD_RESET) {
    headingTitle = 'Yêu cầu đặt lại mật khẩu EduHub';
    leadMessage = `Hệ thống nhận được yêu cầu đặt lại mật khẩu cho tài khoản ${eduhub} của bạn. Vui lòng sử dụng mã xác thực bên dưới để thiết lập mật khẩu mới:`;
  } else if (type === OtpType.CHANGE_EMAIL) {
    headingTitle = 'Xác nhận thay đổi email EduHub';
    leadMessage = `Bạn đang thực hiện thay đổi email liên kết với tài khoản ${eduhub}. Vui lòng nhập mã xác thực bên dưới để xác nhận:`;
  } else if (type === OtpType.TWO_FACTOR_AUTH) {
    headingTitle = 'Mã bảo mật đăng nhập hai bước';
    leadMessage = `Vui lòng sử dụng mã bảo mật dưới đây để hoàn tất đăng nhập vào hệ thống ${eduhub}:`;
  }

  // Không đưa mã vào đoạn xem trước: nó hiện ngay trên màn hình khóa / danh sách hộp thư (CS-49)
  const defaultPreview = `Mã xác thực EduHub của bạn có hiệu lực trong ${expiresInMinutes} phút. Tuyệt đối không chia sẻ mã này cho bất kỳ ai.`;
  const preview = escapeHtml(previewText || defaultPreview);

  const content = [
    greeting(fullName),
    paragraph(leadMessage),
    highlightBox({
      labelHtml: 'Mã xác thực (OTP)',
      valueHtml: escapeHtml(otp),
      noteHtml: `Mã có hiệu lực trong <strong style="color: #0f172a; font-weight: 700;">${expiresInMinutes} phút</strong>`,
      size: 'lg',
    }),
    paragraph(
      'Vui lòng nhập mã này trên website EduHub để tiếp tục. Nhằm bảo vệ an toàn tài khoản, <strong style="color: #dc2626; font-weight: 700;">tuyệt đối không chia sẻ mã này</strong> cho bất kỳ ai, kể cả nhân viên hỗ trợ.',
    ),
    securityBox(
      'Nếu bạn <strong>không</strong> thực hiện yêu cầu này, hãy bỏ qua email. Tài khoản EduHub của bạn vẫn an toàn.',
    ),
  ].join('\n');

  return renderEmailLayout({ titleHtml: headingTitle, previewHtml: preview, logoUrlHtml: escapeHtml(logoUrl), contentHtml: content });
}
