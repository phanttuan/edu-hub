import { SetMetadata } from '@nestjs/common';

export const ALLOW_PENDING_PASSWORD_CHANGE_KEY = 'allowPendingPasswordChange';

/**
 * Route vẫn dùng được khi tài khoản đang bị buộc đổi mật khẩu (mustChangePassword — CS-41/CS-48):
 * xem hồ sơ của chính mình, đổi mật khẩu. Mọi route khác trả 403 mã PASSWORD_CHANGE_REQUIRED cho tới khi đổi xong.
 */
export const AllowPendingPasswordChange = () => SetMetadata(ALLOW_PENDING_PASSWORD_CHANGE_KEY, true);
