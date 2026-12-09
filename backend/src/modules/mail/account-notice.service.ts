import { Injectable, Logger, Optional } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client.js';
import { APP_TIME_ZONE } from '../../common/constants/time-zone.js';
import { MailService } from './mail.service.js';
import { MailQueueService } from './mail-queue.service.js';
import type { NoticeEmailParams } from './templates/notice-email.template.js';

interface Recipient {
  email: string;
  fullName: string;
}

type NoticeMail = { to: string; subject: string; content: Omit<NoticeEmailParams, 'logoUrl'> };

const formatTime = (date: Date) =>
  date.toLocaleString('vi-VN', { timeZone: APP_TIME_ZONE, hour12: false });

const SECURITY_NOTE =
  'Nếu bạn không thực hiện thao tác này, hãy dùng chức năng "Quên mật khẩu" để đặt lại mật khẩu ngay và liên hệ quản trị viên.';

/**
 * Email thông báo về tài khoản (CS-45, CS-48, CS-49).
 * - Thông báo "để biết" (`notify*`) đi qua hàng đợi `mail` (NC-A3: thử lại có giãn cách) và không bao giờ làm hỏng
 *   thao tác chính — lỗi chỉ ghi log.
 * - Email mang mật khẩu tạm (`sendTemporaryPassword`) được ghi vào hàng đợi trong giao dịch của nơi gọi (outbox):
 *   tài khoản / mật khẩu mới chỉ tồn tại khi email đã chắc chắn được xếp hàng. Chưa cấu hình gửi email → ném lỗi
 *   ngay để nơi gọi hủy thao tác (người dùng không có cách nào nhận mật khẩu).
 * Không có hàng đợi (unit test cũ) → gửi trực tiếp như trước.
 */
@Injectable()
export class AccountNoticeService {
  private readonly logger = new Logger(AccountNoticeService.name);

  constructor(
    private readonly mail: MailService,
    @Optional() private readonly queue?: MailQueueService,
  ) {}

  private fireAndForget(kind: string, params: NoticeMail) {
    const send = this.queue ? this.queue.sendNotice(params) : this.mail.sendNoticeEmail(params);
    void send.catch((err: unknown) =>
      this.logger.warn(`Không gửi được email ${kind} tới <${params.to}>: ${(err as Error)?.message}`),
    );
  }

  notifyPasswordChanged(user: Recipient, at = new Date()) {
    this.fireAndForget('đổi mật khẩu', {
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
    });
  }

  notifyPasswordReset(user: Recipient, at = new Date()) {
    this.fireAndForget('đặt lại mật khẩu', {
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
    });
  }

  notifyAccountLocked(user: Recipient, reason: string) {
    this.fireAndForget('khóa tài khoản', {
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
    });
  }

  notifyAccountUnlocked(user: Recipient) {
    this.fireAndForget('mở khóa tài khoản', {
      to: user.email,
      subject: 'Tài khoản EduHub của bạn đã được mở khóa',
      content: {
        fullName: user.fullName,
        heading: 'Tài khoản đã được mở khóa',
        paragraphs: [`Tài khoản EduHub (${user.email}) đã được mở khóa. Bạn có thể đăng nhập lại như bình thường.`],
      },
    });
  }

  /** Có người dùng email đã có tài khoản để đăng ký (CS-45): báo chủ tài khoản thay vì báo "email đã tồn tại" */
  notifyRegistrationAttempt(user: Recipient) {
    this.fireAndForget('cảnh báo đăng ký trùng', {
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
    });
  }

  /**
   * Mật khẩu tạm cho tài khoản do quản trị viên tạo / buộc đặt lại (CS-48).
   * Có hàng đợi: kiểm tra đã cấu hình gửi email (chưa → ném lỗi), rồi xếp hàng trong `tx` với mật khẩu đã mã hóa.
   * Không có hàng đợi: gửi trực tiếp, ném lỗi khi không gửi được.
   */
  async sendTemporaryPassword(
    user: Recipient & { roleLabel: string },
    temporaryPassword: string,
    kind: 'INVITE' | 'RESET',
    tx?: Prisma.TransactionClient,
  ): Promise<void> {
    const invite = kind === 'INVITE';
    const params: NoticeMail = {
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
    };
    if (this.queue?.queued) {
      this.mail.assertConfigured();
      await this.queue.sendNotice(params, { tx, secret: temporaryPassword });
      return;
    }
    await this.mail.sendNoticeEmail(params);
  }
}
