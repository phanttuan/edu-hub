import { Injectable } from '@nestjs/common';
import { CacheService } from '../../common/redis/cache.service.js';

/** Số lần sai liên tiếp trước khi khóa tạm đăng nhập của một email */
export const LOGIN_MAX_FAILURES = 10;
/** Thời gian khóa lần đầu; mỗi lần bị khóa lại trong vòng 24 giờ thì nhân đôi, tối đa 24 giờ */
export const LOGIN_BASE_LOCK_MS = 15 * 60_000;
const LOGIN_MAX_LOCK_MS = 24 * 60 * 60_000;
/** Bộ đếm và bậc khóa được nhớ 24 giờ kể từ lần sai gần nhất */
const STATE_TTL_MS = 24 * 60 * 60_000;

interface LoginFailureState {
  /** Số lần sai kể từ lần khóa / đăng nhập đúng gần nhất */
  failures: number;
  /** Số lần đã bị khóa (để tăng dần thời gian khóa) */
  lockCount: number;
  /** Mốc hết khóa (ms epoch), 0 = không khóa */
  lockedUntil: number;
}

export interface LoginFailureResult {
  /** Lần sai này vừa làm tài khoản bị khóa tạm */
  lockedNow: boolean;
  lockedUntil: number;
  failures: number;
}

/**
 * Bộ đếm đăng nhập sai THEO EMAIL (CS-42) — bổ sung cho giới hạn theo IP của throttler: kẻ dò mật khẩu đổi IP
 * liên tục vẫn bị chặn trên tài khoản bị nhắm. Đếm cả email không tồn tại để phản hồi không lộ email nào có thật.
 * Lưu qua CacheService: có Redis thì dùng chung mọi instance, không có thì nằm trong bộ nhớ tiến trình.
 * Đọc-rồi-ghi không nguyên tử: vài request song song có thể lọt thêm vài lần thử — chấp nhận được vì throttler
 * theo IP (5 lần/phút) vẫn chặn phía trước.
 */
@Injectable()
export class LoginAttemptService {
  constructor(private readonly cache: CacheService) {}

  private key(email: string) {
    return `login-fail:${email.trim().toLowerCase()}`;
  }

  private async read(email: string): Promise<LoginFailureState> {
    // localTtlMs 0: luôn đọc Redis để mọi instance thấy cùng bộ đếm
    const state = await this.cache.get<LoginFailureState>(this.key(email), { localTtlMs: 0 });
    return state ?? { failures: 0, lockCount: 0, lockedUntil: 0 };
  }

  /** Mốc hết khóa nếu email đang bị khóa tạm, ngược lại null */
  async lockedUntil(email: string, now = Date.now()): Promise<number | null> {
    const state = await this.read(email);
    return state.lockedUntil > now ? state.lockedUntil : null;
  }

  async recordFailure(email: string, now = Date.now()): Promise<LoginFailureResult> {
    const state = await this.read(email);
    let failures = state.failures + 1;
    let { lockCount, lockedUntil } = state;
    let lockedNow = false;
    if (failures >= LOGIN_MAX_FAILURES) {
      lockedUntil = now + Math.min(LOGIN_BASE_LOCK_MS * 2 ** lockCount, LOGIN_MAX_LOCK_MS);
      lockCount += 1;
      failures = 0;
      lockedNow = true;
    }
    await this.cache.set(this.key(email), { failures, lockCount, lockedUntil }, STATE_TTL_MS, { localTtlMs: 0 });
    return { lockedNow, lockedUntil, failures };
  }

  /** Đăng nhập đúng (hoặc đặt lại mật khẩu) → xóa bộ đếm và bậc khóa */
  async reset(email: string): Promise<void> {
    await this.cache.del(this.key(email));
  }
}
