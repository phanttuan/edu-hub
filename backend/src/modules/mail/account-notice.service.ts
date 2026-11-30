import { Injectable, Logger } from '@nestjs/common';
import { MailService } from './mail.service.js';

interface Recipient {
  email: string;
  fullName: string;
}

const formatTime = (date: Date) =>
  date.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', hour12: false });

const SECURITY_NOTE =
  'Nếu bạn không thực hiện thao tác này, hãy dùng chức năng "Quên mật khẩu" để đặt lại mật khẩu ngay và liên hệ quản trị viên.';

/**
 * Email thông báo về tài khoản (CS-45, CS-48, CS-49). Các thông báo "để biết" gửi ở nền và chỉ ghi log khi lỗi
 * (`notify*`) — thao tác chính đã xong không được hỏng vì nhà cung cấp email. Email mang mật khẩu tạm
 * (`sendTemporaryPassword`) thì ném lỗi để nơi gọi hủy thao tác: không gửi được thì người dùng không đăng nhập được.
 */
@Injectable()
export class AccountNoticeService {
  private readonly logger = new Logger(AccountNoticeService.name);

  constructor(private readonly mail: MailService) {}

  private fireAndForget(kind: string, to: string, send: () => Promise<unknown>) {
    void send().catch((err: unknown) =>
      this.logger.warn(`Không gửi được email ${kind} tới <${to}>: ${(err as Error)?.message}`),
    );
  }

  notifyPasswordChanged(user: Recipient, at = new Date()) {
    this.fireAndForget('đổi mật khẩu', user.email, () =>
      this.mail.sendNoticeEmail({
        to: user.email,
        subject: 'Mật khẩu EduHub của bạn vừa được thay đổi',
        content: {
          fullName: user.fullName,
          heading: 'Mật khẩu đã được thay đổi',
          paragraphs: [
            `Mật khẩu tài khoản EduHub (${user.email}) vừa được thay đổi lúc ${formatTime(at)}.`,
            'Các thiết bị khác đã bị đăng xuất. Thiết bị bạn dùng để đổi mật khẩu vẫn giữ phiên đăng nhập.',
          ],
          securityNote: SECURITY_NOTE,
        },
      }),
    );
  }

  notifyPasswordReset(user: Recipient, at = new Date()) {
    this.fireAndForget('đặt lại mật khẩu', user.email, () =>
      this.mail.sendNoticeEmail({
        to: user.email,
        subject: 'Mật khẩu EduHub của bạn vừa được đặt lại',
        content: {
          fullName: user.fullName,
          heading: 'Mật khẩu đã được đặt lại',
          paragraphs: [
            `Mật khẩu tài khoản EduHub (${user.email}) vừa được đặt lại bằng mã xác thực gửi qua email lúc ${formatTime(at)}.`,
            'Mọi thiết bị đã bị đăng xuất; hãy đăng nhập lại bằng mật khẩu mới.',
          ],
          securityNote: SECURITY_NOTE,
        },
      }),
    );
  }

  notifyAccountLocked(user: Recipient, reason: string) {
    this.fireAndForget('khóa tài khoản', user.email, () =>
      this.mail.sendNoticeEmail({
        to: user.email,
        subject: 'Tài khoản EduHub của bạn đã bị khóa',
        content: {
          fullName: user.fullName,
          heading: 'Tài khoản đã bị khóa',
          paragraphs: [
            `Quản trị viên đã khóa tài khoản EduHub (${user.email}). Bạn sẽ không đăng nhập được cho tới khi tài khoản được mở lại.`,
            `Lý do: ${reason}`,
            'Nếu bạn cho rằng đây là nhầm lẫn, hãy liên hệ quản trị viên của cơ sở đào tạo.',
          ],
        },
      }),
    );
  }

  notifyAccountUnlocked(user: Recipient) {
    this.fireAndForget('mở khóa tài khoản', user.email, () =>
      this.mail.sendNoticeEmail({
        to: user.email,
        subject: 'Tài khoản EduHub của bạn đã được mở khóa',
        content: {
          fullName: user.fullName,
          heading: 'Tài khoản đã được mở khóa',
          paragraphs: [`Tài khoản EduHub (${user.email}) đã được mở khóa. Bạn có thể đăng nhập lại như bình thường.`],
        },
      }),
    );
  }

  /** Có người dùng email đã có tài khoản để đăng ký (CS-45): báo chủ tài khoản thay vì báo "email đã tồn tại" */
  notifyRegistrationAttempt(user: Recipient) {
    this.fireAndForget('cảnh báo đăng ký trùng', user.email, () =>
      this.mail.sendNoticeEmail({
        to: user.email,
        subject: 'Yêu cầu đăng ký EduHub bằng email của bạn',
        content: {
          fullName: user.fullName,
          heading: 'Email này đã có tài khoản EduHub',
          paragraphs: [
            `Vừa có yêu cầu đăng ký tài khoản EduHub mới bằng địa chỉ ${user.email}, nhưng địa chỉ này đã có tài khoản.`,
            'Nếu đó là bạn: hãy đăng nhập (bằng mật khẩu hoặc nút "Đăng nhập với Google"), hoặc dùng "Quên mật khẩu" nếu không nhớ mật khẩu.',
            'Nếu không phải bạn: bạn có thể bỏ qua email này, tài khoản của bạn không bị thay đổi.',
          ],
        },
      }),
    );
  }

  /** Mật khẩu tạm cho tài khoản do quản trị viên tạo / buộc đặt lại (CS-48). Ném lỗi khi không gửi được. */
  async sendTemporaryPassword(
    user: Recipient & { roleLabel: string },
    temporaryPassword: string,
    kind: 'INVITE' | 'RESET',
  ): Promise<void> {
    const invite = kind === 'INVITE';
    await this.mail.sendNoticeEmail({
      to: user.email,
      subject: invite ? 'Bạn được mời tham gia EduHub' : 'Quản trị viên đã đặt lại mật khẩu EduHub của bạn',
      content: {
        fullName: user.fullName,
        heading: invite ? 'Tài khoản EduHub của bạn đã sẵn sàng' : 'Mật khẩu của bạn đã được đặt lại',
        paragraphs: invite
          ? [
              `Quản trị viên đã tạo tài khoản EduHub cho bạn với vai trò ${user.roleLabel}.`,
              `Đăng nhập bằng email ${user.email} và mật khẩu tạm dưới đây. Bạn sẽ được yêu cầu đổi mật khẩu ngay ở lần đăng nhập đầu tiên.`,
            ]
          : [
              `Quản trị viên đã đặt lại mật khẩu tài khoản EduHub (${user.email}). Mọi thiết bị đã bị đăng xuất.`,
              'Đăng nhập bằng mật khẩu tạm dưới đây; bạn sẽ được yêu cầu đổi mật khẩu ngay sau khi đăng nhập.',
            ],
        highlight: { label: 'Mật khẩu tạm', value: temporaryPassword },
        securityNote: 'Không chia sẻ mật khẩu tạm cho bất kỳ ai. Nếu bạn không mong đợi email này, hãy liên hệ quản trị viên.',
        previewText: invite ? 'Tài khoản EduHub của bạn đã được tạo.' : 'Mật khẩu EduHub của bạn đã được đặt lại.',
      },
    });
  }
}
