import { HttpException } from '@nestjs/common';

const ERRORS = {
  AI_DISABLED: [503, 'Tính năng AI hiện chưa được bật.'],
  AI_INPUT_INVALID: [400, 'Dữ liệu gửi cho AI không hợp lệ hoặc quá dài.'],
  AI_RATE_LIMITED: [429, 'Bạn đã đạt giới hạn gọi AI. Vui lòng thử lại sau.'],
  // NC-D4: hết lượt AI trong ngày theo vai trò (khác AI_RATE_LIMITED là giới hạn ngắn hạn theo phút)
  AI_QUOTA_EXCEEDED: [429, 'Bạn đã dùng hết lượt AI hôm nay. Vui lòng quay lại vào ngày mai.'],
  AI_TIMEOUT: [504, 'AI phản hồi quá thời gian chờ. Vui lòng thử lại.'],
  AI_PROVIDER_UNAVAILABLE: [503, 'Dịch vụ AI hiện không khả dụng. Vui lòng thử lại sau.'],
  AI_INVALID_OUTPUT: [502, 'AI trả về kết quả không hợp lệ. Vui lòng thử lại.'],
  AI_CONTENT_BLOCKED: [422, 'Bộ lọc an toàn của AI đã chặn nội dung này. Hãy thử với bài học hoặc nội dung khác.'],
  AI_LOG_UNAVAILABLE: [503, 'Không thể ghi nhận lần gọi AI. Vui lòng thử lại sau.'],
  // CS-71: yêu cầu bị cắt ngang khi máy chủ khởi động lại (nhật ký ở trạng thái INTERRUPTED)
  AI_INTERRUPTED: [503, 'Yêu cầu AI bị gián đoạn do máy chủ vừa khởi động lại, hãy thử lại.'],
} as const;
export type AiErrorCode = keyof typeof ERRORS;

export class AiException extends HttpException {
  /** `detail` thay thông báo mặc định khi có thông tin cụ thể hơn (vd. hạn mức còn lại) */
  constructor(readonly code: AiErrorCode, retryAfterSeconds?: number, detail?: string) {
    const [status, fallback] = ERRORS[code];
    const message = detail ?? fallback;
    super({ message, errors: { code, ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds: String(retryAfterSeconds) }) } }, status);
  }
}
